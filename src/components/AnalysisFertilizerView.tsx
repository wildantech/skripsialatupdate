import {
  AlertTriangle,
  Bot,
  Calculator,
  CheckCircle2,
  Mountain,
  RefreshCw,
  Send,
  Sparkles,
  Sprout,
} from 'lucide-react';
import React, {useEffect, useMemo, useState} from 'react';
import {
  calculateCustomFertilizerMix,
  FERTILIZER_CATALOG,
  type FertilizerId,
  findTargetCrop,
  type KamusTanaman,
  recommendSuitableCrops,
  type SoilMeasurement,
} from '../lib/agronomy';
import {
  type AreaUnit,
  formatParcelArea,
  getParcelCombinedSamples,
  type LandParcel,
  summarizeParcelSoil,
} from '../lib/parcels';

interface AnalysisFertilizerViewProps {
  kamusList: KamusTanaman[];
  parcels: LandParcel[];
  measurements: SoilMeasurement[];
  areaUnit: AreaUnit;
  initialParcelId?: string | null;
  initialMeasurement?: SoilMeasurement | null;
}

interface GeminiAgronomyPlan {
  ringkasanLahan: string;
  langkahPersiapan: string[];
  jadwalPemupukan: Array<{
    fase: string;
    waktu: string;
    tindakan: string;
  }>;
  catatanIklimWonosobo: string;
}

interface ChatTurn {
  role: 'user' | 'model';
  text: string;
}

export const AnalysisFertilizerView: React.FC<AnalysisFertilizerViewProps> = ({
  kamusList,
  parcels,
  measurements,
  areaUnit,
  initialParcelId,
  initialMeasurement,
}) => {
  const gpsMeasurements = useMemo(
    () => measurements.filter((m) => m.hasGps && m.lat !== null && m.lon !== null),
    [measurements]
  );

  const [sourceType, setSourceType] = useState<'parcel' | 'sheet' | 'manual'>(
    () => {
      if (initialParcelId) return 'parcel';
      if (initialMeasurement) return 'sheet';
      if (parcels.length > 0) return 'parcel';
      if (gpsMeasurements.length > 0) return 'sheet';
      return 'manual';
    }
  );

  const [selectedParcelId, setSelectedParcelId] = useState<string>(
    () => initialParcelId || parcels[0]?.id || ''
  );
  const [selectedSheetRow, setSelectedSheetRow] = useState<number>(
    () =>
      initialMeasurement?.rowIndex ||
      gpsMeasurements[gpsMeasurements.length - 1]?.rowIndex ||
      measurements[measurements.length - 1]?.rowIndex ||
      0
  );

  // Sync incoming navigation focus props
  useEffect(() => {
    if (initialParcelId) {
      setSourceType('parcel');
      setSelectedParcelId(initialParcelId);
    }
  }, [initialParcelId]);

  useEffect(() => {
    if (initialMeasurement) {
      setSourceType('sheet');
      setSelectedSheetRow(initialMeasurement.rowIndex);
    }
  }, [initialMeasurement]);

  // Manual / override inputs
  const [manualN, setManualN] = useState('42');
  const [manualP, setManualP] = useState('24');
  const [manualK, setManualK] = useState('72');
  const [manualPh, setManualPh] = useState('5.3');
  const [manualEc, setManualEc] = useState('420');
  const [manualTemp, setManualTemp] = useState('24.0');
  const [manualMoist, setManualMoist] = useState('52');
  const [manualMdpl, setManualMdpl] = useState('950');

  const [fetchedMdpl, setFetchedMdpl] = useState<number | null>(null);

  const selectedParcel = useMemo(
    () => parcels.find((p) => p.id === selectedParcelId) ?? null,
    [parcels, selectedParcelId]
  );

  const selectedSheetItem = useMemo(
    () =>
      measurements.find((m) => m.rowIndex === selectedSheetRow) ??
      gpsMeasurements[gpsMeasurements.length - 1] ??
      measurements[0] ??
      null,
    [measurements, gpsMeasurements, selectedSheetRow]
  );

  const activeParcelSamples = useMemo(() => {
    if (!selectedParcel) return [];
    return getParcelCombinedSamples(selectedParcel, gpsMeasurements);
  }, [selectedParcel, gpsMeasurements]);

  const activeParcelSummary = useMemo(() => {
    if (!selectedParcel) return null;
    return summarizeParcelSoil(selectedParcel, activeParcelSamples);
  }, [selectedParcel, activeParcelSamples]);

  // Resolve coordinate for MDPL lookup
  const coordForElevation = useMemo(() => {
    if (sourceType === 'parcel' && selectedParcel) {
      if (activeParcelSamples.length > 0) {
        return {
          lat: activeParcelSamples[0].lat,
          lon: activeParcelSamples[0].lon,
        };
      }
      if (selectedParcel.coordinates.length > 0) {
        return {
          lat: selectedParcel.coordinates[0][0],
          lon: selectedParcel.coordinates[0][1],
        };
      }
    }
    if (
      sourceType === 'sheet' &&
      selectedSheetItem?.lat !== null &&
      selectedSheetItem?.lon !== null &&
      selectedSheetItem
    ) {
      return {lat: selectedSheetItem.lat, lon: selectedSheetItem.lon};
    }
    return null;
  }, [sourceType, selectedParcel, activeParcelSamples, selectedSheetItem]);

  useEffect(() => {
    let active = true;
    if (!coordForElevation) {
      setFetchedMdpl(null);
      return;
    }
    fetch(
      `/api/elevation?lat=${encodeURIComponent(coordForElevation.lat)}&lon=${encodeURIComponent(coordForElevation.lon)}`
    )
      .then((r) => r.json())
      .then((d: {elevation?: number | null}) => {
        if (active) {
          setFetchedMdpl(typeof d.elevation === 'number' ? d.elevation : null);
        }
      })
      .catch(() => {
        if (active) setFetchedMdpl(null);
      });
    return () => {
      active = false;
    };
  }, [coordForElevation]);

  // Unified soil snapshot for recommendation & fertilizer mixing
  const soilSnapshot = useMemo(() => {
    if (
      sourceType === 'parcel' &&
      selectedParcel &&
      activeParcelSummary &&
      activeParcelSummary.sampleCount > 0
    ) {
      return {
        label: selectedParcel.name,
        n: activeParcelSummary.avgN,
        p: activeParcelSummary.avgP,
        k: activeParcelSummary.avgK,
        ph: activeParcelSummary.avgPh,
        ec: activeParcelSummary.avgEc,
        temp: activeParcelSummary.avgTemp,
        moist: activeParcelSummary.avgMoist,
        mdpl: selectedParcel.elevationMdpl ?? fetchedMdpl ?? null,
        sampleCount: activeParcelSummary.sampleCount,
        minN: activeParcelSummary.minN,
        maxN: activeParcelSummary.maxN,
        minP: activeParcelSummary.minP,
        maxP: activeParcelSummary.maxP,
        minK: activeParcelSummary.minK,
        maxK: activeParcelSummary.maxK,
        measuredAreaM2: activeParcelSummary.areaM2,
        defaultCropName: selectedParcel.targetCrop || 'Singkong',
      };
    }
    if (sourceType === 'sheet' && selectedSheetItem) {
      return {
        label: `ID Grup ${selectedSheetItem.idGrup} · ${selectedSheetItem.desa}`,
        n: selectedSheetItem.n,
        p: selectedSheetItem.p,
        k: selectedSheetItem.k,
        ph: selectedSheetItem.ph,
        ec: selectedSheetItem.ec,
        temp: selectedSheetItem.temp,
        moist: selectedSheetItem.moist,
        mdpl: fetchedMdpl ?? null,
        sampleCount: 1,
        minN: selectedSheetItem.n,
        maxN: selectedSheetItem.n,
        minP: selectedSheetItem.p,
        maxP: selectedSheetItem.p,
        minK: selectedSheetItem.k,
        maxK: selectedSheetItem.k,
        measuredAreaM2: 1000,
        defaultCropName: selectedSheetItem.tanaman,
      };
    }
    return {
      label: 'Input Uji Lapangan Manual',
      n: Number(manualN) || 0,
      p: Number(manualP) || 0,
      k: Number(manualK) || 0,
      ph: Number(manualPh) || 6.0,
      ec: Number(manualEc) || 0,
      temp: Number(manualTemp) || 24,
      moist: Number(manualMoist) || 50,
      mdpl: Number(manualMdpl) || null,
      sampleCount: 1,
      minN: Number(manualN) || 0,
      maxN: Number(manualN) || 0,
      minP: Number(manualP) || 0,
      maxP: Number(manualP) || 0,
      minK: Number(manualK) || 0,
      maxK: Number(manualK) || 0,
      measuredAreaM2: 1000,
      defaultCropName: 'Singkong',
    };
  }, [
    sourceType,
    selectedParcel,
    activeParcelSummary,
    selectedSheetItem,
    fetchedMdpl,
    manualN,
    manualP,
    manualK,
    manualPh,
    manualEc,
    manualTemp,
    manualMoist,
    manualMdpl,
  ]);

  // 1. Crop Suitability Matching
  const cropRankings = useMemo(
    () =>
      recommendSuitableCrops(
        {
          n: soilSnapshot.n,
          p: soilSnapshot.p,
          k: soilSnapshot.k,
          ph: soilSnapshot.ph,
          temp: soilSnapshot.temp,
          moist: soilSnapshot.moist,
          mdpl: soilSnapshot.mdpl,
        },
        kamusList
      ),
    [soilSnapshot, kamusList]
  );

  const [selectedCropName, setSelectedCropName] = useState<string>(
    () => soilSnapshot.defaultCropName
  );

  // Update target crop automatically when user switches source parcel/measurement
  useEffect(() => {
    setSelectedCropName(soilSnapshot.defaultCropName);
  }, [soilSnapshot.label, soilSnapshot.defaultCropName]);

  const activeTargetCrop = useMemo(
    () => findTargetCrop(selectedCropName, kamusList).target,
    [selectedCropName, kamusList]
  );

  // 2. Farmer Fertilizer Stock & Area State
  const [ownedFertilizers, setOwnedFertilizers] = useState<FertilizerId[]>([
    'phonska',
    'urea',
    'kompos',
    'dolomit',
  ]);
  const [inputUnit, setInputUnit] = useState<AreaUnit>(areaUnit);
  const [areaInputValue, setAreaInputValue] = useState<string>('1000');

  useEffect(() => {
    setInputUnit(areaUnit);
  }, [areaUnit]);

  // Sync area input when parcel changes
  useEffect(() => {
    const m2 = Math.max(100, Math.round(soilSnapshot.measuredAreaM2 || 1000));
    if (inputUnit === 'ubin') {
      setAreaInputValue((m2 / 14).toFixed(1));
    } else if (inputUnit === 'ha') {
      setAreaInputValue((m2 / 10_000).toFixed(2));
    } else {
      setAreaInputValue(String(m2));
    }
  }, [soilSnapshot.measuredAreaM2, inputUnit]);

  const areaM2 = useMemo(() => {
    const v = Math.max(0.01, Number(areaInputValue) || 1);
    if (inputUnit === 'ubin') return v * 14;
    if (inputUnit === 'ha') return v * 10_000;
    return v;
  }, [areaInputValue, inputUnit]);

  const toggleFertilizer = (id: FertilizerId) => {
    setOwnedFertilizers((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const fertilizerMix = useMemo(
    () =>
      calculateCustomFertilizerMix({
        soil: {
          n: soilSnapshot.n,
          p: soilSnapshot.p,
          k: soilSnapshot.k,
          ph: soilSnapshot.ph,
        },
        targetCrop: activeTargetCrop,
        areaM2,
        ownedFertilizerIds: ownedFertilizers,
      }),
    [soilSnapshot, activeTargetCrop, areaM2, ownedFertilizers]
  );

  // 3. Gemini AI Agronomic Plan & Chat
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiPlan, setAiPlan] = useState<GeminiAgronomyPlan | null>(null);

  const [chatHistory, setChatHistory] = useState<ChatTurn[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [chatLoading, setChatLoading] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);

  const buildPlotContextPayload = () => ({
    parcelName: soilSnapshot.label,
    areaM2: Math.round(areaM2),
    areaLabel: formatParcelArea(areaM2, inputUnit),
    elevationMdpl: soilSnapshot.mdpl,
    stats: {
      sampleCount: soilSnapshot.sampleCount,
      avgN: Number(soilSnapshot.n.toFixed(1)),
      avgP: Number(soilSnapshot.p.toFixed(1)),
      avgK: Number(soilSnapshot.k.toFixed(1)),
      avgPh: Number(soilSnapshot.ph.toFixed(1)),
      avgEc: Math.round(soilSnapshot.ec),
      avgTemp: Number(soilSnapshot.temp.toFixed(1)),
      avgMoist: Number(soilSnapshot.moist.toFixed(1)),
      minN: soilSnapshot.minN,
      maxN: soilSnapshot.maxN,
      minP: soilSnapshot.minP,
      maxP: soilSnapshot.maxP,
      minK: soilSnapshot.minK,
      maxK: soilSnapshot.maxK,
    },
    targetCrop: {
      nama: activeTargetCrop.nama,
      n: activeTargetCrop.n,
      p: activeTargetCrop.p,
      k: activeTargetCrop.k,
      phMin: activeTargetCrop.phMin,
      phMax: activeTargetCrop.phMax,
      mdplMin: activeTargetCrop.mdplMin,
      mdplMax: activeTargetCrop.mdplMax,
    },
    topSuitability: cropRankings.slice(0, 3).map((r) => ({
      nama: r.crop.nama,
      score: r.score,
      tier: r.tier,
      limitingFactors: r.limitingFactors,
    })),
    fertilizerLines: fertilizerMix.lines.map((l) => ({
      pupuk: l.product.nama,
      kgTotal: l.kgTotal,
      gramPerM2: l.gramPerM2,
      waktuAplikasi: l.waktuAplikasi,
    })),
    unmetWarnings: fertilizerMix.unmetWarnings,
  });

  const handleGenerateAiGuide = async () => {
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await fetch('/api/gemini/analyze', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(buildPlotContextPayload()),
      });
      const json = (await res.json()) as {
        analysis?: GeminiAgronomyPlan;
        error?: string;
      };
      if (!res.ok || !json.analysis) {
        throw new Error(
          json.error || `Gagal menghasilkan panduan AI (${res.status}).`
        );
      }
      setAiPlan(json.analysis);
    } catch (err) {
      setAiError(
        err instanceof Error
          ? err.message
          : 'Gagal menghubungi layanan Gemini AI.'
      );
    } finally {
      setAiLoading(false);
    }
  };

  const handleSendChat = async (questionText?: string) => {
    const q = (questionText ?? chatInput).trim();
    if (!q || chatLoading) return;
    setChatError(null);
    setChatLoading(true);
    if (!questionText) setChatInput('');

    const nextHistory: ChatTurn[] = [...chatHistory, {role: 'user', text: q}];
    setChatHistory(nextHistory);

    try {
      const res = await fetch('/api/gemini/chat', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          question: q,
          plotContext: buildPlotContextPayload(),
          history: chatHistory,
        }),
      });
      const json = (await res.json()) as {answer?: string; error?: string};
      if (!res.ok || !json.answer) {
        throw new Error(json.error || `Gagal mengirim pertanyaan (${res.status}).`);
      }
      setChatHistory([...nextHistory, {role: 'model', text: json.answer}]);
    } catch (err) {
      setChatError(
        err instanceof Error ? err.message : 'Gagal menghubungi Gemini AI.'
      );
    } finally {
      setChatLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Source Selection & Soil Snapshot */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div>
            <h1 className="text-lg font-bold text-slate-900">
              Analisis Hara, Tanaman Cocok &amp; Racikan Pupuk
            </h1>
            <p className="mt-0.5 text-xs text-slate-600">
              Pilih petak hasil survei atau titik Google Sheets untuk menghitung
              kecocokan tanaman, dosis pupuk stok petani, dan panduan Gemini AI.
            </p>
          </div>

          <div className="flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs font-semibold">
            {(
              [
                ['parcel', `Petak (${parcels.length})`],
                ['sheet', 'Titik Sheets'],
                ['manual', 'Manual'],
              ] as const
            ).map(([t, lbl]) => (
              <button
                key={t}
                type="button"
                onClick={() => setSourceType(t)}
                className={`rounded-md px-3 py-1.5 cursor-pointer ${
                  sourceType === t
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 space-y-4">
          {sourceType === 'parcel' && (
            <div className="flex flex-wrap items-center gap-3">
              <select
                value={selectedParcelId}
                onChange={(e) => setSelectedParcelId(e.target.value)}
                className="h-10 min-w-[240px] flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-900"
              >
                {parcels.length === 0 ? (
                  <option value="">
                    Belum ada petak tersimpan — buat di Peta SIG atau Survei &amp; Alat
                  </option>
                ) : (
                  parcels.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ·{' '}
                      {formatParcelArea(computeParcelAreaSafe(p), areaUnit)}
                    </option>
                  ))
                )}
              </select>
            </div>
          )}

          {sourceType === 'sheet' && (
            <select
              value={selectedSheetRow}
              onChange={(e) => setSelectedSheetRow(Number(e.target.value))}
              className="h-10 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-900"
            >
              {measurements
                .slice()
                .reverse()
                .slice(0, 60)
                .map((m) => (
                  <option key={m.rowIndex} value={m.rowIndex}>
                    ID {m.idGrup} · {m.desa} ({m.kecamatan}) · {m.tanaman} · N:
                    {m.n} P:{m.p} K:{m.k} pH:{m.ph.toFixed(1)}
                  </option>
                ))}
            </select>
          )}

          {sourceType === 'manual' && (
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-8">
              {[
                {label: 'N (mg/kg)', val: manualN, set: setManualN, step: '1'},
                {label: 'P (mg/kg)', val: manualP, set: setManualP, step: '1'},
                {label: 'K (mg/kg)', val: manualK, set: setManualK, step: '1'},
                {label: 'pH', val: manualPh, set: setManualPh, step: '0.1'},
                {label: 'EC (µS)', val: manualEc, set: setManualEc, step: '10'},
                {label: 'Suhu (°C)', val: manualTemp, set: setManualTemp, step: '0.5'},
                {label: 'Lembap (%)', val: manualMoist, set: setManualMoist, step: '1'},
                {label: 'MDPL (m)', val: manualMdpl, set: setManualMdpl, step: '50'},
              ].map((f) => (
                <div key={f.label}>
                  <label className="mb-1 block text-[11px] font-medium text-slate-600">
                    {f.label}
                  </label>
                  <input
                    type="number"
                    step={f.step}
                    value={f.val}
                    onChange={(e) => f.set(e.target.value)}
                    className="h-9 w-full rounded-lg border border-slate-200 px-2.5 font-mono-data text-xs font-semibold"
                  />
                </div>
              ))}
            </div>
          )}

          {/* Complete 8-Parameter Soil Readout Strip: N, P, K, pH, EC, Suhu, Kelembapan, Ketinggian */}
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-8">
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              <span className="text-[11px] text-slate-500">Nitrogen (N)</span>
              <p className="mt-0.5 font-mono-data text-base font-bold text-slate-900">
                {soilSnapshot.n.toFixed(0)}{' '}
                <span className="text-[11px] font-normal text-slate-500">
                  mg/kg
                </span>
              </p>
              {soilSnapshot.sampleCount > 1 && (
                <span className="font-mono-data text-[10px] text-slate-500">
                  {soilSnapshot.minN.toFixed(0)}–{soilSnapshot.maxN.toFixed(0)}
                </span>
              )}
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              <span className="text-[11px] text-slate-500">Fosfor (P)</span>
              <p className="mt-0.5 font-mono-data text-base font-bold text-slate-900">
                {soilSnapshot.p.toFixed(0)}{' '}
                <span className="text-[11px] font-normal text-slate-500">
                  mg/kg
                </span>
              </p>
              {soilSnapshot.sampleCount > 1 && (
                <span className="font-mono-data text-[10px] text-slate-500">
                  {soilSnapshot.minP.toFixed(0)}–{soilSnapshot.maxP.toFixed(0)}
                </span>
              )}
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              <span className="text-[11px] text-slate-500">Kalium (K)</span>
              <p className="mt-0.5 font-mono-data text-base font-bold text-slate-900">
                {soilSnapshot.k.toFixed(0)}{' '}
                <span className="text-[11px] font-normal text-slate-500">
                  mg/kg
                </span>
              </p>
              {soilSnapshot.sampleCount > 1 && (
                <span className="font-mono-data text-[10px] text-slate-500">
                  {soilSnapshot.minK.toFixed(0)}–{soilSnapshot.maxK.toFixed(0)}
                </span>
              )}
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              <span className="text-[11px] text-slate-500">Tingkat pH</span>
              <p className="mt-0.5 font-mono-data text-base font-bold text-slate-900">
                {soilSnapshot.ph.toFixed(1)}
              </p>
              <span className="text-[10px] text-slate-500">
                {soilSnapshot.ph < 5.5
                  ? 'Cenderung Asam'
                  : soilSnapshot.ph > 6.8
                    ? 'Cenderung Basa'
                    : 'Netral Optimal'}
              </span>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              <span className="text-[11px] text-slate-500">Konduktivitas EC</span>
              <p className="mt-0.5 font-mono-data text-base font-bold text-slate-900">
                {soilSnapshot.ec.toFixed(0)}{' '}
                <span className="text-[11px] font-normal text-slate-500">
                  µS/cm
                </span>
              </p>
              <span className="text-[10px] text-slate-500">
                {soilSnapshot.ec < 200
                  ? 'Ion Rendah'
                  : soilSnapshot.ec > 1200
                    ? 'Salinitas Tinggi'
                    : 'Normal'}
              </span>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              <span className="text-[11px] text-slate-500">Suhu Tanah</span>
              <p className="mt-0.5 font-mono-data text-base font-bold text-slate-900">
                {soilSnapshot.temp.toFixed(1)}°C
              </p>
              <span className="text-[10px] text-slate-500">
                {soilSnapshot.temp < 18
                  ? 'Sejuk (Dataran Tinggi)'
                  : soilSnapshot.temp > 30
                    ? 'Hangat'
                    : 'Ideal'}
              </span>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              <span className="text-[11px] text-slate-500">Kelembapan</span>
              <p className="mt-0.5 font-mono-data text-base font-bold text-slate-900">
                {soilSnapshot.moist.toFixed(0)}%
              </p>
              <span className="text-[10px] text-slate-500">
                {soilSnapshot.sampleCount} titik sampel
              </span>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
              <span className="flex items-center gap-1 text-[11px] text-slate-500">
                <Mountain className="h-3 w-3" />
                Ketinggian
              </span>
              <p className="mt-0.5 font-mono-data text-base font-bold text-slate-900">
                {soilSnapshot.mdpl !== null
                  ? `${Math.round(soilSnapshot.mdpl)} m`
                  : '-'}
              </p>
              <span className="text-[10px] text-slate-500">MDPL lokasi</span>
            </div>
          </div>
        </div>
      </section>

      {/* Main 2-Column Agronomic Grid: Crop Suitability + Fertilizer Mix */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* SECTION 1: Tanaman Paling Cocok */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-5">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Tanaman Paling Cocok
              </h2>
              <p className="text-xs text-slate-500">
                Dihitung dari pH, NPK, kelembapan, suhu &amp; MDPL. Klik tanaman
                untuk menghitung racikan pupuknya.
              </p>
            </div>
            <Sprout className="h-5 w-5 text-emerald-700 shrink-0" />
          </div>

          <div className="mt-3.5 space-y-2.5">
            {cropRankings.slice(0, 6).map((item, idx) => {
              const isSelected = activeTargetCrop.id === item.crop.id;
              const tierStyle =
                item.tier === 'Sangat Cocok'
                  ? 'text-emerald-800 bg-emerald-50 border-emerald-200'
                  : item.tier === 'Cocok dengan Perlakuan'
                    ? 'text-amber-800 bg-amber-50 border-amber-200'
                    : 'text-red-800 bg-red-50 border-red-200';

              return (
                <button
                  key={item.crop.id}
                  type="button"
                  onClick={() => setSelectedCropName(item.crop.nama)}
                  className={`w-full rounded-xl border p-3.5 text-left transition-colors cursor-pointer ${
                    isSelected
                      ? 'border-emerald-700 bg-emerald-50/60'
                      : 'border-slate-200 bg-white hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono-data text-xs font-bold text-slate-400">
                        #{idx + 1}
                      </span>
                      <span className="text-sm font-bold text-slate-900">
                        {item.crop.nama}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold ${tierStyle}`}
                      >
                        {item.tier}
                      </span>
                      <span className="font-mono-data text-sm font-extrabold text-slate-900">
                        {item.score}%
                      </span>
                    </div>
                  </div>

                  {item.positiveNotes.length > 0 && (
                    <p className="mt-1.5 text-[11px] text-emerald-800">
                      {item.positiveNotes[0]}
                    </p>
                  )}
                  {item.limitingFactors.length > 0 && (
                    <p className="mt-1 text-[11px] text-slate-600">
                      Catatan: {item.limitingFactors.slice(0, 2).join(' · ')}
                    </p>
                  )}
                </button>
              );
            })}
          </div>
        </section>

        {/* SECTION 2: Racikan Pupuk Sesuai Stok Petani */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Racikan Pupuk Sesuai Stok Anda ({activeTargetCrop.nama})
              </h2>
              <p className="text-xs text-slate-500">
                Centang pupuk yang tersedia di rumah/kios Anda; dosis dihitung
                otomatis sesuai luas lahan.
              </p>
            </div>
            <Calculator className="h-5 w-5 text-emerald-700 shrink-0" />
          </div>

          {/* Luas Lahan + Satuan Selector */}
          <div className="mt-4 flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
            <div className="min-w-[140px] flex-1">
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Luas Petak Lahan
              </label>
              <input
                type="number"
                step="0.1"
                min="1"
                value={areaInputValue}
                onChange={(e) => setAreaInputValue(e.target.value)}
                className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 font-mono-data text-sm font-bold text-slate-900"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Satuan Luas
              </label>
              <div className="flex h-10 rounded-lg border border-slate-200 bg-white p-0.5 text-xs font-semibold">
                {(
                  [
                    ['m2', 'm²'],
                    ['ubin', 'Ubin (14m²)'],
                    ['ha', 'Hektar'],
                  ] as const
                ).map(([unit, lbl]) => (
                  <button
                    key={unit}
                    type="button"
                    onClick={() => {
                      if (unit === inputUnit) return;
                      if (unit === 'ubin') {
                        setAreaInputValue((areaM2 / 14).toFixed(1));
                      } else if (unit === 'ha') {
                        setAreaInputValue((areaM2 / 10_000).toFixed(2));
                      } else {
                        setAreaInputValue(String(Math.round(areaM2)));
                      }
                      setInputUnit(unit);
                    }}
                    className={`rounded-md px-2.5 cursor-pointer ${
                      inputUnit === unit
                        ? 'bg-emerald-900 text-white'
                        : 'text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>

            <div className="text-xs text-slate-600">
              Setara{' '}
              <strong className="font-mono-data text-slate-900">
                {Math.round(areaM2).toLocaleString('id-ID')} m²
              </strong>
            </div>
          </div>

          {/* Owned Fertilizers Grid */}
          <div className="mt-4">
            <p className="mb-2 text-xs font-bold text-slate-800">
              1. Pilih Pupuk / Pembenah Tanah yang Anda Miliki:
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {FERTILIZER_CATALOG.map((fert) => {
                const checked = ownedFertilizers.includes(fert.id);
                return (
                  <label
                    key={fert.id}
                    className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-2.5 text-xs transition-colors ${
                      checked
                        ? 'border-emerald-700 bg-emerald-50/70'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleFertilizer(fert.id)}
                      className="mt-0.5 h-4 w-4 accent-emerald-700"
                    />
                    <div className="min-w-0">
                      <span className="block font-semibold text-slate-900">
                        {fert.nama}
                      </span>
                      <span className="block text-[10px] text-slate-500">
                        {fert.kandungan}
                      </span>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>

          {/* Calculated Mix Output */}
          <div className="mt-5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold text-slate-800">
                2. Takaran Racikan untuk {Math.round(areaM2).toLocaleString('id-ID')}{' '}
                m² ({activeTargetCrop.nama}):
              </p>
              <span className="font-mono-data text-[11px] text-slate-500">
                Defisit: N {fertilizerMix.nNeedKg.toFixed(1)}kg · P{' '}
                {fertilizerMix.pNeedKg.toFixed(1)}kg · K{' '}
                {fertilizerMix.kNeedKg.toFixed(1)}kg
              </span>
            </div>

            {fertilizerMix.lines.length === 0 ? (
              <div className="mt-2 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-900">
                <div className="flex items-center gap-2 font-semibold">
                  <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                  Hara &amp; pH sudah mencukupi, atau belum ada stok pupuk cocok
                  yang dipilih.
                </div>
              </div>
            ) : (
              <div className="mt-2 overflow-hidden rounded-xl border border-slate-200">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <th className="px-3.5 py-2.5 font-semibold">
                        Jenis Pupuk
                      </th>
                      <th className="px-3.5 py-2.5 text-right font-semibold">
                        Total Petak
                      </th>
                      <th className="px-3.5 py-2.5 text-right font-semibold">
                        Per m²
                      </th>
                      <th className="px-3.5 py-2.5 text-right font-semibold">
                        Takaran Ember
                      </th>
                      <th className="px-3.5 py-2.5 font-semibold">
                        Waktu Aplikasi
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {fertilizerMix.lines.map((line) => (
                      <tr key={line.product.id} className="hover:bg-slate-50">
                        <td className="px-3.5 py-2.5 font-semibold text-slate-900">
                          {line.product.nama}
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-mono-data font-bold text-emerald-900">
                          {line.kgTotal.toFixed(1)} kg
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-mono-data text-slate-700">
                          {line.gramPerM2} g/m²
                        </td>
                        <td className="px-3.5 py-2.5 text-right font-mono-data text-slate-700">
                          ±{line.estimasiEmber} ember
                        </td>
                        <td className="px-3.5 py-2.5 text-[11px] text-slate-600">
                          {line.waktuAplikasi}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {fertilizerMix.unmetWarnings.length > 0 && (
              <div className="mt-3 space-y-1.5 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
                {fertilizerMix.unmetWarnings.map((w, idx) => (
                  <div key={idx} className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" />
                    <span>{w}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>

      {/* SECTION 3: Panduan Bertani & Konsultasi Gemini AI */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-900 text-white">
              <Bot className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Panduan Bertani &amp; Konsultasi Agronomi AI
              </h2>
              <p className="text-xs text-slate-500">
                Disusun langsung oleh Gemini dari data sensor petak, elevasi
                MDPL, dan racikan stok pupuk Anda.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleGenerateAiGuide}
            disabled={aiLoading}
            className="inline-flex h-10 items-center gap-2 rounded-xl bg-emerald-900 px-4 text-xs font-semibold text-white transition-colors hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
          >
            {aiLoading ? (
              <RefreshCw className="h-4 w-4 animate-spin" />
            ) : (
              <Sparkles className="h-4 w-4" />
            )}
            {aiLoading ? 'Menyusun Panduan...' : 'Buat Panduan Bertani AI'}
          </button>
        </div>

        {aiError && (
          <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3.5 text-xs text-red-800">
            {aiError}
          </div>
        )}

        {aiPlan && (
          <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-12">
            <div className="space-y-4 lg:col-span-6">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4">
                <h3 className="text-xs font-bold uppercase tracking-wide text-emerald-950">
                  Ringkasan Kondisi Lahan
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-800">
                  {aiPlan.ringkasanLahan}
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 p-4">
                <h3 className="text-xs font-bold uppercase tracking-wide text-slate-900">
                  Langkah Persiapan &amp; Olah Tanah
                </h3>
                <ol className="mt-2.5 space-y-2 text-xs text-slate-700">
                  {aiPlan.langkahPersiapan.map((step, idx) => (
                    <li key={idx} className="flex gap-2.5">
                      <span className="font-mono-data font-bold text-emerald-800">
                        {idx + 1}.
                      </span>
                      <span className="leading-relaxed">{step}</span>
                    </li>
                  ))}
                </ol>
              </div>
            </div>

            <div className="space-y-4 lg:col-span-6">
              <div className="rounded-xl border border-slate-200 p-4">
                <h3 className="text-xs font-bold uppercase tracking-wide text-slate-900">
                  Jadwal Pemupukan Bertahap
                </h3>
                <div className="mt-2.5 divide-y divide-slate-100">
                  {aiPlan.jadwalPemupukan.map((row, idx) => (
                    <div key={idx} className="py-2.5 text-xs first:pt-0 last:pb-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-900">
                          {row.fase}
                        </span>
                        <span className="font-mono-data text-[11px] font-semibold text-emerald-800">
                          {row.waktu}
                        </span>
                      </div>
                      <p className="mt-1 leading-relaxed text-slate-700">
                        {row.tindakan}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <h3 className="text-xs font-bold uppercase tracking-wide text-slate-900">
                  Catatan Agroklimat Wonosobo
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-700">
                  {aiPlan.catatanIklimWonosobo}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Contextual Agronomic Q&A Chat */}
        <div className="mt-5 border-t border-slate-200 pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-bold text-slate-800">
              Tanya Jawab Seputar Petak Ini
            </p>
            <div className="flex flex-wrap gap-1.5">
              {[
                'Cara campur dolomit dan NPK agar tidak menggumpal?',
                'Pengaturan bedengan & jarak tanam saat musim hujan?',
              ].map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => handleSendChat(prompt)}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>

          {chatHistory.length > 0 && (
            <div className="mt-3 max-h-64 space-y-2.5 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50/60 p-3.5">
              {chatHistory.map((turn, idx) => (
                <div
                  key={idx}
                  className={`rounded-xl px-3.5 py-2.5 text-xs leading-relaxed ${
                    turn.role === 'user'
                      ? 'ml-auto max-w-[85%] bg-emerald-900 text-white'
                      : 'mr-auto max-w-[92%] border border-slate-200 bg-white text-slate-800'
                  }`}
                >
                  <span className="mb-0.5 block text-[10px] font-bold opacity-70">
                    {turn.role === 'user' ? 'Anda' : 'Asisten Agronomi AI'}
                  </span>
                  <div className="whitespace-pre-line">{turn.text}</div>
                </div>
              ))}
            </div>
          )}

          {chatError && (
            <p className="mt-2 text-xs font-medium text-red-700">{chatError}</p>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSendChat();
            }}
            className="mt-3 flex items-center gap-2"
          >
            <input
              type="text"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder={`Tanyakan pemeliharaan ${activeTargetCrop.nama} atau dosis pupuk untuk petak ${soilSnapshot.label}...`}
              className="h-10 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 text-xs text-slate-900 focus:border-emerald-700 focus:bg-white focus:outline-none"
            />
            <button
              type="submit"
              disabled={chatLoading || !chatInput.trim()}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-emerald-900 px-4 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
            >
              <Send className="h-3.5 w-3.5" />
              {chatLoading ? 'Mengirim...' : 'Tanya'}
            </button>
          </form>
        </div>
      </section>
    </div>
  );
};

function computeParcelAreaSafe(p: LandParcel): number {
  if (p.coordinates.length < 3) return 0;
  return summarizeParcelSoil(p, []).areaM2;
}
