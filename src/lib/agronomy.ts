export interface KamusTanaman {
  id: string;
  nama: string;
  n: number;
  p: number;
  k: number;
  phMin: number;
  phMax: number;
  mdplMin: number;
  mdplMax: number;
  tempMin: number;
  tempMax: number;
  moistMin: number;
  moistMax: number;
  isDefault?: boolean;
  catatan?: string;
}

export interface SoilMeasurement {
  rowIndex: number;
  idGrup: number;
  waktuUkur: string;
  waktuUpload: string;
  lat: number | null;
  lon: number | null;
  hasGps: boolean;
  n: number;
  p: number;
  k: number;
  ph: number;
  ec: number;
  temp: number;
  moist: number;
  tanamanRaw: string;
  tanaman: string;
  desa: string;
  kecamatan: string;
  kabupaten: string;
  inWonosobo: boolean;
}

export type SoilStatus = 'optimal' | 'perhatian' | 'kritis';

export interface SoilAnalysis {
  target: KamusTanaman;
  matchedCropExact: boolean;
  status: SoilStatus;
  statusLabel: string;
  ureaGram: number;
  sp36Gram: number;
  kclGram: number;
  nDeficit: number;
  pDeficit: number;
  kDeficit: number;
  phCondition: 'Asam' | 'Optimal' | 'Basa';
  phAction: string;
  summaryNotes: string[];
}

export const DEFAULT_KAMUS_NPK: KamusTanaman[] = [
  {
    id: 'singkong',
    nama: 'Singkong',
    n: 50,
    p: 30,
    k: 100,
    phMin: 5.5,
    phMax: 6.5,
    mdplMin: 100,
    mdplMax: 1100,
    tempMin: 22,
    tempMax: 32,
    moistMin: 30,
    moistMax: 70,
    isDefault: true,
    catatan: 'Acuan bawaan perangkat ESP32 Wildantech (FAO Save and Grow: Cassava).',
  },
  {
    id: 'padi',
    nama: 'Padi',
    n: 60,
    p: 25,
    k: 80,
    phMin: 5.5,
    phMax: 6.5,
    mdplMin: 0,
    mdplMax: 1200,
    tempMin: 22,
    tempMax: 32,
    moistMin: 55,
    moistMax: 90,
    isDefault: true,
    catatan: 'Target kesuburan lahan sawah dan tadah hujan.',
  },
  {
    id: 'jagung',
    nama: 'Jagung',
    n: 60,
    p: 30,
    k: 90,
    phMin: 5.5,
    phMax: 6.5,
    mdplMin: 100,
    mdplMax: 1300,
    tempMin: 20,
    tempMax: 30,
    moistMin: 35,
    moistMax: 70,
    isDefault: true,
    catatan: 'Target lahan tegalan dan lereng dataran menengah.',
  },
  {
    id: 'kedelai',
    nama: 'Kedelai',
    n: 45,
    p: 25,
    k: 80,
    phMin: 5.5,
    phMax: 6.5,
    mdplMin: 50,
    mdplMax: 900,
    tempMin: 22,
    tempMax: 30,
    moistMin: 40,
    moistMax: 70,
    isDefault: true,
    catatan: 'Kebutuhan N lebih rendah karena fiksasi bintil akar.',
  },
  {
    id: 'cabai',
    nama: 'Cabai',
    n: 70,
    p: 35,
    k: 120,
    phMin: 5.5,
    phMax: 6.8,
    mdplMin: 200,
    mdplMax: 1400,
    tempMin: 18,
    tempMax: 29,
    moistMin: 45,
    moistMax: 75,
    isDefault: true,
    catatan: 'Hortikultura kebutuhan Kalium tinggi untuk fase pembuahan.',
  },
  {
    id: 'tomat',
    nama: 'Tomat',
    n: 70,
    p: 35,
    k: 120,
    phMin: 5.5,
    phMax: 6.8,
    mdplMin: 400,
    mdplMax: 1600,
    tempMin: 18,
    tempMax: 27,
    moistMin: 45,
    moistMax: 75,
    isDefault: true,
    catatan: 'Hortikultura dataran menengah-tinggi Wonosobo.',
  },
  {
    id: 'kentang',
    nama: 'Kentang',
    n: 80,
    p: 40,
    k: 140,
    phMin: 5.0,
    phMax: 6.2,
    mdplMin: 1000,
    mdplMax: 2300,
    tempMin: 14,
    tempMax: 23,
    moistMin: 50,
    moistMax: 80,
    isDefault: true,
    catatan: 'Komoditas utama dataran tinggi Dieng / Kejajar.',
  },
  {
    id: 'kubis',
    nama: 'Kubis',
    n: 80,
    p: 35,
    k: 130,
    phMin: 6.0,
    phMax: 6.8,
    mdplMin: 800,
    mdplMax: 2100,
    tempMin: 15,
    tempMax: 24,
    moistMin: 50,
    moistMax: 80,
    isDefault: true,
    catatan: 'Sayuran daun dataran tinggi; sensitif terhadap pH terlalu asam.',
  },
  {
    id: 'kopi-arabika',
    nama: 'Kopi Arabika',
    n: 75,
    p: 30,
    k: 110,
    phMin: 5.0,
    phMax: 6.0,
    mdplMin: 900,
    mdplMax: 2000,
    tempMin: 15,
    tempMax: 24,
    moistMin: 45,
    moistMax: 75,
    isDefault: true,
    catatan: 'Tanaman perkebunan dataran tinggi toleran tanah agak masam.',
  },
  {
    id: 'carica',
    nama: 'Carica Dieng',
    n: 65,
    p: 35,
    k: 120,
    phMin: 5.2,
    phMax: 6.5,
    mdplMin: 1300,
    mdplMax: 2400,
    tempMin: 13,
    tempMax: 22,
    moistMin: 45,
    moistMax: 80,
    isDefault: true,
    catatan: 'Komoditas khas dataran tinggi Dieng Wonosobo.',
  },
];

export function normalizeCropName(raw: string | undefined | null): string {
  const cleaned = (raw ?? '').trim().toLowerCase();
  if (!cleaned) return 'Singkong';

  const aliasMap: Record<string, string> = {
    singkong: 'Singkong',
    ketela: 'Singkong',
    padi: 'Padi',
    jagung: 'Jagung',
    kedelai: 'Kedelai',
    cabai: 'Cabai',
    cabe: 'Cabai',
    tomat: 'Tomat',
    tomay: 'Tomat',
    kentang: 'Kentang',
    kubis: 'Kubis',
    kol: 'Kubis',
    kopiarabika: 'Kopi Arabika',
    'kopi arabika': 'Kopi Arabika',
    kopi: 'Kopi Arabika',
    carica: 'Carica Dieng',
    test: 'Uji Coba',
  };

  if (aliasMap[cleaned]) return aliasMap[cleaned];

  return cleaned
    .split(/\s+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

export function findTargetCrop(
  cropName: string,
  kamusList: KamusTanaman[] = DEFAULT_KAMUS_NPK
): {target: KamusTanaman; exact: boolean} {
  const normalized = normalizeCropName(cropName).toLowerCase();
  const matched = kamusList.find(
    (item) => item.nama.toLowerCase() === normalized
  );
  if (matched) {
    return {target: matched, exact: true};
  }
  return {
    target: kamusList[0] ?? DEFAULT_KAMUS_NPK[0],
    exact: false,
  };
}

export function analyzeSoilMeasurement(
  reading: {
    n: number;
    p: number;
    k: number;
    ph: number;
    tanaman: string;
  },
  kamusList: KamusTanaman[] = DEFAULT_KAMUS_NPK
): SoilAnalysis {
  const {target, exact} = findTargetCrop(reading.tanaman, kamusList);

  const nDeficit = Math.max(0, target.n - reading.n);
  const pDeficit = Math.max(0, target.p - reading.p);
  const kDeficit = Math.max(0, target.k - reading.k);

  // Formula langsung dari firmware ESP32 (DisplayCekTanah.h)
  const ureaGram = nDeficit > 0 ? Math.round(nDeficit * 1.5) : 0;
  const sp36Gram = pDeficit > 0 ? Math.round(pDeficit * 2.0) : 0;
  const kclGram = kDeficit > 0 ? Math.round(kDeficit * 1.2) : 0;

  let phCondition: 'Asam' | 'Optimal' | 'Basa' = 'Optimal';
  let phAction = 'pH berada pada rentang optimal untuk komoditas ini.';
  if (reading.ph < target.phMin) {
    phCondition = 'Asam';
    phAction = `Tanah asam (< ${target.phMin.toFixed(1)}). Butuh intervensi Kapur Dolomit.`;
  } else if (reading.ph > target.phMax) {
    phCondition = 'Basa';
    phAction = `Tanah basa (> ${target.phMax.toFixed(1)}). Butuh aplikasi Belerang / Sulfur.`;
  }

  const allNpkZero = reading.n <= 0 && reading.p <= 0 && reading.k <= 0;
  const severeDeficit =
    allNpkZero ||
    reading.n < target.n * 0.4 ||
    reading.ph < 4.5 ||
    reading.ph > 8.2;

  const hasAnyDeficit =
    nDeficit > 0 || pDeficit > 0 || kDeficit > 0 || phCondition !== 'Optimal';

  let status: SoilStatus = 'optimal';
  let statusLabel = 'Optimal';

  if (severeDeficit) {
    status = 'kritis';
    statusLabel = 'Kritis (Prioritas Tinggi)';
  } else if (hasAnyDeficit) {
    status = 'perhatian';
    statusLabel = 'Perlu Perhatian';
  }

  const summaryNotes: string[] = [];
  if (allNpkZero) {
    summaryNotes.push(
      'Pembacaan N, P, K terbaca 0 mg/kg (indikasi defisiensi sangat berat atau probe belum menancap sempurna).'
    );
  }
  if (ureaGram > 0) {
    summaryNotes.push(
      `Defisit Nitrogen ${nDeficit.toFixed(0)} mg/kg: tambah +${ureaGram} g Urea per titik acuan.`
    );
  }
  if (sp36Gram > 0) {
    summaryNotes.push(
      `Defisit Fosfor ${pDeficit.toFixed(0)} mg/kg: tambah +${sp36Gram} g SP-36 per titik acuan.`
    );
  }
  if (kclGram > 0) {
    summaryNotes.push(
      `Defisit Kalium ${kDeficit.toFixed(0)} mg/kg: tambah +${kclGram} g KCl per titik acuan.`
    );
  }
  if (phCondition !== 'Optimal') {
    summaryNotes.push(phAction);
  }
  if (summaryNotes.length === 0) {
    summaryNotes.push(
      `Kandungan N, P, K dan pH telah memenuhi target acuan ${target.nama}.`
    );
  }

  return {
    target,
    matchedCropExact: exact,
    status,
    statusLabel,
    ureaGram,
    sp36Gram,
    kclGram,
    nDeficit,
    pDeficit,
    kDeficit,
    phCondition,
    phAction,
    summaryNotes,
  };
}

export function cleanMeasurementTime(
  rawTime: string,
  fallbackUpload: string
): string {
  const trimmed = (rawTime ?? '').trim();
  if (
    !trimmed ||
    trimmed.startsWith('2000-00-00') ||
    trimmed.startsWith('2000-00-01')
  ) {
    return fallbackUpload
      ? `${fallbackUpload} (Waktu Upload)`
      : 'Belum terkunci GPS';
  }
  return trimmed;
}

// ============================================================================
// PENCOCOKAN TANAMAN PALING COCOK (NPK + pH + SUHU + KELEMBAPAN + MDPL)
// ============================================================================

export interface CropSuitabilityResult {
  crop: KamusTanaman;
  score: number; // 0 - 100
  tier: 'Sangat Cocok' | 'Cocok dengan Perlakuan' | 'Kurang Cocok';
  limitingFactors: string[];
  positiveNotes: string[];
}

export function recommendSuitableCrops(
  soil: {
    n: number;
    p: number;
    k: number;
    ph: number;
    temp: number;
    moist: number;
    mdpl?: number | null;
  },
  kamusList: KamusTanaman[] = DEFAULT_KAMUS_NPK
): CropSuitabilityResult[] {
  return kamusList
    .map((crop) => {
      const limitingFactors: string[] = [];
      const positiveNotes: string[] = [];

      // 1. Skor pH (bobot 30)
      let phScore = 30;
      if (soil.ph < crop.phMin) {
        const diff = crop.phMin - soil.ph;
        phScore = Math.max(0, 30 - diff * 18);
        limitingFactors.push(
          `pH terlalu asam (${soil.ph.toFixed(1)}, ideal ${crop.phMin}–${crop.phMax})`
        );
      } else if (soil.ph > crop.phMax) {
        const diff = soil.ph - crop.phMax;
        phScore = Math.max(0, 30 - diff * 18);
        limitingFactors.push(
          `pH terlalu basa (${soil.ph.toFixed(1)}, ideal ${crop.phMin}–${crop.phMax})`
        );
      } else {
        positiveNotes.push(`pH ${soil.ph.toFixed(1)} sesuai rentang ideal`);
      }

      // 2. Skor N, P, K (bobot 35)
      const nRatio = crop.n > 0 ? Math.min(1, soil.n / crop.n) : 1;
      const pRatio = crop.p > 0 ? Math.min(1, soil.p / crop.p) : 1;
      const kRatio = crop.k > 0 ? Math.min(1, soil.k / crop.k) : 1;
      const npkScore = ((nRatio + pRatio + kRatio) / 3) * 35;

      if (nRatio < 0.7) limitingFactors.push('Nitrogen perlu ditambah');
      if (pRatio < 0.7) limitingFactors.push('Fosfor perlu ditambah');
      if (kRatio < 0.7) limitingFactors.push('Kalium perlu ditambah');
      if (nRatio >= 0.85 && pRatio >= 0.85 && kRatio >= 0.85) {
        positiveNotes.push('Ketersediaan hara NPK alami sudah memadai');
      }

      // 3. Skor Ketinggian MDPL (bobot 20)
      let mdplScore = 15;
      if (typeof soil.mdpl === 'number' && Number.isFinite(soil.mdpl)) {
        if (soil.mdpl >= crop.mdplMin && soil.mdpl <= crop.mdplMax) {
          mdplScore = 20;
          positiveNotes.push(
            `Ketinggian ${Math.round(soil.mdpl)} MDPL cocok (${crop.mdplMin}–${crop.mdplMax} m)`
          );
        } else {
          const dist =
            soil.mdpl < crop.mdplMin
              ? crop.mdplMin - soil.mdpl
              : soil.mdpl - crop.mdplMax;
          mdplScore = Math.max(0, 20 - (dist / 400) * 14);
          limitingFactors.push(
            `Elevasi ${Math.round(soil.mdpl)} MDPL di luar rentang ideal (${crop.mdplMin}–${crop.mdplMax} MDPL)`
          );
        }
      }

      // 4. Skor Kelembapan & Suhu (bobot 15)
      let climateScore = 15;
      if (soil.temp > 0) {
        if (soil.temp < crop.tempMin || soil.temp > crop.tempMax) {
          climateScore -= 5;
          limitingFactors.push(
            `Suhu tanah ${soil.temp.toFixed(1)}°C (ideal ${crop.tempMin}–${crop.tempMax}°C)`
          );
        }
      }
      if (soil.moist > 0) {
        if (soil.moist < crop.moistMin || soil.moist > crop.moistMax) {
          climateScore -= 5;
          limitingFactors.push(
            `Kelembapan ${soil.moist.toFixed(0)}% (ideal ${crop.moistMin}–${crop.moistMax}%)`
          );
        }
      }

      const totalScore = Math.round(
        Math.max(0, Math.min(100, phScore + npkScore + mdplScore + climateScore))
      );

      const tier: CropSuitabilityResult['tier'] =
        totalScore >= 75
          ? 'Sangat Cocok'
          : totalScore >= 50
            ? 'Cocok dengan Perlakuan'
            : 'Kurang Cocok';

      return {
        crop,
        score: totalScore,
        tier,
        limitingFactors,
        positiveNotes,
      };
    })
    .sort((a, b) => b.score - a.score);
}

// ============================================================================
// KALKULATOR RACIKAN PUPUK SESUAI STOK YANG DIMILIKI PETANI
// ============================================================================

export type FertilizerId =
  | 'urea'
  | 'za'
  | 'sp36'
  | 'kcl'
  | 'phonska'
  | 'mutiara'
  | 'kompos'
  | 'dolomit'
  | 'belerang';

export interface FertilizerProduct {
  id: FertilizerId;
  nama: string;
  kandungan: string;
  nPct: number;
  pPct: number;
  kPct: number;
  isPhAdjuster?: 'acid' | 'alkaline';
  catatan: string;
}

export const FERTILIZER_CATALOG: FertilizerProduct[] = [
  {
    id: 'phonska',
    nama: 'NPK Phonska (15-15-15)',
    kandungan: '15% N · 15% P₂O₅ · 15% K₂O',
    nPct: 0.15,
    pPct: 0.15,
    kPct: 0.15,
    catatan: 'Pupuk majemuk subsidi seimbang untuk pupuk dasar maupun susulan.',
  },
  {
    id: 'mutiara',
    nama: 'NPK Mutiara (16-16-16)',
    kandungan: '16% N · 16% P₂O₅ · 16% K₂O',
    nPct: 0.16,
    pPct: 0.16,
    kPct: 0.16,
    catatan: 'Pupuk majemuk cepat larut, cocok untuk hortikultura.',
  },
  {
    id: 'urea',
    nama: 'Urea (46% N)',
    kandungan: '46% Nitrogen',
    nPct: 0.46,
    pPct: 0,
    kPct: 0,
    catatan: 'Sumber Nitrogen konsentrasi tinggi untuk pertumbuhan daun/batang.',
  },
  {
    id: 'za',
    nama: 'ZA / Amonium Sulfat',
    kandungan: '21% N · 24% Sulfur',
    nPct: 0.21,
    pPct: 0,
    kPct: 0,
    catatan: 'Baik untuk tanah netral-basa; hindari berlebih pada tanah terlalu asam.',
  },
  {
    id: 'sp36',
    nama: 'SP-36 / Fosfat',
    kandungan: '36% P₂O₅',
    nPct: 0,
    pPct: 0.36,
    kPct: 0,
    catatan: 'Diberikan sebagai pupuk dasar untuk merangsang perakaran.',
  },
  {
    id: 'kcl',
    nama: 'KCl / MOP (60% K₂O)',
    kandungan: '60% Kalium',
    nPct: 0,
    pPct: 0,
    kPct: 0.6,
    catatan: 'Memperkuat batang, umbi, dan kualitas buah.',
  },
  {
    id: 'kompos',
    nama: 'Pupuk Kandang / Kompos',
    kandungan: '~1.5% N · 1% P · 1.5% K + Bahan Organik',
    nPct: 0.015,
    pPct: 0.01,
    kPct: 0.015,
    catatan: 'Memperbaiki struktur tanah, daya ikat air, dan mikroba tanah.',
  },
  {
    id: 'dolomit',
    nama: 'Kapur Pertanian / Dolomit',
    kandungan: 'CaMg(CO₃)₂ · Menaikkan pH',
    nPct: 0,
    pPct: 0,
    kPct: 0,
    isPhAdjuster: 'acid',
    catatan: 'Ditabur 2–3 minggu sebelum pupuk kimia untuk menetralkan tanah asam.',
  },
  {
    id: 'belerang',
    nama: 'Belerang / Sulfur Pertanian',
    kandungan: '99% S · Menurunkan pH',
    nPct: 0,
    pPct: 0,
    kPct: 0,
    isPhAdjuster: 'alkaline',
    catatan: 'Digunakan bila pH tanah terlalu basa di atas rentang ideal tanaman.',
  },
];

export interface FertilizerMixLine {
  product: FertilizerProduct;
  kgTotal: number;
  gramPerM2: number;
  estimasiEmber: number; // ~4 kg per ember cat 5kg
  waktuAplikasi: string;
}

export interface CustomFertilizerMixResult {
  areaM2: number;
  lines: FertilizerMixLine[];
  unmetWarnings: string[];
  targetCrop: KamusTanaman;
  nNeedKg: number;
  pNeedKg: number;
  kNeedKg: number;
}

/**
 * Menghitung racikan pupuk pasti (kg total & gram/m2) sesuai daftar pupuk yang dimiliki petani.
 * Konversi praktis dari defisit pembacaan sensor (mg/kg lapisan olah ~20 cm / 2.000 ton tanah/ha = 0.2 kg unsur per mg/kg per ha,
 * disesuaikan dengan faktor serapan dan kalibrasi alat Wildantech).
 */
export function calculateCustomFertilizerMix(params: {
  soil: {n: number; p: number; k: number; ph: number};
  targetCrop: KamusTanaman;
  areaM2: number;
  ownedFertilizerIds: FertilizerId[];
}): CustomFertilizerMixResult {
  const {soil, targetCrop, ownedFertilizerIds} = params;
  const areaM2 = Math.max(10, params.areaM2);
  const haRatio = areaM2 / 10_000;

  // Kebutuhan unsur murni (kg untuk luas petak) — selaras dengan faktor kalibrasi ESP32
  // Pada 10.000 m2 (1 ha), setiap defisit 1 mg/kg ~ 0.69 kg N / 0.72 kg P2O5 / 0.72 kg K2O efektif
  const nDef = Math.max(0, targetCrop.n - soil.n);
  const pDef = Math.max(0, targetCrop.p - soil.p);
  const kDef = Math.max(0, targetCrop.k - soil.k);

  let remN = Number((nDef * 0.69 * haRatio).toFixed(2));
  let remP = Number((pDef * 0.72 * haRatio).toFixed(2));
  let remK = Number((kDef * 0.72 * haRatio).toFixed(2));

  const nNeedKg = remN;
  const pNeedKg = remP;
  const kNeedKg = remK;

  const owned = new Set(ownedFertilizerIds);
  const lines: FertilizerMixLine[] = [];
  const unmetWarnings: string[] = [];

  const addLine = (
    id: FertilizerId,
    kg: number,
    waktuAplikasi: string
  ) => {
    const product = FERTILIZER_CATALOG.find((f) => f.id === id);
    if (!product || kg <= 0.05) return;
    const roundedKg = Number(kg.toFixed(1));
    lines.push({
      product,
      kgTotal: roundedKg,
      gramPerM2: Math.round((roundedKg * 1000) / areaM2),
      estimasiEmber: Number((roundedKg / 4).toFixed(1)),
      waktuAplikasi,
    });
  };

  // 1. Pengapuran / pH dulu bila tanah asam atau basa
  if (soil.ph < targetCrop.phMin) {
    const phGap = targetCrop.phMin - soil.ph;
    // Kebutuhan praktis dolomit: ~1.5 ton/ha per kenaikan 1.0 pH (0.15 kg/m2 per 1.0 pH)
    const dolomitKg = phGap * 0.15 * areaM2;
    if (owned.has('dolomit')) {
      addLine(
        'dolomit',
        dolomitKg,
        'Olah tanah (14–21 hari sebelum tanam & sebelum pupuk kimia)'
      );
    } else {
      unmetWarnings.push(
        `Tanah asam (pH ${soil.ph.toFixed(1)} < ${targetCrop.phMin}). Disarankan menambah ±${dolomitKg.toFixed(1)} kg Kapur Dolomit agar pupuk NPK dapat terserap optimal.`
      );
    }
  } else if (soil.ph > targetCrop.phMax) {
    const phGap = soil.ph - targetCrop.phMax;
    const sulfurKg = phGap * 0.04 * areaM2;
    if (owned.has('belerang')) {
      addLine(
        'belerang',
        sulfurKg,
        'Olah tanah (14 hari sebelum tanam, campur merata)'
      );
    } else {
      unmetWarnings.push(
        `Tanah basa (pH ${soil.ph.toFixed(1)} > ${targetCrop.phMax}). Disarankan menambah ±${sulfurKg.toFixed(1)} kg Belerang pertanian.`
      );
    }
  }

  // 2. Pupuk Kandang / Kompos (dosis pembenah dasar 0.5 kg/m2 = 5 ton/ha jika dimiliki)
  if (owned.has('kompos')) {
    const komposKg = 0.5 * areaM2;
    addLine('kompos', komposKg, 'Pupuk dasar saat olah tanah / lubang tanam');
    // Kontribusi hara tersedia musim pertama (~35% terlarut cepat)
    remN = Math.max(0, remN - komposKg * 0.015 * 0.35);
    remP = Math.max(0, remP - komposKg * 0.01 * 0.35);
    remK = Math.max(0, remK - komposKg * 0.015 * 0.35);
  }

  // 3. Pupuk Majemuk NPK (Mutiara atau Phonska) jika dimiliki
  const npkChoice: FertilizerId | null = owned.has('mutiara')
    ? 'mutiara'
    : owned.has('phonska')
      ? 'phonska'
      : null;

  if (npkChoice && (remN > 0 || remP > 0 || remK > 0)) {
    const prod = FERTILIZER_CATALOG.find((f) => f.id === npkChoice)!;
    // Pakai komponen defisit terkecil yang positif sebagai patokan agar tidak overdosis unsur lain
    const activeNeeds = [
      remN > 0 ? remN / prod.nPct : Infinity,
      remP > 0 ? remP / prod.pPct : Infinity,
      remK > 0 ? remK / prod.kPct : Infinity,
    ];
    let npkKg = Math.min(...activeNeeds);

    // Jika salah satu pupuk tunggal tidak dimiliki, izinkan NPK menutup lebih banyak
    const hasSingleN = owned.has('urea') || owned.has('za');
    const hasSingleP = owned.has('sp36');
    const hasSingleK = owned.has('kcl');

    if (!hasSingleN && !hasSingleP && !hasSingleK) {
      const finiteNeeds = [
        remN / prod.nPct,
        remP / prod.pPct,
        remK / prod.kPct,
      ].filter((v) => v > 0);
      npkKg =
        finiteNeeds.length > 0
          ? finiteNeeds.reduce((a, b) => a + b, 0) / finiteNeeds.length
          : 0;
    }

    if (Number.isFinite(npkKg) && npkKg > 0.05) {
      addLine(
        npkChoice,
        npkKg,
        '50% saat tanam (pupuk dasar), 50% susulan umur 3–4 minggu'
      );
      remN = Math.max(0, remN - npkKg * prod.nPct);
      remP = Math.max(0, remP - npkKg * prod.pPct);
      remK = Math.max(0, remK - npkKg * prod.kPct);
    }
  }

  // 4. Penutup sisa Nitrogen (Urea atau ZA)
  if (remN > 0.05) {
    if (owned.has('urea')) {
      const kgUrea = remN / 0.46;
      addLine('urea', kgUrea, 'Pupuk susulan (2–3 kali tabur, umur 14 & 35 HST)');
      remN = 0;
    } else if (owned.has('za')) {
      const kgZa = remN / 0.21;
      addLine('za', kgZa, 'Pupuk susulan bertahap (umur 14 & 35 HST)');
      remN = 0;
    } else {
      unmetWarnings.push(
        `Masih ada kekurangan Nitrogen murni ±${remN.toFixed(1)} kg (belum ada stok Urea/ZA/NPK yang mencukupi).`
      );
    }
  }

  // 5. Penutup sisa Fosfor (SP-36)
  if (remP > 0.05) {
    if (owned.has('sp36')) {
      const kgSp36 = remP / 0.36;
      addLine('sp36', kgSp36, 'Pupuk dasar seluruhnya saat tanam / olah tanah');
      remP = 0;
    } else {
      unmetWarnings.push(
        `Masih ada kekurangan Fosfor (P₂O₅) ±${remP.toFixed(1)} kg (pertimbangkan menambah SP-36 atau NPK).`
      );
    }
  }

  // 6. Penutup sisa Kalium (KCl)
  if (remK > 0.05) {
    if (owned.has('kcl')) {
      const kgKcl = remK / 0.6;
      addLine('kcl', kgKcl, '50% pupuk dasar, 50% susulan menjelang pembungaan/umbi');
      remK = 0;
    } else {
      unmetWarnings.push(
        `Masih ada kekurangan Kalium (K₂O) ±${remK.toFixed(1)} kg (pertimbangkan menambah KCl/MOP atau abu sekam).`
      );
    }
  }

  return {
    areaM2,
    lines,
    unmetWarnings,
    targetCrop,
    nNeedKg,
    pNeedKg,
    kNeedKg,
  };
}
