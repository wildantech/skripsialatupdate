import {Download, MapPin, Printer, Search} from 'lucide-react';
import React, {useMemo, useState} from 'react';
import {
  analyzeSoilMeasurement,
  type KamusTanaman,
  type SoilMeasurement,
} from '../lib/agronomy';
import {MeasurementDetailPanel} from './MeasurementDetailPanel';

interface DataTableViewProps {
  measurements: SoilMeasurement[];
  kamusList: KamusTanaman[];
  onInspectOnMap: (m: SoilMeasurement) => void;
}

type ScopeFilter = 'all' | 'wonosobo' | 'outside' | 'no_gps' | 'kritis';

export const DataTableView: React.FC<DataTableViewProps> = ({
  measurements,
  kamusList,
  onInspectOnMap,
}) => {
  const [scope, setScope] = useState<ScopeFilter>('all');
  const [search, setSearch] = useState('');
  const [modalMeasurement, setModalMeasurement] =
    useState<SoilMeasurement | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return measurements
      .filter((m) => {
        if (scope === 'wonosobo' && !m.inWonosobo) return false;
        if (scope === 'outside' && (m.inWonosobo || !m.hasGps)) return false;
        if (scope === 'no_gps' && m.hasGps) return false;
        if (scope === 'kritis') {
          if (analyzeSoilMeasurement(m, kamusList).status !== 'kritis')
            return false;
        }
        if (q) {
          const text =
            `${m.idGrup} ${m.desa} ${m.kecamatan} ${m.tanaman} ${m.waktuUkur}`.toLowerCase();
          if (!text.includes(q)) return false;
        }
        return true;
      })
      .slice()
      .reverse();
  }, [measurements, scope, search, kamusList]);

  const handleDownloadCsv = () => {
    const headers = [
      'baris',
      'id_grup',
      'waktu_ukur',
      'desa',
      'kecamatan',
      'kabupaten',
      'lat',
      'lon',
      'tanaman',
      'n_mg_kg',
      'p_mg_kg',
      'k_mg_kg',
      'ph',
      'ec_us_cm',
      'suhu_c',
      'kelembapan_persen',
      'status_lahan',
      'rek_urea_g',
      'rek_sp36_g',
      'rek_kcl_g',
    ];

    const lines = filtered.map((m) => {
      const a = analyzeSoilMeasurement(m, kamusList);
      return [
        m.rowIndex,
        m.idGrup,
        `"${m.waktuUkur.replace(/"/g, '""')}"`,
        `"${m.desa.replace(/"/g, '""')}"`,
        `"${m.kecamatan.replace(/"/g, '""')}"`,
        `"${m.kabupaten.replace(/"/g, '""')}"`,
        m.lat ?? '',
        m.lon ?? '',
        `"${m.tanaman.replace(/"/g, '""')}"`,
        m.n,
        m.p,
        m.k,
        m.ph,
        m.ec,
        m.temp,
        m.moist,
        `"${a.statusLabel}"`,
        a.ureaGram,
        a.sp36Gram,
        a.kclGram,
      ].join(',');
    });

    const csv = [headers.join(','), ...lines].join('\n');
    const blob = new Blob([csv], {type: 'text/csv;charset=utf-8;'});
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `wildtech-sig-tanah-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 no-print">
        <div className="flex flex-1 flex-wrap items-center gap-2.5">
          <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari ID grup, desa, tanaman..."
              className="h-10 w-full rounded-lg border border-slate-200 bg-slate-50 pr-3 pl-9 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-700 focus:bg-white focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 p-0.5">
            {(
              [
                ['all', 'Semua'],
                ['wonosobo', 'Wonosobo'],
                ['outside', 'Luar Wonosobo'],
                ['no_gps', 'Tanpa GPS'],
                ['kritis', 'Kritis'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setScope(key)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  scope === key
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Printer className="h-3.5 w-3.5" />
            Cetak
          </button>
          <button
            type="button"
            onClick={handleDownloadCsv}
            className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-emerald-900 px-3.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-800 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            Unduh CSV ({filtered.length})
          </button>
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <th className="px-3.5 py-3 font-semibold">ID</th>
                <th className="px-3.5 py-3 font-semibold">Waktu Ukur</th>
                <th className="px-3.5 py-3 font-semibold">Wilayah / Desa</th>
                <th className="px-3.5 py-3 font-semibold">Komoditas</th>
                <th className="px-3.5 py-3 text-right font-semibold">N</th>
                <th className="px-3.5 py-3 text-right font-semibold">P</th>
                <th className="px-3.5 py-3 text-right font-semibold">K</th>
                <th className="px-3.5 py-3 text-right font-semibold">pH</th>
                <th className="px-3.5 py-3 text-right font-semibold">Moist</th>
                <th className="px-3.5 py-3 text-right font-semibold">Suhu</th>
                <th className="px-3.5 py-3 font-semibold">Status</th>
                <th className="px-3.5 py-3 text-right font-semibold no-print">
                  Aksi
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td
                    colSpan={12}
                    className="px-4 py-10 text-center text-slate-500"
                  >
                    Tidak ada catatan pengukuran yang cocok dengan filter saat
                    ini.
                  </td>
                </tr>
              ) : (
                filtered.map((m) => {
                  const analysis = analyzeSoilMeasurement(m, kamusList);
                  const statusColor =
                    analysis.status === 'kritis'
                      ? 'text-red-700'
                      : analysis.status === 'perhatian'
                        ? 'text-amber-700'
                        : 'text-emerald-700';

                  return (
                    <tr
                      key={m.rowIndex}
                      onClick={() => setModalMeasurement(m)}
                      className="cursor-pointer transition-colors hover:bg-slate-50"
                    >
                      <td className="px-3.5 py-3 font-mono-data font-semibold text-slate-900">
                        {m.idGrup}
                      </td>
                      <td className="px-3.5 py-3 font-mono-data text-slate-600 whitespace-nowrap">
                        {m.waktuUkur}
                      </td>
                      <td className="px-3.5 py-3">
                        <span className="font-medium text-slate-900">
                          {m.desa}
                        </span>
                        <span className="block text-[11px] text-slate-500">
                          {m.kecamatan}
                        </span>
                      </td>
                      <td className="px-3.5 py-3 font-medium text-slate-800">
                        {m.tanaman}
                      </td>
                      <td className="px-3.5 py-3 text-right font-mono-data text-slate-800">
                        {m.n.toFixed(0)}
                      </td>
                      <td className="px-3.5 py-3 text-right font-mono-data text-slate-800">
                        {m.p.toFixed(0)}
                      </td>
                      <td className="px-3.5 py-3 text-right font-mono-data text-slate-800">
                        {m.k.toFixed(0)}
                      </td>
                      <td className="px-3.5 py-3 text-right font-mono-data text-slate-800">
                        {m.ph.toFixed(1)}
                      </td>
                      <td className="px-3.5 py-3 text-right font-mono-data text-slate-700">
                        {m.moist.toFixed(1)}%
                      </td>
                      <td className="px-3.5 py-3 text-right font-mono-data text-slate-700">
                        {m.temp.toFixed(1)}°C
                      </td>
                      <td className={`px-3.5 py-3 font-semibold ${statusColor}`}>
                        {analysis.status === 'kritis'
                          ? 'Kritis'
                          : analysis.status === 'perhatian'
                            ? 'Perhatian'
                            : 'Optimal'}
                      </td>
                      <td
                        className="px-3.5 py-3 text-right no-print"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {m.hasGps ? (
                          <button
                            type="button"
                            onClick={() => onInspectOnMap(m)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-50 cursor-pointer"
                          >
                            <MapPin className="h-3 w-3" />
                            Peta
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setModalMeasurement(m)}
                            className="inline-flex items-center rounded-md border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100 cursor-pointer"
                          >
                            Detail
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {modalMeasurement && (
        <MeasurementDetailPanel
          measurement={modalMeasurement}
          allMeasurements={measurements}
          kamusList={kamusList}
          onClose={() => setModalMeasurement(null)}
          onSelectMeasurement={(m) => setModalMeasurement(m)}
          mode="modal"
        />
      )}
    </div>
  );
};
