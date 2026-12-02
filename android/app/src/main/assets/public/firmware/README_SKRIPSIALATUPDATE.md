# Panduan Pembaruan Firmware ESP32 (`skripsialatupdate`)

Repositori baru: `wildantech/skripsialatupdate`

## Perubahan yang Ditambahkan dari `wildantech/skripsi`
1. Tambahkan file `BleWildantech.h` ke folder sketch Arduino IDE yang sama dengan `kembali.ino`.
2. Pada bagian atas `kembali.ino` (di bawah `#include "DisplayRiwayat.h"`), tambahkan:
   ```cpp
   #include "BleWildantech.h"
   ```
3. Pada `setup()` (setelah `tft.setTouch(calData);`), tambahkan:
   ```cpp
   setupWildantechBLE();
   ```
4. Pada `loop()` (paling atas setelah loop `gps.encode(ss.read());`), tambahkan:
   ```cpp
   bool gpsFixNow = gps.location.isValid() && gps.location.age() < 5000;
   kirimDataSensorViaBLE(gpsFixNow, gps.location.lat(), gps.location.lng());
   ```

## Catatan Penting ESP32 Partition Scheme
Karena firmware memakai **WiFi + HTTPClient + LittleFS + TFT_eSPI + BLE** sekaligus, di Arduino IDE pastikan pilih:
- **Tools → Partition Scheme → Huge APP (3MB No OTA / 1MB SPIFFS)** atau **Minimal SPIFFS (1.9MB APP)** agar flash ESP32 muat dengan lega.
- Jika muncul error memori BLE saat dipakai bersamaan dengan WiFi, cukup aktifkan mode BLE di lapangan (WiFi dipanggil hanya saat upload di menu Riwayat).
