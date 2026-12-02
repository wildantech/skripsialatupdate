#ifndef BLE_WILDANTECH_H
#define BLE_WILDANTECH_H

#include <Arduino.h>
#include <BLEDevice.h>
#include <BLEServer.h>
#include <BLEUtils.h>
#include <BLE2902.h>

#define WILDANTECH_BLE_NAME      "Wildantech-NPK"
#define WILDANTECH_SERVICE_UUID  "4fafc201-1fb5-459e-8fcc-c5c9c331914b"
#define WILDANTECH_CHAR_SENSOR   "beb5483e-36e1-4688-b7f5-ea07361b26a8"
#define WILDANTECH_CHAR_CMD      "beb5483e-36e1-4688-b7f5-ea07361b26a9"

BLEServer* pWildanServer = nullptr;
BLECharacteristic* pSensorChar = nullptr;
BLECharacteristic* pCmdChar = nullptr;
bool bleDeviceConnected = false;
unsigned long lastBleNotifyMs = 0;

extern bool bacaSensorNPK();
extern void picuBuzzerBeep();
extern int bacaPersenBateraiAsli();
extern float nilai_N, nilai_P, nilai_K, nilai_PH, nilai_EC, nilai_Moisture, nilai_Suhu;

class WildanServerCallbacks : public BLEServerCallbacks {
  void onConnect(BLEServer* pServer) override {
    bleDeviceConnected = true;
    Serial.println("[BLE] Aplikasi Wildantech terhubung!");
  }
  void onDisconnect(BLEServer* pServer) override {
    bleDeviceConnected = false;
    Serial.println("[BLE] Aplikasi terputus, mulai advertising ulang...");
    pServer->getAdvertising()->start();
  }
};

class WildanCmdCallbacks : public BLECharacteristicCallbacks {
  void onWrite(BLECharacteristic* pCharacteristic) override {
    String cmd = pCharacteristic->getValue().c_str();
    cmd.trim();
    if (cmd == "READ_NOW") {
      bacaSensorNPK();
      lastBleNotifyMs = 0; // paksa kirim segera
    } else if (cmd == "BEEP") {
      picuBuzzerBeep();
    }
  }
};

void setupWildantechBLE() {
  BLEDevice::init(WILDANTECH_BLE_NAME);
  pWildanServer = BLEDevice::createServer();
  pWildanServer->setCallbacks(new WildanServerCallbacks());

  BLEService* pService = pWildanServer->createService(WILDANTECH_SERVICE_UUID);

  pSensorChar = pService->createCharacteristic(
    WILDANTECH_CHAR_SENSOR,
    BLECharacteristic::PROPERTY_READ | BLECharacteristic::PROPERTY_NOTIFY
  );
  pSensorChar->addDescriptor(new BLE2902());

  pCmdChar = pService->createCharacteristic(
    WILDANTECH_CHAR_CMD,
    BLECharacteristic::PROPERTY_WRITE
  );
  pCmdChar->setCallbacks(new WildanCmdCallbacks());

  pService->start();
  BLEAdvertising* pAdvertising = BLEDevice::getAdvertising();
  pAdvertising->addServiceUUID(WILDANTECH_SERVICE_UUID);
  pAdvertising->setScanResponse(true);
  pAdvertising->start();

  Serial.println("[BLE] Siap pairing sebagai Wildantech-NPK");
}

void kirimDataSensorViaBLE(bool gpsFix, double lat, double lon) {
  if (!bleDeviceConnected || pSensorChar == nullptr) return;
  if (millis() - lastBleNotifyMs < 1500) return;
  lastBleNotifyMs = millis();

  // Pastikan bacaan sensor terbaru saat streaming BLE
  bacaSensorNPK();

  char jsonBuf[240];
  if (gpsFix) {
    snprintf(
      jsonBuf, sizeof(jsonBuf),
      "{\"n\":%.1f,\"p\":%.1f,\"k\":%.1f,\"ph\":%.1f,\"ec\":%.0f,\"temp\":%.1f,\"moist\":%.1f,\"lat\":%.6f,\"lon\":%.6f,\"bat\":%d}",
      nilai_N, nilai_P, nilai_K, nilai_PH, nilai_EC, nilai_Suhu, nilai_Moisture, lat, lon, bacaPersenBateraiAsli()
    );
  } else {
    snprintf(
      jsonBuf, sizeof(jsonBuf),
      "{\"n\":%.1f,\"p\":%.1f,\"k\":%.1f,\"ph\":%.1f,\"ec\":%.0f,\"temp\":%.1f,\"moist\":%.1f,\"lat\":null,\"lon\":null,\"bat\":%d}",
      nilai_N, nilai_P, nilai_K, nilai_PH, nilai_EC, nilai_Suhu, nilai_Moisture, bacaPersenBateraiAsli()
    );
  }

  pSensorChar->setValue(jsonBuf);
  pSensorChar->notify();
}

#endif
