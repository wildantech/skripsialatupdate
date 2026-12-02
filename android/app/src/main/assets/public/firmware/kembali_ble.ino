#include <SPI.h>
#include <FS.h>
#include <SD.h>
#include <LittleFS.h>
#include <TFT_eSPI.h>
#include <WiFi.h>
#include <HTTPClient.h>       // Library untuk kirim POST JSON ke Google Sheets
#include <TinyGPS++.h>        // Library GPS
#include <HardwareSerial.h>   // Library Serial
#include <Preferences.h>      // Library internal Flash Storage ESP32

TFT_eSPI tft = TFT_eSPI();
TinyGPSPlus gps;             
Preferences preferences;     
HardwareSerial ss(2);        // Serial 2 untuk GPS Neo6M
HardwareSerial modbus(1);    // Serial 1 untuk RS485 NPK

#define SD_CS   5   
#define TFT_CS  15           
#define PIN_ADC_BATERAI 34 

// =========================================================================
// ⚠️ ASSIGNMENT PIN FIX AMAN (ANTI BENTROK REBOOT)
// =========================================================================
#define GPS_RX_PIN 25        
#define GPS_TX_PIN 26        

#define RS485_RX_PIN 32      
#define RS485_TX_PIN 33      
#define RE_DE_PIN    22      // Jalur kendali MAX485

#define PIN_BUZZER   13      
// =========================================================================

#include "LogoData.h"
#include "DisplayHome.h"
#include "DisplaySetting.h" 
#include "DisplayCekTanah.h"
#include "DisplayKamusNPK.h"
#include "DisplayRiwayat.h"
#include "BleWildantech.h"

// URL Web App Deployment dari Google Apps Script kamu
const char* googleSheetsURL = "https://script.google.com/macros/s/AKfycbyNVtpc1zsiJzfnn9QDYtxgFtqAntvC-VzC1_rl-jd-QnRVGQAbFJjAITRcslL5fcHv/exec";

unsigned long waktuSebelumnya = 0;
int currentIDGrupActive = 101; // ID Grup awal

// Logika Halaman: 0=Home, 1=Cek Tanah, 2=Kamus NPK, 3=Riwayat, 4=List WiFi, 41=Input Password
int halamanAktif = 0; 
int jumlahWiFiDitemukan = 0;
int indexWiFiDipilih = -1;

String inputPasswordUser = ""; 
bool statusShiftPapanKetik = false; 

// 7 Variabel Inti Hara Tanah
float nilai_N = 0, nilai_P = 0, nilai_K = 0;
float nilai_EC = 0, nilai_PH = 0, nilai_Moisture = 0, nilai_Suhu = 0;

const byte inquiryFrame[] = {0x01, 0x03, 0x00, 0x00, 0x00, 0x07, 0x04, 0x08}; 
byte responseBuffer[19]; 
bool sudahDisimpanSesiIni = false; // Guard: cegah simpan berkali-kali selama probe tetap tertancap
bool menungguStabilisasiSimpan = false;
unsigned long mulaiStabilisasiSimpan = 0;
const unsigned long WAKTU_STABILISASI_SENSOR_MS = 5000; // Beri sensor 5 detik untuk menstabilkan pembacaan.

// Waktu GPS (UTC) dikonversi ke WIB (UTC+7) karena lokasi pengukuran berada
// di Indonesia bagian barat. Jika GPS belum mengirim tanggal/jam yang valid,
// nilai "N/A" disimpan apa adanya.
bool tahunKabisat(int tahun) {
  return (tahun % 4 == 0 && tahun % 100 != 0) || (tahun % 400 == 0);
}

int jumlahHariDalamBulan(int bulan, int tahun) {
  const int hariPerBulan[] = {31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31};
  if (bulan == 2 && tahunKabisat(tahun)) return 29;
  return hariPerBulan[bulan - 1];
}

String waktuPengukuranGPS() {
  if (!gps.date.isValid() || !gps.time.isValid()) return "N/A";

  int tahun = gps.date.year();
  int bulan = gps.date.month();
  int hari = gps.date.day();
  int jamWIB = gps.time.hour() + 7;

  // Tangani perpindahan hari/bulan/tahun saat UTC+7 melewati pukul 24.00.
  if (jamWIB >= 24) {
    jamWIB -= 24;
    hari++;
    if (hari > jumlahHariDalamBulan(bulan, tahun)) {
      hari = 1;
      bulan++;
      if (bulan > 12) {
        bulan = 1;
        tahun++;
      }
    }
  }

  char buffer[20];
  snprintf(buffer, sizeof(buffer), "%04d-%02d-%02d %02d:%02d:%02d",
           tahun, bulan, hari, jamWIB, gps.time.minute(), gps.time.second());
  return String(buffer);
}

// =========================================================================
// 💾 MANAGEMENT FILE MICRO SD CARD (SINKRON DENGAN WIPE OUT)
// =========================================================================

// 1. Simpan Log Hasil Cek Tanah ke LittleFS internal (history.csv)
bool simpanCekTanahKeSD(String tanaman) {
  // LittleFS tidak bergantung pada SD maupun bus SPI TFT.
  File file = LittleFS.open("/history.csv", FILE_APPEND);
  bool berhasilSimpan = false;
  if (file) {
    if (file.size() == 0) {
      file.println("Waktu,Tanaman,Latitude,Longitude,N,P,K,pH,Moisture,EC,Suhu");
    }
    
    // Simpan konteks saat pengukuran, bukan saat upload.
    String waktu = waktuPengukuranGPS();
    bool gpsValid = gps.location.isValid() && gps.location.age() < 5000;
    String latitude = gpsValid ? String(gps.location.lat(), 6) : "";
    String longitude = gpsValid ? String(gps.location.lng(), 6) : "";
    file.printf("%s,%s,%s,%s,%.1f,%.1f,%.1f,%.1f,%.1f,%.1f,%.1f\n",
                waktu.c_str(), tanaman.c_str(), latitude.c_str(), longitude.c_str(),
                nilai_N, nilai_P, nilai_K, nilai_PH, nilai_Moisture, nilai_EC, nilai_Suhu);
    file.close();
    berhasilSimpan = true;
    Serial.printf("Data tersimpan di LittleFS. Sisa ruang: %u byte\n", LittleFS.totalBytes() - LittleFS.usedBytes());
  } else {
    Serial.println("Gagal membuka history.csv di LittleFS untuk ditulis!");
  }
  return berhasilSimpan;
}

// 2. Fungsi Pembungkus Data Masal JSON & Kirim ke Google Sheets + Auto Wipe Out
void uploadDataGrupKeSheets() {
  if (WiFi.status() != WL_CONNECTED) {
    Serial.println("[Upload] Gagal: WiFi Terputus!");
    return;
  }

  File file = LittleFS.open("/history.csv", FILE_READ);
  if (!file) {
    Serial.println("[Upload] Tidak ada file /history.csv untuk diupload.");
    return;
  }

  String jsonPayload = "{\"id_grup\":" + String(currentIDGrupActive) + ",\"data_sensor\":[";
  bool adaData = false;

  // Lewati baris header CSV
  if (file.available()) file.readStringUntil('\n');

  while (file.available()) {
    String baris = file.readStringUntil('\n');
    baris.trim(); // Bersihkan karakter newline/spasi liar
    if (baris.length() < 8) continue;

    String kolom[11];
    int awal = 0;
    int jumlahKolom = 0;
    while (jumlahKolom < 11) {
      int koma = baris.indexOf(',', awal);
      if (koma < 0) { 
        kolom[jumlahKolom++] = baris.substring(awal); 
        break; 
      }
      kolom[jumlahKolom++] = baris.substring(awal, koma);
      awal = koma + 1;
    }

    // Kompatibilitas format CSV lama
    if (jumlahKolom == 7) {
      kolom[10] = "N/A"; kolom[9] = kolom[6]; kolom[8] = kolom[5];
      kolom[7] = kolom[4]; kolom[6] = kolom[3]; kolom[5] = kolom[2]; kolom[4] = kolom[1];
      kolom[3] = ""; kolom[2] = ""; kolom[1] = kolom[0]; kolom[0] = "N/A";
      jumlahKolom = 11;
    }

    if (jumlahKolom != 11) continue;

    // Sanitasi variabel agar format angka JSON valid
    String latVal  = (kolom[2] == "" || kolom[2] == "N/A") ? "null" : kolom[2];
    String lngVal  = (kolom[3] == "" || kolom[3] == "N/A") ? "null" : kolom[3];
    String tempVal = (kolom[10] == "" || kolom[10] == "N/A") ? "null" : kolom[10];

    if (adaData) jsonPayload += ",";

    jsonPayload += "{";
    jsonPayload += "\"waktu\":\"" + kolom[0] + "\",";
    jsonPayload += "\"tanaman\":\"" + kolom[1] + "\",";
    jsonPayload += "\"lat\":" + latVal + ",";
    jsonPayload += "\"lng\":" + lngVal + ",";
    jsonPayload += "\"n\":" + (kolom[4] == "" ? "0" : kolom[4]) + ",";
    jsonPayload += "\"p\":" + (kolom[5] == "" ? "0" : kolom[5]) + ",";
    jsonPayload += "\"k\":" + (kolom[6] == "" ? "0" : kolom[6]) + ",";
    jsonPayload += "\"ph\":" + (kolom[7] == "" ? "0" : kolom[7]) + ",";
    jsonPayload += "\"moist\":" + (kolom[8] == "" ? "0" : kolom[8]) + ",";
    jsonPayload += "\"ec\":" + (kolom[9] == "" ? "0" : kolom[9]) + ",";
    jsonPayload += "\"temp\":" + tempVal;
    jsonPayload += "}";

    adaData = true;
  }
  file.close();
  jsonPayload += "]}";

  if (!adaData) {
    Serial.println("[Upload] File riwayat kosong.");
    return;
  }

  // Debugging: Cetak JSON ke Serial Monitor untuk memastikan formatnya valid
  Serial.println("[Upload] Mengirim JSON:");
  Serial.println(jsonPayload);

  HTTPClient http;
  http.begin(googleSheetsURL);
  http.addHeader("Content-Type", "application/json");

  // Apps Script sudah menjalankan doPost sebelum memberi redirect 302 ke
  // googleusercontent. Jangan mengikuti redirect dengan POST karena Google
  // akan membalas HTTP 400 untuk request kedua tersebut.
  http.setFollowRedirects(HTTPC_DISABLE_FOLLOW_REDIRECTS);

  int httpResponseCode = http.POST(jsonPayload);
  String responseBody = http.getString();

  // HTTP 302 dari Apps Script tetap berarti doPost telah diproses.
  if (httpResponseCode == 200 || httpResponseCode == 302) {
    Serial.printf("[Upload] Sukses! Respon Server: %s\n", responseBody.c_str());

    // Hapus file history setelah upload berhasil
    if (LittleFS.remove("/history.csv")) {
      Serial.println("[Upload] LittleFS /history.csv berhasil dibersihkan.");
    }
    currentIDGrupActive++;
  } else {
    Serial.printf("[Upload] Gagal! Kode Status: %d\n", httpResponseCode);
    Serial.println("[Upload] Balasan Server: " + responseBody);
  }

  http.end();
}

// =========================================================================

int bacaPersenBateraiAsli() {
  int nilaiADC = analogRead(PIN_ADC_BATERAI);
  
  // 1. Konversi ADC ke Voltase Fisik Baterai
  // Pengali 5.0 disesuaikan dengan modul sensor tegangan pembagi resistif (30k / 7.5k)
  float voltaseBaterai = (nilaiADC / 4095.0) * 3.3 * 5.0; 

  // 2. Hitung persentase untuk Baterai 2S (Rentang 6.4V = 0% s/d 8.4V = 100%)
  int persen = ((voltaseBaterai - 6.4) / (8.4 - 6.4)) * 100;

  // 3. Batasi pembacaan di rentang 0 - 100%
  if (persen > 100) persen = 100;
  if (persen < 0)   persen = 0;

  return persen;
}

void picuBuzzerBeep() {
  digitalWrite(PIN_BUZZER, HIGH);
  delay(150);
  digitalWrite(PIN_BUZZER, LOW);
}

// =========================================================================
// 🌱 PEMBACAAN SENSOR NPK - VERSI TERVERIFIKASI (TANPA SIMULASI)
// Return TRUE kalau dapat balasan valid dari sensor, FALSE kalau gagal total
// =========================================================================
bool bacaSensorNPK() {
  while (modbus.available()) modbus.read(); // Bersihkan sisa buffer lama sebelum kirim

  digitalWrite(RE_DE_PIN, HIGH); 
  delay(5);
  modbus.write(inquiryFrame, sizeof(inquiryFrame));
  modbus.flush();
  
  digitalWrite(RE_DE_PIN, LOW);  
  delay(5);
  
  unsigned long startTime = millis();
  while ((millis() - startTime < 300) && (modbus.available() < 19)) { 
    delay(1); 
  }

  int index = 0;
  while (modbus.available() && index < 19) {
    responseBuffer[index] = modbus.read();
    index++;
  }

  // Validasi ketat: harus tepat 19 byte, header harus 01 03 0E
  if (index == 19 && responseBuffer[0] == 0x01 && responseBuffer[1] == 0x03 && responseBuffer[2] == 0x0E) {
    int raw_Moisture = (responseBuffer[3] << 8)  | responseBuffer[4];
    int raw_Suhu     = (int16_t)((responseBuffer[5] << 8)  | responseBuffer[6]); // signed, suhu bisa negatif
    int raw_EC       = (responseBuffer[7] << 8)  | responseBuffer[8];
    int raw_PH       = (responseBuffer[9] << 8)  | responseBuffer[10];
    int raw_N        = (responseBuffer[11] << 8) | responseBuffer[12];
    int raw_P        = (responseBuffer[13] << 8) | responseBuffer[14];
    int raw_K        = (responseBuffer[15] << 8) | responseBuffer[16];
    
    nilai_Moisture = raw_Moisture * 0.1; 
    nilai_Suhu     = raw_Suhu * 0.1;     
    nilai_EC       = raw_EC;             
    nilai_PH       = raw_PH * 0.1;       
    nilai_N        = raw_N;              
    nilai_P        = raw_P;              
    nilai_K        = raw_K;              
    return true;
  }

  // GAGAL: tidak isi nilai apapun, biar tidak menimpa data lama secara diam-diam
  return false;
}

void setup() {
  Serial.begin(115200);
  
  ss.begin(9600, SERIAL_8N1, GPS_RX_PIN, GPS_TX_PIN);
  modbus.begin(4800, SERIAL_8N1, RS485_RX_PIN, RS485_TX_PIN);

  pinMode(SD_CS, OUTPUT);
  pinMode(TFT_CS, OUTPUT);
  pinMode(RE_DE_PIN, OUTPUT);
  pinMode(PIN_BUZZER, OUTPUT);
  
  digitalWrite(SD_CS, HIGH);
  digitalWrite(TFT_CS, HIGH);
  digitalWrite(RE_DE_PIN, LOW); 
  digitalWrite(PIN_BUZZER, LOW);
  delay(100); 

  digitalWrite(TFT_CS, LOW); 
  tft.init();
  tft.setRotation(1); 
  tft.setSwapBytes(true); 

  if (!LittleFS.begin(true)) {
    Serial.println("LittleFS gagal diinisialisasi!");
  } else {
    Serial.printf("LittleFS siap. Total: %u byte | Tersedia: %u byte\n",
                  LittleFS.totalBytes(), LittleFS.totalBytes() - LittleFS.usedBytes());
    muatKamusDariLittleFS();
  }

  tft.fillScreen(TFT_BLACK);
  tft.pushImage(0, 0, 320, 240, logoUNU); 
  delay(2500);
  
  tft.fillScreen(TFT_BLACK);
  tft.pushImage(0, 0, 320, 240, logoWil);
  delay(2500);

  preferences.begin("wifi-config", false); 
  String savedSSID = preferences.getString("ssid", "");
  String savedPASS = preferences.getString("pass", "");
  
  WiFi.mode(WIFI_STA);
  if (savedSSID != "") {
    tft.fillScreen(TFT_BLACK);
    tft.setCursor(20, 100);
    tft.setTextSize(2);
    tft.setTextColor(TFT_GREEN);
    tft.printf("Auto Connecting:\n  %s", savedSSID.c_str());
    WiFi.begin(savedSSID.c_str(), savedPASS.c_str());
    
    int c = 0;
    while (WiFi.status() != WL_CONNECTED && c < 8) { 
      delay(500);
      tft.print(".");
      c++;
    }
  } else {
    WiFi.disconnect();
  }

  halamanAktif = 0;
  buatLayoutHome();
  
  uint16_t calData[5] = { 362, 3509, 352, 3405, 7 };
  tft.setTouch(calData);
  setupWildantechBLE();
}

void loop() {
  while (ss.available() > 0) {
    gps.encode(ss.read());
  }
  bool bleGpsFix = gps.location.isValid() && gps.location.age() < 5000;
  kirimDataSensorViaBLE(bleGpsFix, gps.location.lat(), gps.location.lng());

  // ============================================================
  // KONDISI 1: STATE BERANDA UTAMA (STATE = 0)
  // ============================================================
  if (halamanAktif == 0) {
    int menuDisentuh = cekSentuhanMenu();
    
    if (menuDisentuh >= 1 && menuDisentuh <= 3) {
      halamanAktif = menuDisentuh;
      tft.fillScreen(TFT_BLACK);
      
      if (halamanAktif == 1) {
        // 🚀 KOREKSI UTAMA: Masuk ke halaman pilih acuan tanaman kamus terlebih dahulu
        subHalamanCekTanah = 0; 
        buatLayoutPilihTanamanCek(); 
      } 
      else if (halamanAktif == 2) {
        buatLayoutKamusList(); 
      }
      else if (halamanAktif == 3) {
        buatLayoutRiwayat();
      }
      delay(200);
    }
    else if (menuDisentuh == 4) { 
      halamanAktif = 4;
      tft.fillScreen(TFT_BLACK);
      tft.setTextSize(2);
      tft.setTextColor(TFT_YELLOW);
      tft.setCursor(20, 100);
      tft.print("Scanning WiFi..."); 
      
      // 🚀 PERBAIKAN: Putus sisa koneksi menggantung & bersihkan cache scan sebelumnya
      WiFi.disconnect(); 
      delay(100);
      WiFi.scanDelete(); 
      delay(100);
      
      // Jalankan scan ulang secara bersih
      jumlahWiFiDitemukan = WiFi.scanNetworks(); 
      
      // Gambar layout dengan hasil jumlah WiFi yang sebenarnya
      buatLayoutSetting(jumlahWiFiDitemukan); 
      delay(300); 
    }

    if (millis() - waktuSebelumnya >= 2000) {
      waktuSebelumnya = millis();
      
      bool gpsFix = gps.location.isValid() && gps.location.age() < 5000;
      int jumlahSatelit = gps.satellites.value();

      gambarIndikatorWiFi(WiFi.status() == WL_CONNECTED);
      gambarIndikatorBaterai(bacaPersenBateraiAsli());
      
      if (gpsFix) {
        gambarIndikatorGPS(true, jumlahSatelit);
        updateFooterGPS(true, gps.location.lat(), gps.location.lng()); 
      } else {
        gambarIndikatorGPS(false, 0);
        updateFooterGPS(false, 0.0, 0.0); 
      }
    }
  }
  
  // ============================================================
  // KONDISI 2: STATE MENU 1 - CEK TANAH LIVE MONITORING (STATE = 1)
  // ============================================================
  else if (halamanAktif == 1) {
    int hasilSentuhCek = cekSentuhanCekTanah();
    
    if (hasilSentuhCek == -1) { 
      // User klik tombol BATAL di subHalamanCekTanah = 0
      halamanAktif = 0;
      tft.fillScreen(TFT_BLACK);
      buatLayoutHome();
      delay(400); 
    }
    else if (hasilSentuhCek >= 0) {
      // User baru saja memilih tanaman dari list -> reset guard simpan untuk sesi baru
      sudahDisimpanSesiIni = false;
      tft.fillScreen(TFT_BLACK); // Bersihkan layar dulu sebelum live monitoring mulai
    }

    // === LIVE MONITORING: dijalankan TERUS-MENERUS selama di halaman hasil ===
    if (subHalamanCekTanah == 1) {
      bool berhasilBaca = bacaSensorNPK();

      if (!berhasilBaca) {
        // Komunikasi gagal total -> tampilkan layar error, JANGAN masuk halaman hasil
        tampilkanErrorSensor();
      } else {
        // Nilai kelembapan 0 menandakan probe belum membaca media tanah.
        // N/P/K dan EC dapat bernilai 0 pada tanah yang sangat kering, sehingga
        // tidak dipakai sebagai penanda probe terangkat.
        bool probeTerangkat = (nilai_Moisture == 0);

        if (probeTerangkat) {
          sudahDisimpanSesiIni = false;
          menungguStabilisasiSimpan = false;
        } else if (!sudahDisimpanSesiIni) {
          if (!menungguStabilisasiSimpan) {
            // Jangan langsung simpan pembacaan pertama. Tetap jalankan loop agar
            // GPS terus diparse selama sensor menstabilkan nilai selama 5 detik.
            mulaiStabilisasiSimpan = millis();
            menungguStabilisasiSimpan = true;
            tft.fillRect(0, 218, 320, 18, COLOR_BG);
            tft.setTextSize(1);
            tft.setTextColor(TFT_YELLOW, COLOR_BG);
            tft.setCursor(35, 224);
            tft.print("Nilai terdeteksi, menunggu stabil...");
          } else if (millis() - mulaiStabilisasiSimpan >= WAKTU_STABILISASI_SENSOR_MS) {
            // Ambil sampel terbaru setelah masa stabilisasi, lalu simpan hanya
            // jika sensor masih membaca media tanah (moisture > 0).
            menungguStabilisasiSimpan = false;
            if (bacaSensorNPK() && nilai_Moisture > 0) {
              String tanamanTerpilih = daftarKamus[tanamanDipilihCek].nama;
              sudahDisimpanSesiIni = simpanCekTanahKeSD(tanamanTerpilih);
              if (sudahDisimpanSesiIni) picuBuzzerBeep();
            }
          }
        }

        // Update tampilan live (redraw ubin parameter + rekomendasi + status simpan)
        buatLayoutCekTanah(tanamanDipilihCek, sudahDisimpanSesiIni);
      }
    }
  }

  // ============================================================
  // KONDISI 3: STATE MENU 2 - KAMUS NPK INTERAKTIF (STATE = 2)
  // ============================================================
  else if (halamanAktif == 2) {
    int statusKamus = cekSentuhanKamus();
    if (statusKamus == -1) { 
      halamanAktif = 0;
      subHalamanKamus = 0; 
      tft.fillScreen(TFT_BLACK);
      buatLayoutHome();
      delay(400);
    }
  }

  // ============================================================
  // KONDISI 4: STATE MENU 3 - LOG RIWAYAT & AUTO WIPE OUT (STATE = 3)
  // ============================================================
  else if (halamanAktif == 3) {
    int aksiRiwayat = cekSentuhanRiwayat();
    if (aksiRiwayat == -1) { 
      halamanAktif = 0;
      tft.fillScreen(TFT_BLACK);
      buatLayoutHome();
      delay(400);
    }
    else if (aksiRiwayat == 1) { 
      // Eksekusi pengiriman data masal JSON dan bersihkan internal SD Card
      uploadDataGrupKeSheets();
      delay(500);
      buatLayoutRiwayat(); // Refresh layout halaman menjadi kosong/ter-update
    }
  }
  
  // ============================================================
  // KONDISI 5: DAFTAR JARINGAN WIFI (STATE = 4)
  // ============================================================
  else if (halamanAktif == 4) {
    int statusKlik = cekKlikDaftarWiFi(jumlahWiFiDitemukan);
    if (statusKlik == -1) { 
      halamanAktif = 0; 
      tft.fillScreen(TFT_BLACK);
      buatLayoutHome(); 
      delay(300); 
    }
    else if (statusKlik >= 0) { 
      indexWiFiDipilih = statusKlik;
      halamanAktif = 41; 
      inputPasswordUser = ""; 
      statusShiftPapanKetik = false; 
      buatLayoutInputPassword(WiFi.SSID(indexWiFiDipilih), inputPasswordUser, statusShiftPapanKetik);
      delay(400);
    }
  }
  
  // ============================================================
  // KONDISI 6: KEYBOARD INPUT PASSWORD WIFI (STATE = 41)
  // ============================================================
  else if (halamanAktif == 41) {
    String hasilSentuh = cekSentuhanKeyboardQWERTY(statusShiftPapanKetik);
    
    if (hasilSentuh != "") {
      if (hasilSentuh == "BATAL") {
        halamanAktif = 4; 
        buatLayoutSetting(jumlahWiFiDitemukan);
        delay(400);
      }
      else if (hasilSentuh == "SHIFT") {
        statusShiftPapanKetik = !statusShiftPapanKetik; 
        buatLayoutInputPassword(WiFi.SSID(indexWiFiDipilih), inputPasswordUser, statusShiftPapanKetik);
        delay(400); 
      }
      else if (hasilSentuh == "BACKSPACE") {
        if (inputPasswordUser.length() > 0) {
          inputPasswordUser.remove(inputPasswordUser.length() - 1);
          buatLayoutInputPassword(WiFi.SSID(indexWiFiDipilih), inputPasswordUser, statusShiftPapanKetik);
        }
        delay(250); 
      }
      else if (hasilSentuh == "CONN") {
        tft.fillScreen(TFT_BLACK);
        tft.setCursor(20, 100);
        tft.setTextSize(2);
        tft.setTextColor(TFT_CYAN);
        tft.print("Connecting to WiFi...");
        
        String targetSSID = WiFi.SSID(indexWiFiDipilih);
        WiFi.begin(targetSSID.c_str(), inputPasswordUser.c_str()); 
        
        int counter = 0;
        while (WiFi.status() != WL_CONNECTED && counter < 12) {
          delay(500);
          tft.print(".");
          counter++;
        }
        
        if (WiFi.status() == WL_CONNECTED) {
          preferences.putString("ssid", targetSSID);
          preferences.putString("pass", inputPasswordUser);
          picuBuzzerBeep();
        }
        
        halamanAktif = 0; 
        buatLayoutHome();
        delay(300);
      }
      else {
        if (inputPasswordUser.length() < 18) { 
          inputPasswordUser += hasilSentuh; 
          buatLayoutInputPassword(WiFi.SSID(indexWiFiDipilih), inputPasswordUser, statusShiftPapanKetik);
        }
        delay(250); 
      }
    }
  }
}
