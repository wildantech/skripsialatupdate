import {BleClient} from '@capacitor-community/bluetooth-le';
import {Capacitor} from '@capacitor/core';

export const WILDANTECH_BLE_SERVICE = '4fafc201-1fb5-459e-8fcc-c5c9c331914b';
export const WILDANTECH_CHAR_SENSOR = 'beb5483e-36e1-4688-b7f5-ea07361b26a8';
export const WILDANTECH_CHAR_CMD = 'beb5483e-36e1-4688-b7f5-ea07361b26a9';

export interface BleSensorPacket {
  n: number;
  p: number;
  k: number;
  ph: number;
  ec: number;
  temp: number;
  moist: number;
  lat: number | null;
  lon: number | null;
  bat?: number;
  gpsValid?: boolean;
  receivedAt: string;
}

interface BluetoothRemoteGATTCharacteristicLike {
  startNotifications: () => Promise<void>;
  addEventListener: (
    type: string,
    listener: (ev: Event) => void
  ) => void;
  writeValue: (data: BufferSource) => Promise<void>;
  readValue: () => Promise<DataView>;
}

interface BluetoothDeviceLike {
  name?: string;
  gatt?: {
    connected: boolean;
    connect: () => Promise<{
      getPrimaryService: (uuid: string) => Promise<{
        getCharacteristic: (
          uuid: string
        ) => Promise<BluetoothRemoteGATTCharacteristicLike>;
      }>;
    }>;
    disconnect: () => void;
  };
  addEventListener: (type: string, listener: () => void) => void;
}

export function isWebBluetoothSupported(): boolean {
  if (Capacitor.isNativePlatform()) {
    return true;
  }
  return (
    typeof navigator !== 'undefined' &&
    'bluetooth' in navigator &&
    typeof (navigator as unknown as {bluetooth?: {requestDevice?: unknown}})
      .bluetooth?.requestDevice === 'function'
  );
}

export function parseBlePayload(rawText: string): BleSensorPacket | null {
  try {
    const cleaned = rawText.trim();
    if (!cleaned) return null;
    const obj = JSON.parse(cleaned) as Record<string, unknown>;
    const latNum = Number(obj.lat);
    const lonNum = Number(obj.lon);
    const hasLatLon =
      Number.isFinite(latNum) &&
      Number.isFinite(lonNum) &&
      Math.abs(latNum) > 0.1 &&
      Math.abs(lonNum) > 0.1;

    return {
      n: Number(obj.n) || 0,
      p: Number(obj.p) || 0,
      k: Number(obj.k) || 0,
      ph: Number(obj.ph) || 0,
      ec: Number(obj.ec) || 0,
      temp: Number(obj.temp) || 0,
      moist: Number(obj.moist) || 0,
      lat: hasLatLon ? latNum : null,
      lon: hasLatLon ? lonNum : null,
      bat: obj.bat !== undefined ? Number(obj.bat) : undefined,
      gpsValid: hasLatLon,
      receivedAt: new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export interface BleConnectionHandle {
  deviceName: string;
  disconnect: () => void;
  sendCommand: (cmd: string) => Promise<void>;
}

async function connectNativeCapacitorBle(params: {
  onReading: (packet: BleSensorPacket) => void;
  onDisconnect: () => void;
}): Promise<BleConnectionHandle> {
  await BleClient.initialize({androidNeverForLocation: true});

  try {
    const enabled = await BleClient.isEnabled();
    if (!enabled) {
      await BleClient.requestEnable();
    }
  } catch {
    // Ignore if user needs manual toggle or already enabled
  }

  try {
    await BleClient.setDisplayStrings({
      scanning: 'Mencari alat Wildtech / ESP32...',
      cancel: 'Batal',
      availableDevices: 'Pilih Perangkat BLE',
      noDeviceFound:
        'Alat belum ditemukan. Pastikan ESP32 menyala & Bluetooth HP aktif.',
    });
  } catch {
    // Optional helper
  }

  const device = await BleClient.requestDevice({
    optionalServices: [WILDANTECH_BLE_SERVICE],
  });

  await BleClient.connect(
    device.deviceId,
    () => {
      params.onDisconnect();
    },
    {timeout: 12000}
  );

  try {
    await BleClient.discoverServices(device.deviceId);
  } catch {
    // Some Android stacks auto-discover during connect
  }

  const decoder = new TextDecoder('utf-8');
  const encoder = new TextEncoder();

  await BleClient.startNotifications(
    device.deviceId,
    WILDANTECH_BLE_SERVICE,
    WILDANTECH_CHAR_SENSOR,
    (value) => {
      const text = decoder.decode(value);
      const packet = parseBlePayload(text);
      if (packet) {
        params.onReading(packet);
      }
    }
  );

  // Read initial value immediately
  try {
    const initial = await BleClient.read(
      device.deviceId,
      WILDANTECH_BLE_SERVICE,
      WILDANTECH_CHAR_SENSOR
    );
    const packet = parseBlePayload(decoder.decode(initial));
    if (packet) params.onReading(packet);
  } catch {
    // Ignore if notify-only
  }

  return {
    deviceName: device.name || 'Wildtech ESP32',
    disconnect: () => {
      void BleClient.stopNotifications(
        device.deviceId,
        WILDANTECH_BLE_SERVICE,
        WILDANTECH_CHAR_SENSOR
      )
        .catch(() => {})
        .finally(() => {
          void BleClient.disconnect(device.deviceId).catch(() => {});
        });
    },
    sendCommand: async (cmd: string) => {
      const bytes = encoder.encode(cmd);
      const view = new DataView(
        bytes.buffer,
        bytes.byteOffset,
        bytes.byteLength
      );
      try {
        await BleClient.write(
          device.deviceId,
          WILDANTECH_BLE_SERVICE,
          WILDANTECH_CHAR_CMD,
          view
        );
      } catch {
        await BleClient.writeWithoutResponse(
          device.deviceId,
          WILDANTECH_BLE_SERVICE,
          WILDANTECH_CHAR_CMD,
          view
        );
      }
    },
  };
}

export async function connectWildantechBle(params: {
  onReading: (packet: BleSensorPacket) => void;
  onDisconnect: () => void;
}): Promise<BleConnectionHandle> {
  if (Capacitor.isNativePlatform()) {
    return connectNativeCapacitorBle(params);
  }

  if (!isWebBluetoothSupported()) {
    throw new Error(
      'Browser ini belum mendukung Web Bluetooth. Gunakan Google Chrome di Android/Desktop atau aplikasi Android Wildtech SIG.'
    );
  }

  const bt = (
    navigator as unknown as {
      bluetooth: {
        requestDevice: (opts: unknown) => Promise<BluetoothDeviceLike>;
      };
    }
  ).bluetooth;

  const device = await bt.requestDevice({
    filters: [
      {namePrefix: 'Wildtech'},
      {namePrefix: 'Wildantech'},
      {services: [WILDANTECH_BLE_SERVICE]},
    ],
    optionalServices: [WILDANTECH_BLE_SERVICE],
  });

  device.addEventListener('gattserverdisconnected', () => {
    params.onDisconnect();
  });

  const server = await device.gatt?.connect();
  if (!server) {
    throw new Error('Gagal terhubung ke GATT server ESP32.');
  }

  const service = await server.getPrimaryService(WILDANTECH_BLE_SERVICE);
  const sensorChar = await service.getCharacteristic(WILDANTECH_CHAR_SENSOR);

  let cmdChar: BluetoothRemoteGATTCharacteristicLike | null = null;
  try {
    cmdChar = await service.getCharacteristic(WILDANTECH_CHAR_CMD);
  } catch {
    cmdChar = null;
  }

  const decoder = new TextDecoder('utf-8');
  await sensorChar.startNotifications();
  sensorChar.addEventListener('characteristicvaluechanged', (ev: Event) => {
    const target = ev.target as unknown as {value?: DataView};
    if (!target?.value) return;
    const text = decoder.decode(target.value);
    const packet = parseBlePayload(text);
    if (packet) {
      params.onReading(packet);
    }
  });

  // Read initial value immediately
  try {
    const initial = await sensorChar.readValue();
    const packet = parseBlePayload(decoder.decode(initial));
    if (packet) params.onReading(packet);
  } catch {
    // Ignore if notify-only
  }

  const encoder = new TextEncoder();

  return {
    deviceName: device.name || 'Wildtech ESP32',
    disconnect: () => {
      if (device.gatt?.connected) {
        device.gatt.disconnect();
      }
    },
    sendCommand: async (cmd: string) => {
      if (!cmdChar) return;
      await cmdChar.writeValue(encoder.encode(cmd));
    },
  };
}
