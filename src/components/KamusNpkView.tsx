import {Calculator, Plus, Trash2} from 'lucide-react';
import React, {useMemo, useState} from 'react';
import {
  analyzeSoilMeasurement,
  type KamusTanaman,
} from '../lib/agronomy';

interface KamusNpkViewProps {
  kamusList: KamusTanaman[];
  onAddCrop: (crop: KamusTanaman) => void;
  onRemoveCrop: (id: string) => void;
}

export const KamusNpkView: React.FC<KamusNpkViewProps> = ({
  kamusList,
  onAddCrop,
  onRemoveCrop,
}) => {
  // Add Crop Form State
  const [nama, setNama] = useState('');
  const [targetN, setTargetN] = useState('60');
  const [targetP, setTargetP] = useState('30');
  const [targetK, setTargetK] = useState('90');
  const [phMin, setPhMin] = useState('5.5');
  const [phMax, setPhMax] = useState('6.5');
  const [mdplMin, setMdplMin] = useState('200');
  const [mdplMax, setMdplMax] = useState('1500');
  const [formError, setFormError] = useState('');

  // Calculator State
  const [calcCrop, setCalcCrop] = useState(kamusList[0]?.nama || 'Singkong');
  const [calcN, setCalcN] = useState('35');
  const [calcP, setCalcP] = useState('20');
  const [calcK, setCalcK] = useState('65');
  const [calcPh, setCalcPh] = useState('5.2');
  const [luasM2, setLuasM2] = useState('1000');

  const calcResult = useMemo(() => {
    const res = analyzeSoilMeasurement(
      {
        tanaman: calcCrop,
        n: Number(calcN) || 0,
        p: Number(calcP) || 0,
        k: Number(calcK) || 0,
        ph: Number(calcPh) || 7.0,
      },
      kamusList
    );
    const areaFactor = Math.max(1, Number(luasM2) || 1) / 100; // rasio 100 m2 acuan lapangan
    return {
      ...res,
      areaKgUrea: ((res.ureaGram * areaFactor) / 1000).toFixed(2),
      areaKgSp36: ((res.sp36Gram * areaFactor) / 1000).toFixed(2),
      areaKgKcl: ((res.kclGram * areaFactor) / 1000).toFixed(2),
    };
  }, [calcCrop, calcN, calcP, calcK, calcPh, luasM2, kamusList]);

  const handleSubmitCrop = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = nama.trim();
    if (!cleanName) {
      setFormError('Nama tanaman wajib diisi.');
      return;
    }
    const nVal = Math.round(Number(targetN));
    const pVal = Math.round(Number(targetP));
    const kVal = Math.round(Number(targetK));
    const minVal = Number(phMin);
    const maxVal = Number(phMax);

    if (
      !Number.isFinite(nVal) ||
      !Number.isFinite(pVal) ||
      !Number.isFinite(kVal) ||
      nVal <= 0 ||
      pVal <= 0 ||
      kVal <= 0
    ) {
      setFormError('Nilai target N, P, K harus angka bulat positif (mg/kg).');
      return;
    }
    if (!Number.isFinite(minVal) || !Number.isFinite(maxVal) || minVal >= maxVal) {
      setFormError('Rentang pH minimal harus lebih kecil dari pH maksimal.');
      return;
    }

    onAddCrop({
      id: `${cleanName.toLowerCase().replace(/\s+/g, '-')}-${Date.now()}`,
      nama: cleanName,
      n: nVal,
      p: pVal,
      k: kVal,
      phMin: minVal,
      phMax: maxVal,
      mdplMin: Math.max(0, Math.round(Number(mdplMin) || 100)),
      mdplMax: Math.max(100, Math.round(Number(mdplMax) || 1500)),
      tempMin: 18,
      tempMax: 30,
      moistMin: 40,
      moistMax: 75,
      isDefault: false,
      catatan: 'Kamus tambahan pengguna Web SIG.',
    });

    setNama('');
    setFormError('');
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Left: Reference Dictionary Table + Add Form */}
      <div className="space-y-6 lg:col-span-7">
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="border-b border-slate-200 px-5 py-4">
            <h2 className="text-base font-bold text-slate-900">
              Kamus Acuan NPK Tanaman (mg/kg)
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-600">
              Nilai target pembanding untuk perangkat IoT ESP32 dan analisis Web
              SIG (bukan takaran kg/ha). Diselaraskan dengan panduan resmi
              Wildtech SIG &amp; Balai Penelitian Tanah.
            </p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <th className="px-4 py-3 font-semibold">Komoditas</th>
                  <th className="px-4 py-3 text-right font-semibold">
                    N (mg/kg)
                  </th>
                  <th className="px-4 py-3 text-right font-semibold">
                    P (mg/kg)
                  </th>
                  <th className="px-4 py-3 text-right font-semibold">
                    K (mg/kg)
                  </th>
                  <th className="px-4 py-3 text-right font-semibold">
                    Rentang pH
                  </th>
                  <th className="px-4 py-3 text-right font-semibold">
                    MDPL
                  </th>
                  <th className="px-4 py-3 text-right font-semibold">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {kamusList.map((crop) => (
                  <tr key={crop.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <span className="font-semibold text-slate-900">
                        {crop.nama}
                      </span>
                      {crop.catatan && (
                        <span className="mt-0.5 block text-[11px] text-slate-500">
                          {crop.catatan}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-mono-data font-semibold text-slate-900">
                      {crop.n}
                    </td>
                    <td className="px-4 py-3 text-right font-mono-data font-semibold text-slate-900">
                      {crop.p}
                    </td>
                    <td className="px-4 py-3 text-right font-mono-data font-semibold text-slate-900">
                      {crop.k}
                    </td>
                    <td className="px-4 py-3 text-right font-mono-data text-slate-700">
                      {crop.phMin.toFixed(1)}–{crop.phMax.toFixed(1)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono-data text-slate-600 whitespace-nowrap">
                      {crop.mdplMin}–{crop.mdplMax}m
                    </td>
                    <td className="px-4 py-3 text-right">
                      {!crop.isDefault ? (
                        <button
                          type="button"
                          onClick={() => onRemoveCrop(crop.id)}
                          aria-label={`Hapus ${crop.nama}`}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-red-600 hover:bg-red-50 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      ) : (
                        <span className="text-[11px] text-slate-400">
                          Bawaan
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Add Custom Crop */}
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="text-sm font-bold text-slate-900">
            Tambah Kamus Tanaman Baru
          </h3>
          <p className="mt-1 text-xs text-slate-500">
            Tambahkan acuan varietas lokal Wonosobo; otomatis dipakai saat
            menganalisis data Google Sheets dan kalkulator dosis.
          </p>

          <form
            onSubmit={handleSubmitCrop}
            className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-6"
          >
            <div className="col-span-2 sm:col-span-6">
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Nama Tanaman
              </label>
              <input
                type="text"
                value={nama}
                onChange={(e) => setNama(e.target.value)}
                placeholder="Contoh: Carica Dieng"
                className="h-10 w-full rounded-lg border border-slate-200 px-3 text-xs focus:border-emerald-700 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Target N (mg/kg)
              </label>
              <input
                type="number"
                value={targetN}
                onChange={(e) => setTargetN(e.target.value)}
                className="h-10 w-full rounded-lg border border-slate-200 px-3 font-mono-data text-xs focus:border-emerald-700 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Target P (mg/kg)
              </label>
              <input
                type="number"
                value={targetP}
                onChange={(e) => setTargetP(e.target.value)}
                className="h-10 w-full rounded-lg border border-slate-200 px-3 font-mono-data text-xs focus:border-emerald-700 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Target K (mg/kg)
              </label>
              <input
                type="number"
                value={targetK}
                onChange={(e) => setTargetK(e.target.value)}
                className="h-10 w-full rounded-lg border border-slate-200 px-3 font-mono-data text-xs focus:border-emerald-700 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-3">
              <label className="mb-1 block text-xs font-medium text-slate-700">
                pH Minimal
              </label>
              <input
                type="number"
                step="0.1"
                value={phMin}
                onChange={(e) => setPhMin(e.target.value)}
                className="h-10 w-full rounded-lg border border-slate-200 px-3 font-mono-data text-xs focus:border-emerald-700 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-3">
              <label className="mb-1 block text-xs font-medium text-slate-700">
                pH Maksimal
              </label>
              <input
                type="number"
                step="0.1"
                value={phMax}
                onChange={(e) => setPhMax(e.target.value)}
                className="h-10 w-full rounded-lg border border-slate-200 px-3 font-mono-data text-xs focus:border-emerald-700 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-3">
              <label className="mb-1 block text-xs font-medium text-slate-700">
                MDPL Minimal (m)
              </label>
              <input
                type="number"
                value={mdplMin}
                onChange={(e) => setMdplMin(e.target.value)}
                className="h-10 w-full rounded-lg border border-slate-200 px-3 font-mono-data text-xs focus:border-emerald-700 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-3">
              <label className="mb-1 block text-xs font-medium text-slate-700">
                MDPL Maksimal (m)
              </label>
              <input
                type="number"
                value={mdplMax}
                onChange={(e) => setMdplMax(e.target.value)}
                className="h-10 w-full rounded-lg border border-slate-200 px-3 font-mono-data text-xs focus:border-emerald-700 focus:outline-none"
              />
            </div>

            {formError && (
              <p className="col-span-2 text-xs font-medium text-red-600 sm:col-span-6">
                {formError}
              </p>
            )}

            <div className="col-span-2 sm:col-span-6">
              <button
                type="submit"
                className="inline-flex h-10 items-center gap-2 rounded-lg bg-emerald-900 px-4 text-xs font-semibold text-white transition-colors hover:bg-emerald-800 cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                Simpan ke Kamus Wildtech SIG
              </button>
            </div>
          </form>
        </section>
      </div>

      {/* Right: Interactive Fertilizer Dosage Calculator */}
      <div className="lg:col-span-5">
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between border-b border-slate-200 pb-4">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Kalkulator Rekomendasi Dosis Pupuk
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Simulasi rumus firmware ESP32 (Urea 1.5x · SP-36 2.0x · KCl 1.2x).
              </p>
            </div>
            <Calculator className="h-5 w-5 text-emerald-700" />
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3">
            <div className="col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Pilih Komoditas Acuan
              </label>
              <select
                value={calcCrop}
                onChange={(e) => setCalcCrop(e.target.value)}
                className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-900 focus:border-emerald-700 focus:outline-none cursor-pointer"
              >
                {kamusList.map((c) => (
                  <option key={c.id} value={c.nama}>
                    {c.nama} (N:{c.n} · P:{c.p} · K:{c.k})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Hasil Sensor N (mg/kg)
              </label>
              <input
                type="number"
                value={calcN}
                onChange={(e) => setCalcN(e.target.value)}
                className="h-10 w-full rounded-lg border border-slate-200 px-3 font-mono-data text-xs focus:border-emerald-700 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Hasil Sensor P (mg/kg)
              </label>
              <input
                type="number"
                value={calcP}
                onChange={(e) => setCalcP(e.target.value)}
                className="h-10 w-full rounded-lg border border-slate-200 px-3 font-mono-data text-xs focus:border-emerald-700 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Hasil Sensor K (mg/kg)
              </label>
              <input
                type="number"
                value={calcK}
                onChange={(e) => setCalcK(e.target.value)}
                className="h-10 w-full rounded-lg border border-slate-200 px-3 font-mono-data text-xs focus:border-emerald-700 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Hasil Sensor pH
              </label>
              <input
                type="number"
                step="0.1"
                value={calcPh}
                onChange={(e) => setCalcPh(e.target.value)}
                className="h-10 w-full rounded-lg border border-slate-200 px-3 font-mono-data text-xs focus:border-emerald-700 focus:outline-none"
              />
            </div>

            <div className="col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Estimasi Luas Lahan (m²)
              </label>
              <input
                type="number"
                min="1"
                value={luasM2}
                onChange={(e) => setLuasM2(e.target.value)}
                className="h-10 w-full rounded-lg border border-slate-200 px-3 font-mono-data text-xs focus:border-emerald-700 focus:outline-none"
              />
            </div>
          </div>

          {/* Calculation Output */}
          <div className="mt-5 space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-700">
                Status Analisis Lahan
              </span>
              <span
                className={`font-bold ${
                  calcResult.status === 'kritis'
                    ? 'text-red-700'
                    : calcResult.status === 'perhatian'
                      ? 'text-amber-700'
                      : 'text-emerald-700'
                }`}
              >
                {calcResult.statusLabel}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-lg border border-slate-200 bg-white p-2.5 text-center">
                <span className="block text-[11px] text-slate-500">Urea</span>
                <span className="mt-0.5 block font-mono-data text-sm font-bold text-slate-900">
                  {calcResult.ureaGram > 0 ? `+${calcResult.ureaGram} g` : 'Ideal'}
                </span>
                <span className="block font-mono-data text-[10px] text-slate-500">
                  ~{calcResult.areaKgUrea} kg
                </span>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-2.5 text-center">
                <span className="block text-[11px] text-slate-500">SP-36</span>
                <span className="mt-0.5 block font-mono-data text-sm font-bold text-slate-900">
                  {calcResult.sp36Gram > 0 ? `+${calcResult.sp36Gram} g` : 'Ideal'}
                </span>
                <span className="block font-mono-data text-[10px] text-slate-500">
                  ~{calcResult.areaKgSp36} kg
                </span>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-2.5 text-center">
                <span className="block text-[11px] text-slate-500">KCl</span>
                <span className="mt-0.5 block font-mono-data text-sm font-bold text-slate-900">
                  {calcResult.kclGram > 0 ? `+${calcResult.kclGram} g` : 'Ideal'}
                </span>
                <span className="block font-mono-data text-[10px] text-slate-500">
                  ~{calcResult.areaKgKcl} kg
                </span>
              </div>
            </div>

            <div className="border-t border-slate-200 pt-2.5 text-xs text-slate-700">
              <p className="font-semibold text-slate-900">
                Tindakan pH ({calcResult.phCondition}):
              </p>
              <p className="mt-0.5">{calcResult.phAction}</p>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
