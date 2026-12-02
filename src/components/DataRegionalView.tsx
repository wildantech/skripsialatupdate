import {type User} from 'firebase/auth';
import {
  BarChart3,
  Camera,
  Cloud,
  Layers,
  Lock,
  MapPin,
  Share2,
  Table2,
} from 'lucide-react';
import React, {useState} from 'react';
import {type KamusTanaman, type SoilMeasurement} from '../lib/agronomy';
import {
  type AreaUnit,
  computeParcelAreaM2,
  formatParcelArea,
  type LandParcel,
} from '../lib/parcels';
import {DataTableView} from './DataTableView';
import {RegionalAnalyticsView} from './RegionalAnalyticsView';

interface DataRegionalViewProps {
  measurements: SoilMeasurement[];
  kamusList: KamusTanaman[];
  parcels: LandParcel[];
  areaUnit: AreaUnit;
  totalVillagesInGeoJson: number;
  onFocusVillage: (desa: string, kecamatan: string) => void;
  onInspectOnMap: (m: SoilMeasurement) => void;
  onOpenSurvey: () => void;
  onAnalyzeParcel: (p: LandParcel) => void;
  cloudUser: User | null;
  cloudSyncing: boolean;
  onSignInGoogle: () => void;
  onToggleShareParcel: (parcel: LandParcel) => void;
  onOpenParcelOnMap: (parcel: LandParcel) => void;
}

export const DataRegionalView: React.FC<DataRegionalViewProps> = ({
  measurements,
  kamusList,
  parcels,
  areaUnit,
  totalVillagesInGeoJson,
  onFocusVillage,
  onInspectOnMap,
  onOpenSurvey,
  onAnalyzeParcel,
  cloudUser,
  cloudSyncing,
  onSignInGoogle,
  onToggleShareParcel,
  onOpenParcelOnMap,
}) => {
  const [subTab, setSubTab] = useState<'analitik' | 'tabel' | 'petak'>(
    'analitik'
  );

  const unsyncedCount = parcels.filter(
    (p) => p.samples.length > 0 && !p.syncedToSheet
  ).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 no-print">
        <div>
          <h1 className="text-base font-bold text-slate-900">
            Data Sensor &amp; Analitik Wilayah
          </h1>
          <p className="text-xs text-slate-500">
            Rekapitulasi desa Wonosobo, daftar petak lahan cloud, dan log penuh
            Google Sheets.
          </p>
        </div>

        <div className="flex items-center rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs font-semibold">
          <button
            type="button"
            onClick={() => setSubTab('analitik')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 cursor-pointer ${
              subTab === 'analitik'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <BarChart3 className="h-3.5 w-3.5" />
            Analitik Wilayah
          </button>
          <button
            type="button"
            onClick={() => setSubTab('tabel')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 cursor-pointer ${
              subTab === 'tabel'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Table2 className="h-3.5 w-3.5" />
            Log Sensor ({measurements.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('petak')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 cursor-pointer ${
              subTab === 'petak'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            Petak Lahan ({parcels.length})
          </button>
        </div>
      </div>

      {unsyncedCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900 no-print">
          <span>
            Ada <strong>{unsyncedCount} petak survei lokal</strong> yang belum
            dikirim ke Google Sheets.
          </span>
          <button
            type="button"
            onClick={onOpenSurvey}
            className="rounded-lg border border-amber-300 bg-white px-3 py-1 font-semibold text-amber-900 hover:bg-amber-100 cursor-pointer"
          >
            Buka Menu Survei &amp; Sinkronkan
          </button>
        </div>
      )}

      {subTab === 'analitik' && (
        <RegionalAnalyticsView
          measurements={measurements}
          kamusList={kamusList}
          totalVillagesInGeoJson={totalVillagesInGeoJson}
          onFocusVillage={onFocusVillage}
        />
      )}

      {subTab === 'tabel' && (
        <DataTableView
          measurements={measurements}
          kamusList={kamusList}
          onInspectOnMap={onInspectOnMap}
        />
      )}

      {subTab === 'petak' && (
        <div className="space-y-3">
          {/* Cloud Sync Banner */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs">
            <div className="flex items-center gap-2.5">
              <Cloud
                className={`h-4 w-4 ${
                  cloudSyncing
                    ? 'animate-pulse text-amber-600'
                    : cloudUser
                      ? 'text-emerald-700'
                      : 'text-slate-400'
                }`}
              />
              <div>
                <p className="font-bold text-slate-900">
                  {cloudUser
                    ? `Database Cloud Aktif (${cloudUser.email ?? cloudUser.displayName})`
                    : 'Mode Penyimpanan Lokal (Belum Terhubung ke Cloud)'}
                </p>
                <p className="text-[11px] text-slate-500">
                  {cloudUser
                    ? 'Semua petak lahan dan foto Anda otomatis sinkron dan dapat dibuka dari HP lain.'
                    : 'Masuk dengan akun Google agar petak lahan dan foto tersimpan di cloud dan bisa diakses dari HP lain.'}
                </p>
              </div>
            </div>
            {!cloudUser && (
              <button
                type="button"
                onClick={onSignInGoogle}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-emerald-900 px-3 text-xs font-semibold text-white hover:bg-emerald-800 cursor-pointer"
              >
                <Cloud className="h-3.5 w-3.5" />
                Masuk Google
              </button>
            )}
          </div>

          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <th className="px-4 py-3 font-semibold">Nama Petak</th>
                    <th className="px-4 py-3 font-semibold">
                      Komoditas Target
                    </th>
                    <th className="px-4 py-3 text-right font-semibold">Luas</th>
                    <th className="px-4 py-3 text-right font-semibold">
                      Sampel / Foto
                    </th>
                    <th className="px-4 py-3 font-semibold">Status Cloud</th>
                    <th className="px-4 py-3 text-right font-semibold">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {parcels.length === 0 ? (
                    <tr>
                      <td
                        colSpan={6}
                        className="px-4 py-8 text-center text-slate-500"
                      >
                        Belum ada petak lahan. Buat petak baru melalui Peta SIG
                        atau Survei &amp; Alat.
                      </td>
                    </tr>
                  ) : (
                    parcels.map((p) => {
                      const isOwned = !p.uid || p.uid === cloudUser?.uid;
                      return (
                        <tr key={p.id} className="hover:bg-slate-50">
                          <td className="px-4 py-3">
                            <span className="font-semibold text-slate-900">
                              {p.name}
                            </span>
                            {p.owner && (
                              <span className="block text-[11px] text-slate-500">
                                Pemilik: {p.owner}
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-slate-700">
                            {p.targetCrop || 'Singkong'}
                          </td>
                          <td className="px-4 py-3 text-right font-mono-data text-slate-800">
                            {formatParcelArea(
                              computeParcelAreaM2(p.coordinates),
                              areaUnit
                            )}
                          </td>
                          <td className="px-4 py-3 text-right font-mono-data text-slate-900">
                            <span className="font-semibold">
                              {p.samples.length} ttk
                            </span>
                            <span className="ml-1.5 inline-flex items-center gap-0.5 text-[11px] text-slate-500">
                              <Camera className="h-3 w-3" />
                              {p.photoCount ?? 0}
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {p.syncedToCloud ? (
                                <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                                  <Cloud className="h-3 w-3" />
                                  Cloud
                                </span>
                              ) : (
                                <span className="font-medium text-amber-700">
                                  Lokal HP
                                </span>
                              )}
                              {isOwned && (
                                <button
                                  type="button"
                                  onClick={() => onToggleShareParcel(p)}
                                  className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-semibold cursor-pointer ${
                                    p.isShared
                                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                                      : 'border-slate-200 bg-white text-slate-600'
                                  }`}
                                >
                                  {p.isShared ? (
                                    <Share2 className="h-2.5 w-2.5" />
                                  ) : (
                                    <Lock className="h-2.5 w-2.5" />
                                  )}
                                  {p.isShared ? 'Dibagikan' : 'Pribadi'}
                                </button>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              {p.coordinates.length >= 3 && (
                                <button
                                  type="button"
                                  onClick={() => onOpenParcelOnMap(p)}
                                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                                >
                                  <MapPin className="h-3 w-3 text-emerald-700" />
                                  Peta
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => onAnalyzeParcel(p)}
                                className="rounded-md border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-50 cursor-pointer"
                              >
                                Analisis
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
