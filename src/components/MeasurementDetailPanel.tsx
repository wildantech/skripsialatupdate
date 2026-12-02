import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Compass,
  Droplets,
  ExternalLink,
  Layers,
  MapPin,
  Mountain,
  Sprout,
  Thermometer,
  X,
  Zap,
} from 'lucide-react';
import React, {useEffect, useMemo, useState} from 'react';
import {
  analyzeSoilMeasurement,
  type KamusTanaman,
  type SoilMeasurement,
} from '../lib/agronomy';
import {
  type AreaUnit,
  computeParcelAreaM2,
  formatParcelArea,
  type LandParcel,
  pointInLatLngPolygon,
} from '../lib/parcels';

interface MeasurementDetailPanelProps {
  measurement: SoilMeasurement;
  allMeasurements: SoilMeasurement[];
  kamusList: KamusTanaman[];
  parcels?: LandParcel[];
  areaUnit?: AreaUnit;
  onClose: () => void;
  onSelectMeasurement?: (m: SoilMeasurement) => void;
  onAnalyzeParcel?: (parcel: LandParcel) => void;
  onAnalyzeMeasurement?: (m: SoilMeasurement) => void;
  mode?: 'drawer' | 'modal';
}

export const MeasurementDetailPanel: React.FC<MeasurementDetailPanelProps> = ({
  measurement,
  allMeasurements,
  kamusList,
  parcels = [],
  areaUnit = 'm2',
  onClose,
  onSelectMeasurement,
  onAnalyzeParcel,
  onAnalyzeMeasurement,
  mode = 'drawer',
}) => {
  const [elevationLabel, setElevationLabel] = useState<string>('Memuat MDPL...');
  const [mobileExpanded, setMobileExpanded] = useState(false);

  useEffect(() => {
    setMobileExpanded(false);
  }, [measurement.rowIndex]);

  useEffect(() => {
    let active = true;
    if (!measurement.hasGps || measurement.lat === null || measurement.lon === null) {
      setElevationLabel('Memerlukan koordinat GPS');
      return;
    }
    setElevationLabel('Memuat MDPL...');
    fetch(
      `/api/elevation?lat=${encodeURIComponent(measurement.lat)}&lon=${encodeURIComponent(measurement.lon)}`
    )
      .then((res) => res.json())
      .then((data: {label?: string}) => {
        if (active) {
          setElevationLabel(data.label || 'Data MDPL tidak tersedia');
        }
      })
      .catch(() => {
        if (active) {
          setElevationLabel('Data MDPL tidak tersedia');
        }
      });

    return () => {
      active = false;
    };
  }, [measurement.hasGps, measurement.lat, measurement.lon]);

  const analysis = useMemo(
    () => analyzeSoilMeasurement(measurement, kamusList),
    [measurement, kamusList]
  );

  const matchedParcel = useMemo(() => {
    if (!measurement.hasGps || measurement.lat === null || measurement.lon === null) {
      return null;
    }
    return (
      parcels.find((p) =>
        pointInLatLngPolygon(measurement.lat!, measurement.lon!, p.coordinates)
      ) ?? null
    );
  }, [measurement, parcels]);

  const sameGroupReadings = useMemo(
    () =>
      allMeasurements.filter(
        (item) =>
          item.idGrup === measurement.idGrup &&
          item.rowIndex !== measurement.rowIndex
      ),
    [allMeasurements, measurement.idGrup, measurement.rowIndex]
  );

  const statusStyles = {
    optimal: {
      container: 'bg-emerald-50 border-emerald-200 text-emerald-900',
      icon: <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0" />,
      text: 'text-emerald-800',
      shortText: 'Optimal',
    },
    perhatian: {
      container: 'bg-amber-50 border-amber-200 text-amber-900',
      icon: <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0" />,
      text: 'text-amber-800',
      shortText: 'Perlu Perhatian',
    },
    kritis: {
      container: 'bg-red-50 border-red-200 text-red-900',
      icon: <AlertTriangle className="h-4 w-4 text-red-700 shrink-0" />,
      text: 'text-red-800',
      shortText: 'Kritis',
    },
  }[analysis.status];

  const renderProgressBar = (
    label: string,
    actual: number,
    target: number,
    unit: string
  ) => {
    const ratio =
      target > 0 ? Math.min(100, Math.round((actual / target) * 100)) : 100;
    const isLow = actual < target;
    return (
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-xs">
          <span className="font-medium text-slate-700">{label}</span>
          <span className="font-mono-data font-semibold text-slate-900">
            {actual.toFixed(0)} / {target} {unit}
          </span>
        </div>
        <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
          <div
            className={`h-full rounded-full transition-all duration-300 ${
              ratio < 40
                ? 'bg-red-600'
                : isLow
                  ? 'bg-amber-500'
                  : 'bg-emerald-600'
            }`}
            style={{width: `${Math.max(4, ratio)}%`}}
          />
        </div>
      </div>
    );
  };

  const fullBody = (
    <div className="space-y-4 overflow-y-auto px-5 py-4">
      {/* Status Kesuburan */}
      <div
        className={`flex items-start gap-3 rounded-xl border p-3.5 ${statusStyles.container}`}
      >
        {statusStyles.icon}
        <div className="min-w-0">
          <p className={`text-sm font-semibold ${statusStyles.text}`}>
            Status Lahan: {analysis.statusLabel}
          </p>
          <p className="mt-0.5 text-xs leading-relaxed opacity-90">
            Acuan Kamus NPK: {analysis.target.nama} (N {analysis.target.n} · P{' '}
            {analysis.target.p} · K {analysis.target.k} mg/kg · pH{' '}
            {analysis.target.phMin.toFixed(1)}–{analysis.target.phMax.toFixed(1)})
            {!analysis.matchedCropExact &&
              ' — memakai acuan default karena komoditas belum terdaftar di kamus.'}
          </p>
        </div>
      </div>

      {/* Bidang Tanah Kepemilikan jika cocok */}
      {matchedParcel && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3 text-xs">
          <p className="font-semibold text-emerald-950">
            Bidang Tanah: {matchedParcel.name}
          </p>
          <p className="mt-0.5 text-emerald-800">
            {matchedParcel.owner ? `Pemilik: ${matchedParcel.owner} · ` : ''}
            Luas: {formatParcelArea(computeParcelAreaM2(matchedParcel.coordinates), areaUnit)}
          </p>
        </div>
      )}

      {(onAnalyzeParcel || onAnalyzeMeasurement) && (
        <button
          type="button"
          onClick={() => {
            if (matchedParcel && onAnalyzeParcel) {
              onAnalyzeParcel(matchedParcel);
            } else if (onAnalyzeMeasurement) {
              onAnalyzeMeasurement(measurement);
            }
          }}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-900 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-emerald-800 cursor-pointer"
        >
          <Sprout className="h-4 w-4" />
          {matchedParcel
            ? `Analisis & Racik Pupuk (${matchedParcel.name})`
            : 'Rekomendasi Tanaman & Racikan Pupuk'}
        </button>
      )}

      {/* Informasi Spasial & Waktu */}
      <div className="grid grid-cols-2 gap-3 text-xs">
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
          <div className="flex items-center gap-1.5 text-slate-500">
            <Mountain className="h-3.5 w-3.5" />
            <span>Elevasi (SRTM 30m)</span>
          </div>
          <p className="mt-1 font-mono-data text-sm font-semibold text-slate-900">
            {elevationLabel}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
          <div className="flex items-center gap-1.5 text-slate-500">
            <Compass className="h-3.5 w-3.5" />
            <span>Koordinat GPS</span>
          </div>
          <p className="mt-1 font-mono-data text-xs font-semibold text-slate-900">
            {measurement.hasGps &&
            measurement.lat !== null &&
            measurement.lon !== null
              ? `${measurement.lat.toFixed(5)}, ${measurement.lon.toFixed(5)}`
              : 'Tidak terkunci GPS'}
          </p>
        </div>
        <div className="col-span-2 flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2.5">
          <span className="text-slate-500">Waktu Ukur Perangkat</span>
          <span className="font-mono-data font-medium text-slate-900">
            {measurement.waktuUkur}
          </span>
        </div>
      </div>

      {/* Tautan Cepat Cek Persil BHUMI & Navigasi */}
      {measurement.hasGps &&
        measurement.lat !== null &&
        measurement.lon !== null && (
          <div className="grid grid-cols-2 gap-2">
            <a
              href="https://bhumi.atrbpn.go.id/peta"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50"
            >
              Cek BHUMI ATR/BPN
              <ExternalLink className="h-3 w-3 text-slate-500" />
            </a>
            <a
              href={`https://www.google.com/maps/search/?api=1&query=${measurement.lat},${measurement.lon}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50"
            >
              Buka Google Maps
              <ExternalLink className="h-3 w-3 text-slate-500" />
            </a>
          </div>
        )}

      {/* Perbandingan Target NPK */}
      <div className="space-y-3 rounded-xl border border-slate-200 p-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900">
            Perbandingan Hara Terhadap Target
          </h3>
          <Sprout className="h-4 w-4 text-emerald-700" />
        </div>
        {renderProgressBar(
          'Nitrogen (N)',
          measurement.n,
          analysis.target.n,
          'mg/kg'
        )}
        {renderProgressBar(
          'Fosfor (P)',
          measurement.p,
          analysis.target.p,
          'mg/kg'
        )}
        {renderProgressBar(
          'Kalium (K)',
          measurement.k,
          analysis.target.k,
          'mg/kg'
        )}
      </div>

      {/* 7 Parameter Sensor Lengkap */}
      <div>
        <h3 className="mb-2.5 text-sm font-bold text-slate-900">
          Pembacaan 7 Parameter Sensor Tanah
        </h3>
        <div className="grid grid-cols-2 gap-2.5">
          <div className="rounded-xl border border-slate-200 p-3">
            <span className="text-xs text-slate-500">Tingkat pH</span>
            <p className="mt-1 font-mono-data text-base font-bold text-slate-900">
              {measurement.ph.toFixed(1)}
            </p>
            <span className="text-[11px] text-slate-500">
              Kondisi: {analysis.phCondition}
            </span>
          </div>
          <div className="rounded-xl border border-slate-200 p-3">
            <div className="flex items-center gap-1 text-xs text-slate-500">
              <Droplets className="h-3.5 w-3.5 text-sky-600" />
              <span>Kelembapan</span>
            </div>
            <p className="mt-1 font-mono-data text-base font-bold text-slate-900">
              {measurement.moist.toFixed(1)}%
            </p>
            <span className="text-[11px] text-slate-500">Kadar air tanah</span>
          </div>
          <div className="rounded-xl border border-slate-200 p-3">
            <div className="flex items-center gap-1 text-xs text-slate-500">
              <Thermometer className="h-3.5 w-3.5 text-amber-600" />
              <span>Suhu Tanah</span>
            </div>
            <p className="mt-1 font-mono-data text-base font-bold text-slate-900">
              {measurement.temp.toFixed(1)}°C
            </p>
            <span className="text-[11px] text-slate-500">Suhu zona akar</span>
          </div>
          <div className="rounded-xl border border-slate-200 p-3">
            <div className="flex items-center gap-1 text-xs text-slate-500">
              <Zap className="h-3.5 w-3.5 text-emerald-700" />
              <span>Konduktivitas (EC)</span>
            </div>
            <p className="mt-1 font-mono-data text-base font-bold text-slate-900">
              {measurement.ec.toFixed(0)}{' '}
              <span className="text-xs font-normal">µS/cm</span>
            </p>
            <span className="text-[11px] text-slate-500">
              Salinitas / ion terlarut
            </span>
          </div>
        </div>
      </div>

      {/* Rekomendasi Dosis Pupuk (Rumus ESP32 Wildantech) */}
      <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900">
            Rekomendasi Pemupukan &amp; Remediasi
          </h3>
          <Layers className="h-4 w-4 text-slate-500" />
        </div>
        <div className="mt-3 grid grid-cols-3 gap-2">
          <div className="rounded-lg border border-slate-200 bg-white p-2.5 text-center">
            <span className="block text-[11px] text-slate-500">Urea (N)</span>
            <span className="mt-0.5 block font-mono-data text-sm font-bold text-slate-900">
              {analysis.ureaGram > 0 ? `+${analysis.ureaGram} g` : 'Ideal'}
            </span>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white p-2.5 text-center">
            <span className="block text-[11px] text-slate-500">SP-36 (P)</span>
            <span className="mt-0.5 block font-mono-data text-sm font-bold text-slate-900">
              {analysis.sp36Gram > 0 ? `+${analysis.sp36Gram} g` : 'Ideal'}
            </span>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white p-2.5 text-center">
            <span className="block text-[11px] text-slate-500">KCl (K)</span>
            <span className="mt-0.5 block font-mono-data text-sm font-bold text-slate-900">
              {analysis.kclGram > 0 ? `+${analysis.kclGram} g` : 'Ideal'}
            </span>
          </div>
        </div>
        <ul className="mt-3 space-y-1.5 text-xs leading-relaxed text-slate-700">
          {analysis.summaryNotes.map((note, idx) => (
            <li key={idx} className="flex gap-2">
              <span className="text-slate-400">•</span>
              <span>{note}</span>
            </li>
          ))}
        </ul>
      </div>

      {/* Pengukuran Lain dalam ID Grup yang Sama */}
      {sameGroupReadings.length > 0 && (
        <div>
          <h3 className="mb-2 text-xs font-semibold text-slate-500">
            Titik Lain pada ID Grup {measurement.idGrup} ({sameGroupReadings.length})
          </h3>
          <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
            {sameGroupReadings.slice(0, 5).map((item) => (
              <button
                key={item.rowIndex}
                type="button"
                onClick={() => onSelectMeasurement?.(item)}
                className="flex w-full items-center justify-between px-3 py-2.5 text-left text-xs transition-colors hover:bg-slate-50 cursor-pointer"
              >
                <div>
                  <span className="font-semibold text-slate-900">
                    Baris #{item.rowIndex} · {item.tanaman}
                  </span>
                  <span className="block text-[11px] text-slate-500">
                    {item.waktuUkur}
                  </span>
                </div>
                <span className="font-mono-data text-slate-700">
                  N {item.n} / P {item.p} / K {item.k}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );

  const headerBlock = (
    <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
          <span>ID Grup {measurement.idGrup}</span>
          <span aria-hidden="true">·</span>
          <span>{measurement.tanaman}</span>
          {matchedParcel && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-medium text-emerald-800">
                {matchedParcel.name}
              </span>
            </>
          )}
        </div>
        <h2 className="mt-0.5 truncate text-base font-bold text-slate-900">
          {measurement.inWonosobo
            ? `Desa ${measurement.desa}`
            : measurement.desa}
        </h2>
        <div className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-600">
          <MapPin className="h-3.5 w-3.5 text-slate-400 shrink-0" />
          <span className="truncate">
            {measurement.kecamatan}, {measurement.kabupaten}
          </span>
        </div>
      </div>
      <button
        type="button"
        onClick={onClose}
        aria-label="Tutup panel detail"
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );

  if (mode === 'modal') {
    return (
      <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-xs sm:items-center sm:p-4">
        <div className="flex max-h-[90vh] w-full flex-col overflow-hidden rounded-t-2xl border border-slate-200 bg-white shadow-2xl sm:max-w-lg sm:rounded-2xl">
          {headerBlock}
          {fullBody}
        </div>
      </div>
    );
  }

  return (
    <>
      {/* Desktop right side panel */}
      <aside className="hidden h-full w-[380px] shrink-0 flex-col overflow-hidden border-l border-slate-200 bg-white lg:flex">
        {headerBlock}
        {fullBody}
      </aside>

      {/* Mobile Floating Card (compact by default so map stays large & visible!) */}
      <div className="fixed inset-x-3 bottom-[76px] z-30 flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white/95 shadow-2xl backdrop-blur-md lg:hidden">
        {!mobileExpanded ? (
          <div className="p-3.5">
            <div className="flex items-start justify-between gap-2.5">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                  <span>ID {measurement.idGrup}</span>
                  <span aria-hidden="true">·</span>
                  <span>{measurement.tanaman}</span>
                  <span aria-hidden="true">·</span>
                  <span className={`font-semibold ${statusStyles.text}`}>
                    {statusStyles.shortText}
                  </span>
                </div>
                <h2 className="mt-0.5 truncate text-sm font-bold text-slate-900">
                  {measurement.inWonosobo
                    ? `Desa ${measurement.desa}`
                    : measurement.desa}
                  <span className="ml-1 font-normal text-slate-500">
                    ({measurement.kecamatan})
                  </span>
                </h2>
              </div>

              <button
                type="button"
                onClick={onClose}
                aria-label="Tutup kartu"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Compact 5-metric telemetry strip */}
            <div className="mt-2.5 grid grid-cols-5 gap-1.5 text-center">
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-1.5 py-1.5">
                <span className="block text-[10px] text-slate-500">N</span>
                <span className="font-mono-data text-xs font-bold text-slate-900">
                  {measurement.n.toFixed(0)}
                </span>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-1.5 py-1.5">
                <span className="block text-[10px] text-slate-500">P</span>
                <span className="font-mono-data text-xs font-bold text-slate-900">
                  {measurement.p.toFixed(0)}
                </span>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-1.5 py-1.5">
                <span className="block text-[10px] text-slate-500">K</span>
                <span className="font-mono-data text-xs font-bold text-slate-900">
                  {measurement.k.toFixed(0)}
                </span>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-1.5 py-1.5">
                <span className="block text-[10px] text-slate-500">pH</span>
                <span className="font-mono-data text-xs font-bold text-slate-900">
                  {measurement.ph.toFixed(1)}
                </span>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-1.5 py-1.5">
                <span className="block text-[10px] text-slate-500">Moist</span>
                <span className="font-mono-data text-xs font-bold text-slate-900">
                  {measurement.moist.toFixed(0)}%
                </span>
              </div>
            </div>

            {/* Quick fertilizer dose + Expand action */}
            <div className="mt-2.5 flex items-center justify-between gap-2">
              <p className="truncate text-[11px] font-medium text-slate-700">
                Urea {analysis.ureaGram > 0 ? `+${analysis.ureaGram}g` : 'OK'} ·
                SP36 {analysis.sp36Gram > 0 ? `+${analysis.sp36Gram}g` : 'OK'} ·
                KCl {analysis.kclGram > 0 ? `+${analysis.kclGram}g` : 'OK'} ·{' '}
                {elevationLabel}
              </p>
              <div className="flex shrink-0 items-center gap-1.5">
                {(onAnalyzeParcel || onAnalyzeMeasurement) && (
                  <button
                    type="button"
                    onClick={() => {
                      if (matchedParcel && onAnalyzeParcel) {
                        onAnalyzeParcel(matchedParcel);
                      } else if (onAnalyzeMeasurement) {
                        onAnalyzeMeasurement(measurement);
                      }
                    }}
                    className="inline-flex h-9 shrink-0 items-center gap-1 rounded-lg border border-emerald-700 bg-emerald-50 px-2.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-100 cursor-pointer"
                  >
                    Pupuk
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setMobileExpanded(true)}
                  className="inline-flex h-9 shrink-0 items-center gap-1 rounded-lg bg-emerald-900 px-3 text-xs font-semibold text-white hover:bg-emerald-800 cursor-pointer"
                >
                  Detail
                  <ChevronUp className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex max-h-[72dvh] flex-col">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2.5">
              <button
                type="button"
                onClick={() => setMobileExpanded(false)}
                className="inline-flex h-9 items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <ChevronDown className="h-3.5 w-3.5" />
                Perkecil Kartu
              </button>
              <button
                type="button"
                onClick={onClose}
                aria-label="Tutup kartu"
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="border-b border-slate-100 px-5 pt-3 pb-2">
              <div className="text-xs text-slate-500">
                ID Grup {measurement.idGrup} · {measurement.tanaman}
              </div>
              <h2 className="text-base font-bold text-slate-900">
                {measurement.inWonosobo
                  ? `Desa ${measurement.desa}`
                  : measurement.desa}{' '}
                <span className="text-xs font-normal text-slate-500">
                  ({measurement.kecamatan})
                </span>
              </h2>
            </div>
            {fullBody}
          </div>
        )}
      </div>
    </>
  );
};
