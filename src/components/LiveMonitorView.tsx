import {
  ArrowLeft,
  BatteryCharging,
  BluetoothOff,
  CheckCircle2,
  Compass,
  Droplets,
  Gauge,
  Plus,
  Radio,
  RefreshCw,
  Thermometer,
  TrendingDown,
  TrendingUp,
  Volume2,
  Zap,
} from 'lucide-react';
import React, {useMemo, useState} from 'react';
import {
  analyzeSoilMeasurement,
  type KamusTanaman,
  recommendSuitableCrops,
} from '../lib/agronomy';
import {type BleSensorPacket} from '../lib/ble';
import {type LandParcel} from '../lib/parcels';

export interface TelemetryHistoryPoint {
  ts: number;
  n: number;
  p: number;
  k: number;
  ph: number;
  moist: number;
  temp: number;
  ec: number;
}

interface LiveMonitorViewProps {
  bleStatus: 'disconnected' | 'connecting' | 'connected';
  bleDeviceName: string;
  lastBlePacket: BleSensorPacket | null;
  packetCount: number;
  history: TelemetryHistoryPoint[];
  n: number;
  p: number;
  k: number;
  ph: number;
  moist: number;
  temp: number;
  ec: number;
  evalCropName: string;
  onChangeEvalCrop: (name: string) => void;
  kamusList: KamusTanaman[];
  parcels: LandParcel[];
  selectedParcelId: string;
  onSelectParcelId: (id: string) => void;
  resolvedCoordLabel: string;
  resolvedLat: number;
  resolvedLon: number;
  onRecordPoint: () => void;
  onSendCommand: (cmd: string) => void;
  onDisconnect: () => void;
  onCloseMonitor: () => void;
}

export const LiveMonitorView: React.FC<LiveMonitorViewProps> = ({
  bleStatus,
  bleDeviceName,
  lastBlePacket,
  packetCount,
  history,
  n,
  p,
  k,
  ph,
  moist,
  temp,
  ec,
  evalCropName,
  onChangeEvalCrop,
  kamusList,
  parcels,
  selectedParcelId,
  onSelectParcelId,
  resolvedCoordLabel,
  resolvedLat,
  resolvedLon,
  onRecordPoint,
  onSendCommand,
  onDisconnect,
  onCloseMonitor,
}) => {
  const [justRecordedCount, setJustRecordedCount] = useState<number | null>(
    null
  );

  const analysis = useMemo(
    () =>
      analyzeSoilMeasurement(
        {n, p, k, ph, tanaman: evalCropName},
        kamusList
      ),
    [n, p, k, ph, evalCropName, kamusList]
  );

  const bestCrop = useMemo(
    () =>
      recommendSuitableCrops(
        {n, p, k, ph, temp, moist, mdpl: null},
        kamusList
      )[0] ?? null,
    [n, p, k, ph, temp, moist, kamusList]
  );

  const fertilityScore = useMemo(() => {
    const tN = Math.max(1, analysis.target.n);
    const tP = Math.max(1, analysis.target.p);
    const tK = Math.max(1, analysis.target.k);
    const sN = Math.min(1, n / tN);
    const sP = Math.min(1, p / tP);
    const sK = Math.min(1, k / tK);
    let sPh = 1;
    if (ph < analysis.target.phMin) {
      sPh = Math.max(0, 1 - (analysis.target.phMin - ph) * 0.55);
    } else if (ph > analysis.target.phMax) {
      sPh = Math.max(0, 1 - (ph - analysis.target.phMax) * 0.55);
    }
    return Math.round(((sN + sP + sK + sPh) / 4) * 100);
  }, [n, p, k, ph, analysis.target]);

  const prevPoint =
    history.length >= 2 ? history[history.length - 2] : undefined;

  const activeParcel = parcels.find((item) => item.id === selectedParcelId);

  const handleCaptureClick = () => {
    onRecordPoint();
    const nextCount = (activeParcel?.samples.length ?? 0) + 1;
    setJustRecordedCount(nextCount);
    setTimeout(() => setJustRecordedCount(null), 2200);
  };

  const renderDelta = (curr: number, prev: number | undefined, decimals = 0) => {
    if (prev === undefined) return null;
    const diff = curr - prev;
    if (Math.abs(diff) < (decimals > 0 ? 0.05 : 0.5)) {
      return (
        <span className="font-mono-data text-[10px] text-slate-500">=</span>
      );
    }
    const positive = diff > 0;
    return (
      <span
        className={`inline-flex items-center gap-0.5 font-mono-data text-[10px] font-semibold ${
          positive ? 'text-emerald-400' : 'text-amber-400'
        }`}
      >
        {positive ? (
          <TrendingUp className="h-2.5 w-2.5" />
        ) : (
          <TrendingDown className="h-2.5 w-2.5" />
        )}
        {positive ? '+' : ''}
        {diff.toFixed(decimals)}
      </span>
    );
  };

  const phPercent = Math.max(0, Math.min(100, (ph / 14) * 100));
  const phIdealStart = Math.max(
    0,
    Math.min(100, (analysis.target.phMin / 14) * 100)
  );
  const phIdealWidth = Math.max(
    4,
    Math.min(
      100 - phIdealStart,
      ((analysis.target.phMax - analysis.target.phMin) / 14) * 100
    )
  );

  const ringRadius = 18;
  const ringCirc = 2 * Math.PI * ringRadius;
  const ringOffset = ringCirc - (fertilityScore / 100) * ringCirc;
  const ringStroke =
    analysis.status === 'optimal'
      ? '#10b981'
      : analysis.status === 'perhatian'
        ? '#f59e0b'
        : '#ef4444';

  return (
    <div className="fixed inset-0 z-40 flex h-dvh w-screen flex-col overflow-hidden bg-slate-950 text-slate-50 pt-safe pb-safe">
      {/* 1. COMPACT TOP TELEMETRY BAR */}
      <header className="shrink-0 border-b border-slate-800/90 bg-slate-950/95 px-3 py-2 sm:px-5">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={onCloseMonitor}
              className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-slate-800 bg-slate-900 px-2.5 text-[11px] font-semibold text-slate-200 hover:bg-slate-800 cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Petak &amp; Peta</span>
              <span className="sm:hidden">Kembali</span>
            </button>

            <div className="flex min-w-0 items-center gap-1.5">
              <span className="relative flex h-2 w-2 shrink-0">
                {bleStatus === 'connected' && (
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                )}
                <span
                  className={`relative inline-flex h-2 w-2 rounded-full ${
                    bleStatus === 'connected' ? 'bg-emerald-400' : 'bg-amber-400'
                  }`}
                />
              </span>
              <div className="min-w-0 leading-tight">
                <p className="truncate text-[11px] font-bold text-white sm:text-xs">
                  {bleStatus === 'connected'
                    ? bleDeviceName || 'Wildtech Probe'
                    : 'Live HUD'}
                </p>
                <p className="truncate font-mono-data text-[9px] text-slate-400">
                  {bleStatus === 'connected'
                    ? `LIVE · #${packetCount}`
                    : 'STANDBY'}
                </p>
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {lastBlePacket?.bat !== undefined && (
              <span className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-800 bg-slate-900 px-2 font-mono-data text-[10px] font-semibold text-emerald-400">
                <BatteryCharging className="h-3 w-3" />
                {lastBlePacket.bat}%
              </span>
            )}

            {bleStatus === 'connected' && (
              <>
                <button
                  type="button"
                  onClick={() => onSendCommand('READ_NOW')}
                  title="Baca ulang sensor"
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-800 bg-slate-900 px-2 text-[11px] font-semibold text-slate-200 hover:bg-slate-800 cursor-pointer"
                >
                  <RefreshCw className="h-3 w-3 text-emerald-400" />
                  <span className="hidden sm:inline">Baca</span>
                </button>
                <button
                  type="button"
                  onClick={() => onSendCommand('BEEP')}
                  title="Bunyikan buzzer probe"
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-800 bg-slate-900 px-2 text-[11px] font-semibold text-slate-200 hover:bg-slate-800 cursor-pointer"
                >
                  <Volume2 className="h-3 w-3 text-cyan-400" />
                  <span className="hidden sm:inline">Beep</span>
                </button>
                <button
                  type="button"
                  onClick={onDisconnect}
                  title="Putuskan Bluetooth"
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-red-900/60 bg-red-950/60 px-2 text-[11px] font-semibold text-red-300 hover:bg-red-900/60 cursor-pointer"
                >
                  <BluetoothOff className="h-3 w-3" />
                  <span className="hidden sm:inline">Putus</span>
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      {/* 2. PROPORTIONAL FULL-VIEWPORT 7-PARAMETER INSTRUMENT GRID */}
      <main className="mx-auto flex min-h-0 w-full max-w-6xl flex-1 flex-col gap-2.5 px-3 py-2.5 sm:gap-3.5 sm:px-5 sm:py-4">
        {/* ROW 1: Compact Score + Crop Target + Quick Fertilizer Strip */}
        <section className="flex shrink-0 items-center justify-between gap-2.5 rounded-2xl border border-slate-800 bg-slate-900/85 px-3 py-2 sm:px-4 sm:py-2.5">
          <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
            <div className="relative flex h-11 w-11 shrink-0 items-center justify-center sm:h-12 sm:w-12">
              <svg
                className="h-11 w-11 -rotate-90 sm:h-12 sm:w-12"
                viewBox="0 0 44 44"
              >
                <circle
                  cx="22"
                  cy="22"
                  r={ringRadius}
                  fill="none"
                  stroke="#1e293b"
                  strokeWidth="4.5"
                />
                <circle
                  cx="22"
                  cy="22"
                  r={ringRadius}
                  fill="none"
                  stroke={ringStroke}
                  strokeWidth="4.5"
                  strokeLinecap="round"
                  strokeDasharray={ringCirc}
                  strokeDashoffset={ringOffset}
                  className="transition-all duration-300"
                />
              </svg>
              <span className="absolute font-mono-data text-xs font-extrabold text-white sm:text-sm">
                {fertilityScore}
              </span>
            </div>

            <div className="min-w-0 leading-tight">
              <div className="flex items-center gap-1.5">
                <span
                  className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-bold sm:text-[11px] ${
                    analysis.status === 'optimal'
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : analysis.status === 'kritis'
                        ? 'bg-red-500/20 text-red-300'
                        : 'bg-amber-500/20 text-amber-300'
                  }`}
                >
                  <Radio className="h-2.5 w-2.5" />
                  {analysis.statusLabel}
                </span>
                {bestCrop && (
                  <button
                    type="button"
                    onClick={() => onChangeEvalCrop(bestCrop.crop.nama)}
                    className="hidden truncate text-[11px] font-medium text-emerald-300 hover:underline sm:inline cursor-pointer"
                  >
                    Rekomendasi: {bestCrop.crop.nama} ({bestCrop.score}%)
                  </button>
                )}
              </div>
              <p className="mt-1 truncate font-mono-data text-[10px] text-slate-400 sm:text-[11px]">
                Koreksi: Urea +{analysis.ureaGram}g · SP36 +{analysis.sp36Gram}g
                · KCl +{analysis.kclGram}g
              </p>
            </div>
          </div>

          <select
            aria-label="Acuan Komoditas"
            value={evalCropName}
            onChange={(e) => onChangeEvalCrop(e.target.value)}
            className="h-9 max-w-[130px] shrink-0 truncate rounded-xl border border-slate-700 bg-slate-950 px-2.5 text-[11px] font-semibold text-white focus:border-emerald-500 focus:outline-none cursor-pointer sm:max-w-[200px] sm:text-xs"
          >
            {kamusList.map((item) => (
              <option key={item.id} value={item.nama}>
                {item.nama}
              </option>
            ))}
          </select>
        </section>

        {/* ROW 2: 3 HERO NPK CARDS (Proportional Flex Height) */}
        <section className="grid min-h-0 flex-[0.9] grid-cols-3 gap-2.5 sm:flex-1 sm:gap-3.5">
          {[
            {
              key: 'N' as const,
              label: 'Nitrogen',
              val: n,
              prev: prevPoint?.n,
              target: analysis.target.n,
              accent: 'bg-emerald-400',
              text: 'text-emerald-400',
              borderGlow: 'border-emerald-500/20',
            },
            {
              key: 'P' as const,
              label: 'Fosfor',
              val: p,
              prev: prevPoint?.p,
              target: analysis.target.p,
              accent: 'bg-cyan-400',
              text: 'text-cyan-400',
              borderGlow: 'border-cyan-500/20',
            },
            {
              key: 'K' as const,
              label: 'Kalium',
              val: k,
              prev: prevPoint?.k,
              target: analysis.target.k,
              accent: 'bg-amber-400',
              text: 'text-amber-400',
              borderGlow: 'border-amber-500/20',
            },
          ].map((npk) => {
            const ratio = npk.target > 0 ? npk.val / npk.target : 1;
            const pct = Math.max(0, Math.min(100, Math.round(ratio * 100)));
            const deficit = Math.max(0, Math.round(npk.target - npk.val));
            const statusColor =
              ratio < 0.55
                ? 'text-red-400'
                : ratio < 1
                  ? 'text-amber-400'
                  : 'text-emerald-400';

            return (
              <div
                key={npk.key}
                className={`flex min-h-0 flex-col justify-between rounded-2xl border ${npk.borderGlow} bg-slate-900/80 p-3 sm:p-5`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span
                    className={`text-[11px] font-bold uppercase tracking-wide sm:text-sm ${npk.text}`}
                  >
                    {npk.key}
                    <span className="hidden sm:inline"> · {npk.label}</span>
                  </span>
                  {renderDelta(npk.val, npk.prev, 0)}
                </div>

                <div className="my-auto py-1">
                  <div className="flex items-baseline gap-1">
                    <span className="font-mono-data text-3xl font-extrabold tracking-tight text-white sm:text-5xl">
                      {Math.round(npk.val)}
                    </span>
                    <span className="font-mono-data text-[11px] text-slate-400 sm:text-xs">
                      mg/kg
                    </span>
                  </div>
                  <p className="mt-0.5 font-mono-data text-[10px] text-slate-500 sm:text-xs">
                    Target {npk.target} mg/kg
                  </p>
                </div>

                <div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${npk.accent}`}
                      style={{width: `${pct}%`}}
                    />
                  </div>
                  <div className="mt-1.5 flex items-center justify-between text-[10px] sm:text-xs">
                    <span className={`truncate font-semibold ${statusColor}`}>
                      {deficit === 0 ? 'Cukup' : `-${deficit} mg`}
                    </span>
                    <span className="font-mono-data text-slate-400">{pct}%</span>
                  </div>
                </div>
              </div>
            );
          })}
        </section>

        {/* ROW 3: 4 PHYSICAL & CHEMICAL SENSOR CARDS (pH, Lembap, Suhu, EC) */}
        <section className="grid min-h-0 flex-[1.4] grid-cols-2 gap-2.5 sm:flex-1 sm:grid-cols-4 sm:gap-3.5">
          {/* pH */}
          <div className="flex min-h-0 flex-col justify-between rounded-2xl border border-slate-800 bg-slate-900/80 p-3 sm:p-5">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-300 sm:text-sm">
                <Gauge className="h-3.5 w-3.5 text-lime-400 sm:h-4 sm:w-4" />
                pH Tanah
              </span>
              {renderDelta(ph, prevPoint?.ph, 1)}
            </div>

            <div className="my-auto py-1">
              <div className="flex items-baseline justify-between gap-1">
                <span className="font-mono-data text-3xl font-extrabold text-white sm:text-4xl">
                  {ph.toFixed(1)}
                </span>
                <span className="text-[11px] font-bold text-lime-400 sm:text-xs">
                  {analysis.phCondition}
                </span>
              </div>
              <p className="mt-0.5 font-mono-data text-[10px] text-slate-500 sm:text-xs">
                Ideal {analysis.target.phMin.toFixed(1)}–
                {analysis.target.phMax.toFixed(1)}
              </p>
            </div>

            <div className="relative h-2 w-full rounded-full bg-gradient-to-r from-red-500 via-emerald-500 to-violet-500">
              <div
                className="absolute inset-y-0 rounded-full border border-white/80 bg-white/25"
                style={{left: `${phIdealStart}%`, width: `${phIdealWidth}%`}}
              />
              <div
                className="absolute top-1/2 h-3.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow"
                style={{left: `${phPercent}%`}}
              />
            </div>
          </div>

          {/* Moisture */}
          <div className="flex min-h-0 flex-col justify-between rounded-2xl border border-slate-800 bg-slate-900/80 p-3 sm:p-5">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-300 sm:text-sm">
                <Droplets className="h-3.5 w-3.5 text-sky-400 sm:h-4 sm:w-4" />
                Kelembapan
              </span>
              {renderDelta(moist, prevPoint?.moist, 1)}
            </div>

            <div className="my-auto py-1">
              <div className="flex items-baseline justify-between gap-1">
                <span className="font-mono-data text-3xl font-extrabold text-white sm:text-4xl">
                  {moist.toFixed(1)}
                  <span className="ml-0.5 text-sm font-semibold text-slate-400">
                    %
                  </span>
                </span>
                <span className="text-[11px] font-bold text-sky-400 sm:text-xs">
                  {moist < analysis.target.moistMin
                    ? 'Kering'
                    : moist > analysis.target.moistMax
                      ? 'Basah'
                      : 'Ideal'}
                </span>
              </div>
              <p className="mt-0.5 font-mono-data text-[10px] text-slate-500 sm:text-xs">
                Ideal {analysis.target.moistMin}–{analysis.target.moistMax}%
              </p>
            </div>

            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full rounded-full bg-sky-400 transition-all duration-300"
                style={{width: `${Math.max(0, Math.min(100, moist))}%`}}
              />
            </div>
          </div>

          {/* Temp */}
          <div className="flex min-h-0 flex-col justify-between rounded-2xl border border-slate-800 bg-slate-900/80 p-3 sm:p-5">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-300 sm:text-sm">
                <Thermometer className="h-3.5 w-3.5 text-orange-400 sm:h-4 sm:w-4" />
                Suhu Tanah
              </span>
              {renderDelta(temp, prevPoint?.temp, 1)}
            </div>

            <div className="my-auto py-1">
              <div className="flex items-baseline justify-between gap-1">
                <span className="font-mono-data text-3xl font-extrabold text-white sm:text-4xl">
                  {temp.toFixed(1)}
                  <span className="ml-0.5 text-sm font-semibold text-slate-400">
                    °C
                  </span>
                </span>
                <span className="text-[11px] font-bold text-orange-400 sm:text-xs">
                  {temp < 16 ? 'Dingin' : temp > 32 ? 'Panas' : 'Ideal'}
                </span>
              </div>
              <p className="mt-0.5 font-mono-data text-[10px] text-slate-500 sm:text-xs">
                Optimal 16–32 °C
              </p>
            </div>

            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full rounded-full bg-orange-400 transition-all duration-300"
                style={{
                  width: `${Math.max(5, Math.min(100, (temp / 45) * 100))}%`,
                }}
              />
            </div>
          </div>

          {/* EC */}
          <div className="flex min-h-0 flex-col justify-between rounded-2xl border border-slate-800 bg-slate-900/80 p-3 sm:p-5">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-300 sm:text-sm">
                <Zap className="h-3.5 w-3.5 text-violet-400 sm:h-4 sm:w-4" />
                EC Tanah
              </span>
              {renderDelta(ec, prevPoint?.ec, 0)}
            </div>

            <div className="my-auto py-1">
              <div className="flex items-baseline justify-between gap-1">
                <span className="font-mono-data text-3xl font-extrabold text-white sm:text-4xl">
                  {Math.round(ec)}
                  <span className="ml-0.5 text-xs font-semibold text-slate-400">
                    µS
                  </span>
                </span>
                <span className="text-[11px] font-bold text-violet-400 sm:text-xs">
                  {ec < 200 ? 'Rendah' : ec <= 1200 ? 'Normal' : 'Tinggi'}
                </span>
              </div>
              <p className="mt-0.5 font-mono-data text-[10px] text-slate-500 sm:text-xs">
                Normal 200–1200 µS/cm
              </p>
            </div>

            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
              <div
                className="h-full rounded-full bg-violet-400 transition-all duration-300"
                style={{
                  width: `${Math.max(4, Math.min(100, (ec / 2000) * 100))}%`,
                }}
              />
            </div>
          </div>
        </section>
      </main>

      {/* 3. COMPACT FIXED BOTTOM CAPTURE BAR */}
      <footer className="shrink-0 border-t border-slate-800 bg-slate-950/95 px-3 py-2 sm:px-5">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <Compass className="h-4 w-4 shrink-0 text-emerald-400" />
            <div className="min-w-0 flex-1">
              <p className="truncate font-mono-data text-[10px] text-slate-400">
                {resolvedCoordLabel} ({resolvedLat.toFixed(4)},{' '}
                {resolvedLon.toFixed(4)})
              </p>
              <select
                aria-label="Pilih Petak Aktif"
                value={selectedParcelId}
                onChange={(e) => onSelectParcelId(e.target.value)}
                className="h-7 w-full max-w-[230px] rounded-md border border-slate-800 bg-slate-900 px-2 text-[11px] font-semibold text-slate-200"
              >
                {parcels.length === 0 ? (
                  <option value="">Otomatis buat petak baru</option>
                ) : (
                  parcels.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name} ({item.samples.length} ttk)
                    </option>
                  ))
                )}
              </select>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {justRecordedCount !== null && (
              <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/20 px-2 py-1 text-[11px] font-semibold text-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5" />
                #{justRecordedCount}
              </span>
            )}
            <button
              type="button"
              onClick={handleCaptureClick}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 text-xs font-bold text-white shadow-lg hover:bg-emerald-500 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              Rekam Titik
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
};
