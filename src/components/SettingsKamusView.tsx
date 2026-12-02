import {type User} from 'firebase/auth';
import {
  Check,
  Cloud,
  Copy,
  Cpu,
  Download,
  ExternalLink,
  LogOut,
  Ruler,
  Smartphone,
} from 'lucide-react';
import React, {useState} from 'react';
import {type KamusTanaman} from '../lib/agronomy';
import {type AreaUnit} from '../lib/parcels';
import {KamusNpkView} from './KamusNpkView';
import {PWAInstallButton} from './PWAInstallButton';

interface SettingsKamusViewProps {
  kamusList: KamusTanaman[];
  onAddCrop: (crop: KamusTanaman) => void;
  onRemoveCrop: (id: string) => void;
  areaUnit: AreaUnit;
  onChangeAreaUnit: (unit: AreaUnit) => void;
  cloudUser: User | null;
  cloudSyncing: boolean;
  onSignInGoogle: () => void;
  onSignOutCloud: () => void;
}

const FIRMWARE_FILES = [
  {
    id: 'ble_header',
    name: 'BleWildantech.h',
    desc: 'Library server BLE GATT ESP32 (streaming JSON 7-sensor + baterai + GPS setiap 1.5 detik).',
    url: '/firmware/BleWildantech.h',
  },
  {
    id: 'kembali_ino',
    name: 'kembali_ble.ino',
    desc: 'Sketch utama yang telah disuntikkan dukungan BLE Web Bluetooth dari wildantech/skripsi.',
    url: '/firmware/kembali_ble.ino',
  },
  {
    id: 'readme',
    name: 'README_SKRIPSIALATUPDATE.md',
    desc: 'Panduan konfigurasi Partition Scheme Arduino IDE (Huge APP) dan integrasi repo.',
    url: '/firmware/README_SKRIPSIALATUPDATE.md',
  },
];

export const SettingsKamusView: React.FC<SettingsKamusViewProps> = ({
  kamusList,
  onAddCrop,
  onRemoveCrop,
  areaUnit,
  onChangeAreaUnit,
  cloudUser,
  cloudSyncing,
  onSignInGoogle,
  onSignOutCloud,
}) => {
  const [previewTitle, setPreviewTitle] = useState<string | null>(null);
  const [previewContent, setPreviewContent] = useState<string>('');
  const [copiedFile, setCopiedFile] = useState<string | null>(null);

  const handlePreviewFirmware = async (name: string, url: string) => {
    try {
      const res = await fetch(url);
      const text = await res.text();
      setPreviewTitle(name);
      setPreviewContent(text);
    } catch {
      setPreviewTitle(name);
      setPreviewContent('Gagal memuat isi file firmware.');
    }
  };

  const handleCopyFirmware = async (name: string, url: string) => {
    try {
      const res = await fetch(url);
      const text = await res.text();
      await navigator.clipboard.writeText(text);
      setCopiedFile(name);
      setTimeout(() => setCopiedFile(null), 2000);
    } catch {
      // Fallback to preview if clipboard denied
      handlePreviewFirmware(name, url);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top 2-Column Settings Cards: Area Unit + Firmware Update Repo */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Card 1: Preferensi Satuan Luas & Instalasi Aplikasi */}
        <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-5">
          <div>
            <div className="flex items-center gap-2">
              <Ruler className="h-4 w-4 text-emerald-700" />
              <h2 className="text-base font-bold text-slate-900">
                Satuan Luas Lahan &amp; Aplikasi
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-600">
              Pilih satuan luas bawaan saat melihat petak di peta maupun
              menghitung racikan pupuk.
            </p>

            <div className="mt-3 grid grid-cols-3 gap-2">
              {(
                [
                  ['m2', 'Meter Persegi', 'm²'],
                  ['ubin', 'Ubin Jawa', '1 ubin = 14 m²'],
                  ['ha', 'Hektar', '1 ha = 10.000 m²'],
                ] as const
              ).map(([unit, title, sub]) => {
                const active = areaUnit === unit;
                return (
                  <button
                    key={unit}
                    type="button"
                    onClick={() => onChangeAreaUnit(unit)}
                    className={`rounded-xl border p-2.5 text-left transition-colors cursor-pointer ${
                      active
                        ? 'border-emerald-700 bg-emerald-50 text-emerald-950'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span className="block text-xs font-bold">{title}</span>
                    <span className="mt-0.5 block text-[10px] text-slate-500">
                      {sub}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="border-t border-slate-200 pt-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <Cloud
                  className={`mt-0.5 h-4 w-4 shrink-0 ${
                    cloudSyncing
                      ? 'animate-pulse text-amber-600'
                      : cloudUser
                        ? 'text-emerald-700'
                        : 'text-slate-400'
                  }`}
                />
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Akun &amp; Database Cloud (Lintas HP)
                  </h3>
                  <p className="mt-0.5 text-xs leading-relaxed text-slate-600">
                    {cloudUser
                      ? `Terhubung sebagai ${cloudUser.displayName ?? 'Pengguna'} (${cloudUser.email ?? ''}). Petak lahan & foto tersinkronisasi otomatis.`
                      : 'Masuk dengan akun Google untuk menyimpan petak lahan dan foto agar dapat dibuka dari HP lain.'}
                  </p>
                </div>
              </div>
              {cloudUser ? (
                <button
                  type="button"
                  onClick={onSignOutCloud}
                  className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <LogOut className="h-3 w-3" />
                  Keluar
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onSignInGoogle}
                  className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-emerald-900 px-3 text-[11px] font-semibold text-white hover:bg-emerald-800 cursor-pointer"
                >
                  <Cloud className="h-3.5 w-3.5" />
                  Masuk Google
                </button>
              )}
            </div>
          </div>

          <div className="border-t border-slate-200 pt-4">
            <div className="flex items-start gap-3">
              <img
                src="/pwa-192x192.png"
                alt="Logo Wildtech SIG"
                className="h-12 w-12 shrink-0 rounded-xl border border-slate-200 object-cover shadow-xs"
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <Smartphone className="h-4 w-4 text-emerald-700" />
                  <h3 className="text-sm font-bold text-slate-900">
                    Aplikasi Android (APK &amp; PWA)
                  </h3>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  Logo baru <strong>Wildtech SIG</strong> sudah tertanam untuk{' '}
                  <strong>PWA WebAPK</strong> maupun proyek Android{' '}
                  <strong>Capacitor</strong> (<code>com.wildtech.sig</code>)
                  lengkap dengan izin GPS &amp; Bluetooth LE.
                </p>
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <PWAInstallButton />
            </div>

            <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-[11px] leading-relaxed text-slate-600">
              <p className="font-semibold text-slate-800">
                Cara Mendapatkan File .apk:
              </p>
              <ul className="mt-1 list-disc space-y-1 pl-4">
                <li>
                  <strong>Otomatis via GitHub:</strong> Unggah proyek ke repo{' '}
                  <code>wildantech/skripsialatupdate</code> — workflow{' '}
                  <code>build-apk.yml</code> langsung membangun file{' '}
                  <code>Wildtech-SIG-debug.apk</code> di tab{' '}
                  <strong>Actions</strong>.
                </li>
                <li>
                  <strong>Lokal (Android Studio):</strong> Jalankan{' '}
                  <code>npm run build &amp;&amp; npx cap open android</code>{' '}
                  lalu pilih <strong>Build APK(s)</strong>.
                </li>
              </ul>
            </div>
          </div>
        </section>

        {/* Card 2: Firmware ESP32 BLE Update (wildantech/skripsialatupdate) */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-7">
          <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <div className="flex items-center gap-2">
                <Cpu className="h-4 w-4 text-emerald-700" />
                <h2 className="text-base font-bold text-slate-900">
                  Pembaruan Kode Alat ESP32 (skripsialatupdate)
                </h2>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                Kode firmware ESP32 dengan penambahan modul{' '}
                <strong>Bluetooth Low Energy (BLE)</strong> sudah disiapkan di
                bawah ini. Unduh dan unggah ke repositori GitHub baru Anda:{' '}
                <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono-data text-[11px] font-semibold text-slate-900">
                  wildantech/skripsialatupdate
                </code>
                .
              </p>
            </div>
            <a
              href="https://github.com/new"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-50"
            >
              Buat Repo GitHub
              <ExternalLink className="h-3 w-3 text-slate-500" />
            </a>
          </div>

          <div className="mt-3.5 space-y-2.5">
            {FIRMWARE_FILES.map((file) => (
              <div
                key={file.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3"
              >
                <div className="min-w-0 flex-1">
                  <p className="font-mono-data text-xs font-bold text-slate-900">
                    {file.name}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-600">
                    {file.desc}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => handlePreviewFirmware(file.name, file.url)}
                    className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                  >
                    Lihat
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCopyFirmware(file.name, file.url)}
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                  >
                    {copiedFile === file.name ? (
                      <Check className="h-3 w-3 text-emerald-700" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                    {copiedFile === file.name ? 'Tersalin' : 'Salin'}
                  </button>
                  <a
                    href={file.url}
                    download={file.name}
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-emerald-900 px-2.5 text-[11px] font-semibold text-white hover:bg-emerald-800"
                  >
                    <Download className="h-3 w-3" />
                    Unduh
                  </a>
                </div>
              </div>
            ))}
          </div>

          {previewTitle && (
            <div className="mt-4 overflow-hidden rounded-xl border border-slate-200 bg-slate-950 text-slate-100">
              <div className="flex items-center justify-between border-b border-slate-800 px-3.5 py-2 text-xs">
                <span className="font-mono-data font-semibold">
                  {previewTitle}
                </span>
                <button
                  type="button"
                  onClick={() => setPreviewTitle(null)}
                  className="text-slate-400 hover:text-white cursor-pointer"
                >
                  Tutup
                </button>
              </div>
              <pre className="max-h-60 overflow-auto p-3.5 font-mono-data text-[11px] leading-relaxed">
                {previewContent}
              </pre>
            </div>
          )}
        </section>
      </div>

      {/* Kamus Acuan NPK & Kalkulator Bawaan */}
      <KamusNpkView
        kamusList={kamusList}
        onAddCrop={onAddCrop}
        onRemoveCrop={onRemoveCrop}
      />
    </div>
  );
};
