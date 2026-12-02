import {ArrowUpRight, MapPin, Sprout} from 'lucide-react';
import React, {useMemo} from 'react';
import {
  analyzeSoilMeasurement,
  type KamusTanaman,
  type SoilMeasurement,
} from '../lib/agronomy';

interface RegionalAnalyticsViewProps {
  measurements: SoilMeasurement[];
  kamusList: KamusTanaman[];
  totalVillagesInGeoJson: number;
  onFocusVillage: (desa: string, kecamatan: string) => void;
}

export const RegionalAnalyticsView: React.FC<RegionalAnalyticsViewProps> = ({
  measurements,
  kamusList,
  totalVillagesInGeoJson,
  onFocusVillage,
}) => {
  const analytics = useMemo(() => {
    let mappedCount = 0;
    let wonosoboCount = 0;
    let kritisCount = 0;
    let perhatianCount = 0;
    let optimalCount = 0;

    let nLowCount = 0;
    let pLowCount = 0;
    let kLowCount = 0;
    let phAcidCount = 0;
    let phAlkalineCount = 0;

    const cropMap = new Map<string, number>();
    const villageMap = new Map<
      string,
      {
        desa: string;
        kecamatan: string;
        inWonosobo: boolean;
        count: number;
        kritis: number;
        sumN: number;
        sumP: number;
        sumK: number;
        sumPh: number;
        sumMoist: number;
        crops: Map<string, number>;
      }
    >();

    for (const m of measurements) {
      if (m.hasGps) mappedCount++;
      if (m.inWonosobo) wonosoboCount++;

      const res = analyzeSoilMeasurement(m, kamusList);
      if (res.status === 'kritis') kritisCount++;
      else if (res.status === 'perhatian') perhatianCount++;
      else optimalCount++;

      if (res.nDeficit > 0) nLowCount++;
      if (res.pDeficit > 0) pLowCount++;
      if (res.kDeficit > 0) kLowCount++;
      if (res.phCondition === 'Asam') phAcidCount++;
      if (res.phCondition === 'Basa') phAlkalineCount++;

      cropMap.set(m.tanaman, (cropMap.get(m.tanaman) ?? 0) + 1);

      if (m.hasGps) {
        const key = `${m.desa}::${m.kecamatan}`;
        const prev = villageMap.get(key) ?? {
          desa: m.desa,
          kecamatan: m.kecamatan,
          inWonosobo: m.inWonosobo,
          count: 0,
          kritis: 0,
          sumN: 0,
          sumP: 0,
          sumK: 0,
          sumPh: 0,
          sumMoist: 0,
          crops: new Map<string, number>(),
        };
        prev.count += 1;
        if (res.status === 'kritis') prev.kritis += 1;
        prev.sumN += m.n;
        prev.sumP += m.p;
        prev.sumK += m.k;
        prev.sumPh += m.ph;
        prev.sumMoist += m.moist;
        prev.crops.set(m.tanaman, (prev.crops.get(m.tanaman) ?? 0) + 1);
        villageMap.set(key, prev);
      }
    }

    const villages = Array.from(villageMap.values())
      .map((v) => {
        let topCrop = '-';
        let topCropCount = -1;
        v.crops.forEach((cnt, name) => {
          if (cnt > topCropCount) {
            topCrop = name;
            topCropCount = cnt;
          }
        });
        return {
          desa: v.desa,
          kecamatan: v.kecamatan,
          inWonosobo: v.inWonosobo,
          count: v.count,
          kritis: v.kritis,
          avgN: v.sumN / v.count,
          avgP: v.sumP / v.count,
          avgK: v.sumK / v.count,
          avgPh: v.sumPh / v.count,
          avgMoist: v.sumMoist / v.count,
          topCrop,
        };
      })
      .sort((a, b) => b.count - a.count);

    const wonosoboVillagesCovered = villages.filter((v) => v.inWonosobo).length;

    const crops = Array.from(cropMap.entries())
      .map(([nama, count]) => ({nama, count}))
      .sort((a, b) => b.count - a.count);

    return {
      total: measurements.length,
      mappedCount,
      wonosoboCount,
      kritisCount,
      perhatianCount,
      optimalCount,
      nLowCount,
      pLowCount,
      kLowCount,
      phAcidCount,
      phAlkalineCount,
      villages,
      wonosoboVillagesCovered,
      crops,
    };
  }, [measurements, kamusList]);

  const pct = (part: number, whole: number) =>
    whole > 0 ? Math.round((part / whole) * 100) : 0;

  return (
    <div className="space-y-6">
      {/* 4-column KPI strip */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Total Sampel Sensor</p>
          <p className="mt-1.5 font-mono-data text-2xl font-bold text-slate-900">
            {analytics.total}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {analytics.mappedCount} berkoordinat GPS ·{' '}
            {analytics.total - analytics.mappedCount} tanpa GPS
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">
            Cakupan Desa Wonosobo
          </p>
          <p className="mt-1.5 font-mono-data text-2xl font-bold text-slate-900">
            {analytics.wonosoboVillagesCovered}
            <span className="text-sm font-normal text-slate-500">
              {' '}
              / {totalVillagesInGeoJson || 265} desa
            </span>
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {analytics.wonosoboCount} titik berada di dalam poligon Wonosobo
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Lahan Status Kritis</p>
          <p className="mt-1.5 font-mono-data text-2xl font-bold text-red-700">
            {analytics.kritisCount}
            <span className="ml-1.5 text-sm font-medium text-slate-500">
              ({pct(analytics.kritisCount, analytics.total)}%)
            </span>
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {analytics.perhatianCount} perlu perhatian · {analytics.optimalCount}{' '}
            optimal
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">
            Defisiensi Dominan
          </p>
          <p className="mt-1.5 font-mono-data text-2xl font-bold text-amber-700">
            {pct(analytics.nLowCount, analytics.total)}%{' '}
            <span className="text-sm font-medium text-slate-600">Kurang N</span>
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {analytics.phAcidCount} titik tanah asam · {analytics.phAlkalineCount}{' '}
            tanah basa
          </p>
        </div>
      </div>

      {/* Defisiensi & Distribusi Komoditas */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="text-base font-bold text-slate-900">
            Profil Defisiensi Hara & Kondisi pH
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Proporsi sampel tanah yang berada di bawah target Kamus NPK per
            komoditas.
          </p>

          <div className="mt-4 space-y-3.5">
            {[
              {
                label: 'Kekurangan Nitrogen (Butuh Urea)',
                count: analytics.nLowCount,
                color: 'bg-red-600',
              },
              {
                label: 'Kekurangan Fosfor (Butuh SP-36)',
                count: analytics.pLowCount,
                color: 'bg-amber-500',
              },
              {
                label: 'Kekurangan Kalium (Butuh KCl)',
                count: analytics.kLowCount,
                color: 'bg-amber-600',
              },
              {
                label: 'Tanah Asam (Butuh Kapur Dolomit)',
                count: analytics.phAcidCount,
                color: 'bg-orange-600',
              },
              {
                label: 'Tanah Basa (Butuh Belerang)',
                count: analytics.phAlkalineCount,
                color: 'bg-sky-600',
              },
            ].map((row) => {
              const percent = pct(row.count, analytics.total);
              return (
                <div key={row.label} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-700">
                      {row.label}
                    </span>
                    <span className="font-mono-data font-semibold text-slate-900">
                      {row.count} sampel ({percent}%)
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      className={`h-full rounded-full ${row.color}`}
                      style={{width: `${Math.max(2, percent)}%`}}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Sebaran Komoditas Terukur
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Nama tanaman telah dinormalisasi otomatis dari catatan perangkat
                ESP32.
              </p>
            </div>
            <Sprout className="h-4 w-4 text-emerald-700" />
          </div>

          <div className="mt-4 divide-y divide-slate-100">
            {analytics.crops.map((crop) => {
              const percent = pct(crop.count, analytics.total);
              return (
                <div
                  key={crop.nama}
                  className="flex items-center justify-between py-2.5 text-xs"
                >
                  <span className="font-medium text-slate-800">{crop.nama}</span>
                  <div className="flex items-center gap-3">
                    <div className="hidden h-1.5 w-28 overflow-hidden rounded-full bg-slate-100 sm:block">
                      <div
                        className="h-full rounded-full bg-emerald-700"
                        style={{width: `${Math.max(4, percent)}%`}}
                      />
                    </div>
                    <span className="font-mono-data w-20 text-right font-semibold text-slate-900">
                      {crop.count} ({percent}%)
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Tabel Rekapitulasi per Desa / Wilayah */}
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 className="text-base font-bold text-slate-900">
            Rekapitulasi Kesuburan Tanah per Wilayah / Desa
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Klik baris desa untuk langsung memfokuskan titik pengukurannya pada
            peta SIG.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <th className="px-4 py-3 font-semibold">Desa / Lokasi</th>
                <th className="px-4 py-3 font-semibold">Kecamatan</th>
                <th className="px-4 py-3 font-semibold">Komoditas Utama</th>
                <th className="px-4 py-3 text-right font-semibold">Titik</th>
                <th className="px-4 py-3 text-right font-semibold">Rata N</th>
                <th className="px-4 py-3 text-right font-semibold">Rata P</th>
                <th className="px-4 py-3 text-right font-semibold">Rata K</th>
                <th className="px-4 py-3 text-right font-semibold">Rata pH</th>
                <th className="px-4 py-3 text-right font-semibold">Kritis</th>
                <th className="px-4 py-3 text-right font-semibold">Peta</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {analytics.villages.length === 0 ? (
                <tr>
                  <td
                    colSpan={10}
                    className="px-4 py-8 text-center text-slate-500"
                  >
                    Belum ada titik pengukuran dengan koordinat GPS yang valid.
                  </td>
                </tr>
              ) : (
                analytics.villages.map((v) => (
                  <tr
                    key={`${v.desa}-${v.kecamatan}`}
                    onClick={() => onFocusVillage(v.desa, v.kecamatan)}
                    className="cursor-pointer transition-colors hover:bg-emerald-50/50"
                  >
                    <td className="px-4 py-3 font-semibold text-slate-900">
                      <span className="inline-flex items-center gap-1.5">
                        <MapPin className="h-3.5 w-3.5 text-emerald-700 shrink-0" />
                        {v.desa}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-600">{v.kecamatan}</td>
                    <td className="px-4 py-3 text-slate-700">{v.topCrop}</td>
                    <td className="px-4 py-3 text-right font-mono-data font-semibold text-slate-900">
                      {v.count}
                    </td>
                    <td className="px-4 py-3 text-right font-mono-data text-slate-700">
                      {v.avgN.toFixed(0)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono-data text-slate-700">
                      {v.avgP.toFixed(0)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono-data text-slate-700">
                      {v.avgK.toFixed(0)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono-data text-slate-700">
                      {v.avgPh.toFixed(1)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono-data">
                      <span
                        className={
                          v.kritis > 0
                            ? 'font-semibold text-red-700'
                            : 'text-emerald-700'
                        }
                      >
                        {v.kritis}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <span className="inline-flex items-center gap-1 font-medium text-emerald-800">
                        Lihat <ArrowUpRight className="h-3.5 w-3.5" />
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
