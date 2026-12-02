import {type KamusTanaman} from './agronomy';

export interface ParcelSamplePoint {
  id: string;
  lat: number;
  lon: number;
  n: number;
  p: number;
  k: number;
  ph: number;
  ec: number;
  temp: number;
  moist: number;
  recordedAt: string;
  source: 'ble' | 'manual' | 'sheet';
}

export interface ParcelPhoto {
  id: string;
  parcelId: string;
  uid?: string;
  caption: string;
  dataUrl: string;
  takenAt: string;
  lat?: number;
  lon?: number;
  isShared?: boolean;
}

export interface LandParcel {
  id: string;
  name: string;
  owner?: string;
  targetCrop?: string;
  coordinates: [number, number][]; // [lat, lon]
  samples: ParcelSamplePoint[];
  elevationMdpl?: number | null;
  createdAt: string;
  source: 'drawn' | 'auto_points' | 'imported' | 'gps_walk';
  syncedToSheet?: boolean;
  uid?: string;
  isShared?: boolean;
  photoCount?: number;
  syncedToCloud?: boolean;
}

export type HeatmapMetric = 'fertility' | 'n' | 'p' | 'k' | 'ph' | 'moist';

const PARCELS_STORAGE_KEY = 'wildantech_land_parcels_v2';
const LEGACY_PARCELS_KEY = 'wildantech_land_parcels_v1';
const PARCEL_PHOTOS_STORAGE_KEY = 'wildantech_parcel_photos_v1';

export function loadLandParcels(): LandParcel[] {
  try {
    const raw =
      localStorage.getItem(PARCELS_STORAGE_KEY) ??
      localStorage.getItem(LEGACY_PARCELS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((p) => ({
      ...p,
      samples: Array.isArray(p.samples) ? p.samples : [],
    })) as LandParcel[];
  } catch {
    return [];
  }
}

export function saveLandParcels(parcels: LandParcel[]): void {
  try {
    localStorage.setItem(PARCELS_STORAGE_KEY, JSON.stringify(parcels));
  } catch {
    // Ignore quota errors
  }
}

export function loadLocalParcelPhotos(parcelId: string): ParcelPhoto[] {
  try {
    const raw = localStorage.getItem(PARCEL_PHOTOS_STORAGE_KEY);
    if (!raw) return [];
    const map = JSON.parse(raw) as Record<string, ParcelPhoto[]>;
    const list = map?.[parcelId];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function saveLocalParcelPhotos(
  parcelId: string,
  photos: ParcelPhoto[]
): void {
  try {
    const raw = localStorage.getItem(PARCEL_PHOTOS_STORAGE_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, ParcelPhoto[]>) : {};
    map[parcelId] = photos.slice(0, 12);
    localStorage.setItem(PARCEL_PHOTOS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore localStorage quota overflow
  }
}

export function haversineMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export async function compressImageToDataUrl(
  file: File,
  maxDimension = 800,
  maxDataUrlChars = 185000
): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Gagal membaca file gambar.'));
      image.src = objectUrl;
    });

    const scale = Math.min(1, maxDimension / Math.max(img.width, img.height, 1));
    let width = Math.max(1, Math.round(img.width * scale));
    let height = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas tidak tersedia untuk kompresi gambar.');
    }

    let quality = 0.72;
    let dataUrl = '';

    for (let attempt = 0; attempt < 5; attempt++) {
      canvas.width = width;
      canvas.height = height;
      ctx.clearRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);
      dataUrl = canvas.toDataURL('image/jpeg', quality);
      if (dataUrl.length <= maxDataUrlChars) {
        return dataUrl;
      }
      quality = Math.max(0.38, quality - 0.12);
      if (attempt >= 2) {
        width = Math.max(320, Math.round(width * 0.8));
        height = Math.max(240, Math.round(height * 0.8));
      }
    }

    if (dataUrl.length > 218000) {
      throw new Error('Ukuran foto masih terlalu besar setelah kompresi.');
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function pointInLatLngPolygon(
  lat: number,
  lon: number,
  polygon: [number, number][]
): boolean {
  if (polygon.length < 3) return false;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i][1]; // lon
    const yi = polygon[i][0]; // lat
    const xj = polygon[j][1];
    const yj = polygon[j][0];

    const intersect =
      yi > lat !== yj > lat &&
      lon < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-15) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function computeParcelAreaM2(coords: [number, number][]): number {
  if (coords.length < 3) return 0;
  const meanLatRad =
    (coords.reduce((sum, c) => sum + c[0], 0) / coords.length) *
    (Math.PI / 180);
  const metersPerDegLat = 111132.92;
  const metersPerDegLon = 111412.84 * Math.cos(meanLatRad);

  let area = 0;
  for (let i = 0, j = coords.length - 1; i < coords.length; j = i++) {
    const x1 = coords[j][1] * metersPerDegLon;
    const y1 = coords[j][0] * metersPerDegLat;
    const x2 = coords[i][1] * metersPerDegLon;
    const y2 = coords[i][0] * metersPerDegLat;
    area += x1 * y2 - x2 * y1;
  }
  return Math.abs(area) / 2;
}

export type AreaUnit = 'm2' | 'ubin' | 'ha';

export function formatParcelArea(
  areaM2: number,
  preferredUnit: AreaUnit = 'm2'
): string {
  if (areaM2 <= 0) return '-';
  if (preferredUnit === 'ubin') {
    const ubin = areaM2 / 14;
    return `${ubin.toFixed(1)} ubin (${Math.round(areaM2).toLocaleString('id-ID')} m²)`;
  }
  if (preferredUnit === 'ha' || areaM2 >= 10_000) {
    return `${(areaM2 / 10_000).toFixed(2)} ha (${Math.round(areaM2).toLocaleString('id-ID')} m²)`;
  }
  return `${Math.round(areaM2).toLocaleString('id-ID')} m²`;
}

/**
 * Membentuk batas poligon otomatis dari titik-titik tancap probe (Convex Hull + buffer meter)
 * agar semua titik sampel berada rapi di dalam petak lahan.
 */
export function computeConvexHullWithBuffer(
  points: [number, number][],
  bufferMeters = 7
): [number, number][] {
  if (points.length === 0) return [];

  const meanLat = points.reduce((s, p) => s + p[0], 0) / points.length;
  const mPerLat = 111132.92;
  const mPerLon = 111412.84 * Math.cos((meanLat * Math.PI) / 180);

  if (points.length === 1) {
    const [lat, lon] = points[0];
    const dLat = bufferMeters / mPerLat;
    const dLon = bufferMeters / mPerLon;
    return [
      [lat - dLat, lon - dLon],
      [lat - dLat, lon + dLon],
      [lat + dLat, lon + dLon],
      [lat + dLat, lon - dLon],
    ];
  }

  if (points.length === 2) {
    const [a, b] = points;
    const dx = (b[1] - a[1]) * mPerLon;
    const dy = (b[0] - a[0]) * mPerLat;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    const px = -uy;
    const py = ux;
    const ext = bufferMeters;
    const makePt = (lat: number, lon: number, mx: number, my: number): [number, number] => [
      lat + my / mPerLat,
      lon + mx / mPerLon,
    ];
    return [
      makePt(a[0], a[1], -ux * ext + px * ext, -uy * ext + py * ext),
      makePt(b[0], b[1], ux * ext + px * ext, uy * ext + py * ext),
      makePt(b[0], b[1], ux * ext - px * ext, uy * ext - py * ext),
      makePt(a[0], a[1], -ux * ext - px * ext, -uy * ext - py * ext),
    ];
  }

  // Andrew's monotone chain convex hull in (lon, lat)
  const sorted = points
    .slice()
    .sort((p1, p2) => (p1[1] !== p2[1] ? p1[1] - p2[1] : p1[0] - p2[0]));

  const cross = (
    o: [number, number],
    a: [number, number],
    b: [number, number]
  ) => (a[1] - o[1]) * (b[0] - o[0]) - (a[0] - o[0]) * (b[1] - o[1]);

  const lower: [number, number][] = [];
  for (const p of sorted) {
    while (
      lower.length >= 2 &&
      cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0
    ) {
      lower.pop();
    }
    lower.push(p);
  }

  const upper: [number, number][] = [];
  for (let i = sorted.length - 1; i >= 0; i--) {
    const p = sorted[i];
    while (
      upper.length >= 2 &&
      cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0
    ) {
      upper.pop();
    }
    upper.push(p);
  }

  lower.pop();
  upper.pop();
  const hull = lower.concat(upper);

  if (hull.length < 3) {
    return computeConvexHullWithBuffer(points.slice(0, 2), bufferMeters);
  }

  // Expand radially outward from centroid by bufferMeters
  const cLat = hull.reduce((s, p) => s + p[0], 0) / hull.length;
  const cLon = hull.reduce((s, p) => s + p[1], 0) / hull.length;

  return hull.map(([lat, lon]) => {
    const dx = (lon - cLon) * mPerLon;
    const dy = (lat - cLat) * mPerLat;
    const dist = Math.hypot(dx, dy) || 1;
    const newDx = dx + (dx / dist) * bufferMeters;
    const newDy = dy + (dy / dist) * bufferMeters;
    return [cLat + newDy / mPerLat, cLon + newDx / mPerLon] as [number, number];
  });
}

// ============================================================================
// INTERPOLASI SPASIAL IDW (INVERSE DISTANCE WEIGHTING) DI DALAM PETAK
// ============================================================================

export function extractMetricScore(
  pt: {n: number; p: number; k: number; ph: number; moist: number},
  metric: HeatmapMetric,
  targetCrop?: KamusTanaman
): number {
  if (metric === 'n') return pt.n;
  if (metric === 'p') return pt.p;
  if (metric === 'k') return pt.k;
  if (metric === 'ph') return pt.ph;
  if (metric === 'moist') return pt.moist;

  // 'fertility': normalized 0..100 score against target crop
  const tN = targetCrop?.n ?? 50;
  const tP = targetCrop?.p ?? 30;
  const tK = targetCrop?.k ?? 100;
  const phMin = targetCrop?.phMin ?? 5.5;
  const phMax = targetCrop?.phMax ?? 6.5;

  const nScore = Math.min(1, pt.n / Math.max(1, tN));
  const pScore = Math.min(1, pt.p / Math.max(1, tP));
  const kScore = Math.min(1, pt.k / Math.max(1, tK));
  let phScore = 1;
  if (pt.ph < phMin) phScore = Math.max(0, 1 - (phMin - pt.ph) * 0.55);
  else if (pt.ph > phMax) phScore = Math.max(0, 1 - (pt.ph - phMax) * 0.55);

  return Math.round(((nScore + pScore + kScore + phScore) / 4) * 100);
}

/**
 * Menghitung nilai interpolasi IDW pada koordinat (lat, lon) berdasarkan himpunan titik sampel.
 * Contoh: Titik A = 100, Titik B = 80 -> titik tengah = 90.
 */
export function interpolateIdwValue(
  lat: number,
  lon: number,
  samples: Array<{
    lat: number;
    lon: number;
    n: number;
    p: number;
    k: number;
    ph: number;
    moist: number;
  }>,
  metric: HeatmapMetric,
  targetCrop?: KamusTanaman,
  power = 2
): number {
  if (samples.length === 0) return 0;
  if (samples.length === 1) {
    return extractMetricScore(samples[0], metric, targetCrop);
  }

  let weightedSum = 0;
  let weightTotal = 0;
  const epsilon = 1e-11;

  for (const s of samples) {
    const dLat = lat - s.lat;
    const dLon = lon - s.lon;
    const distSq = dLat * dLat + dLon * dLon;
    const val = extractMetricScore(s, metric, targetCrop);

    if (distSq < epsilon) {
      return val;
    }

    const weight =
      power === 2 ? 1 / distSq : 1 / Math.pow(Math.sqrt(distSq), power);
    weightedSum += weight * val;
    weightTotal += weight;
  }

  return weightTotal > 0 ? weightedSum / weightTotal : 0;
}

/**
 * Mengubah nilai parameter menjadi warna RGB halus (Merah -> Kuning/Amber -> Hijau)
 * untuk gradasi heatmap memenuhi 1 petak lahan.
 */
export function getSoilColorRgb(
  value: number,
  metric: HeatmapMetric,
  targetCrop?: KamusTanaman
): [number, number, number] {
  let ratio = 0.5; // 0 = merah kritis, 0.5 = kuning perhatian, 1 = hijau optimal

  if (metric === 'fertility') {
    ratio = Math.max(0, Math.min(1, value / 100));
  } else if (metric === 'n') {
    const target = targetCrop?.n ?? 60;
    ratio = Math.max(0, Math.min(1, value / target));
  } else if (metric === 'p') {
    const target = targetCrop?.p ?? 30;
    ratio = Math.max(0, Math.min(1, value / target));
  } else if (metric === 'k') {
    const target = targetCrop?.k ?? 100;
    ratio = Math.max(0, Math.min(1, value / target));
  } else if (metric === 'moist') {
    // Ideal kelembapan ~ 35% - 75%
    if (value < 20) ratio = 0.1;
    else if (value < 40) ratio = 0.1 + ((value - 20) / 20) * 0.6;
    else if (value <= 75) ratio = 0.9;
    else ratio = Math.max(0.35, 0.9 - (value - 75) * 0.02);
  } else if (metric === 'ph') {
    const min = targetCrop?.phMin ?? 5.5;
    const max = targetCrop?.phMax ?? 6.5;
    if (value >= min && value <= max) {
      ratio = 0.95;
    } else if (value < min) {
      ratio = Math.max(0, 0.85 - (min - value) * 0.45);
    } else {
      ratio = Math.max(0, 0.85 - (value - max) * 0.45);
    }
  }

  // Smooth piecewise RGB gradient: Red (220,38,38) -> Amber (245,158,11) -> Emerald (22,163,74)
  if (ratio <= 0.5) {
    const t = ratio / 0.5;
    return [
      Math.round(220 + (245 - 220) * t),
      Math.round(38 + (158 - 38) * t),
      Math.round(38 + (11 - 38) * t),
    ];
  }
  const t = (ratio - 0.5) / 0.5;
  return [
    Math.round(245 + (22 - 245) * t),
    Math.round(158 + (163 - 158) * t),
    Math.round(11 + (74 - 11) * t),
  ];
}

export function getMetricRangeLabel(
  metric: HeatmapMetric,
  targetCrop?: KamusTanaman
): {label: string; unit: string; lowLabel: string; highLabel: string} {
  switch (metric) {
    case 'n':
      return {
        label: 'Nitrogen (N)',
        unit: 'mg/kg',
        lowLabel: 'Rendah (0)',
        highLabel: `Optimal (≥${targetCrop?.n ?? 60})`,
      };
    case 'p':
      return {
        label: 'Fosfor (P)',
        unit: 'mg/kg',
        lowLabel: 'Rendah (0)',
        highLabel: `Optimal (≥${targetCrop?.p ?? 30})`,
      };
    case 'k':
      return {
        label: 'Kalium (K)',
        unit: 'mg/kg',
        lowLabel: 'Rendah (0)',
        highLabel: `Optimal (≥${targetCrop?.k ?? 100})`,
      };
    case 'ph':
      return {
        label: 'Tingkat pH',
        unit: 'pH',
        lowLabel: 'Asam (<5.0)',
        highLabel: `Ideal (${targetCrop?.phMin ?? 5.5}–${targetCrop?.phMax ?? 6.5})`,
      };
    case 'moist':
      return {
        label: 'Kelembapan',
        unit: '%',
        lowLabel: 'Kering (<25%)',
        highLabel: 'Lembap (40–75%)',
      };
    default:
      return {
        label: 'Kesuburan Gabungan',
        unit: 'skor',
        lowLabel: 'Kritis (0)',
        highLabel: 'Optimal (100)',
      };
  }
}

export function parseGeoJsonToParcels(input: unknown): LandParcel[] {
  if (!input || typeof input !== 'object') return [];
  const obj = input as {
    type?: string;
    features?: Array<{
      properties?: Record<string, unknown>;
      geometry?: {type?: string; coordinates?: unknown};
    }>;
    geometry?: {type?: string; coordinates?: unknown};
    properties?: Record<string, unknown>;
  };

  const features =
    obj.type === 'FeatureCollection' && Array.isArray(obj.features)
      ? obj.features
      : obj.type === 'Feature'
        ? [obj]
        : [];

  const result: LandParcel[] = [];
  const now = new Date().toISOString();

  features.forEach((feat, idx) => {
    const geom = feat.geometry;
    if (!geom || !geom.coordinates) return;

    const props = feat.properties ?? {};
    const nameProp =
      props.name ||
      props.nama ||
      props.nib ||
      props.NIB ||
      props.nomor_hak ||
      props.keterangan ||
      `Bidang Tanah #${idx + 1}`;
    const ownerProp =
      props.pemilik || props.owner || props.nama_pemilik || undefined;

    const extractRing = (ring: number[][]): [number, number][] =>
      ring
        .filter((pt) => Array.isArray(pt) && pt.length >= 2)
        .map((pt) => [Number(pt[1]), Number(pt[0])] as [number, number]);

    if (geom.type === 'Polygon') {
      const rings = geom.coordinates as number[][][];
      if (rings[0] && rings[0].length >= 3) {
        result.push({
          id: `imp-${Date.now()}-${idx}`,
          name: String(nameProp),
          owner: ownerProp ? String(ownerProp) : undefined,
          coordinates: extractRing(rings[0]),
          samples: [],
          createdAt: now,
          source: 'imported',
        });
      }
    } else if (geom.type === 'MultiPolygon') {
      const polys = geom.coordinates as number[][][][];
      polys.forEach((poly, pIdx) => {
        if (poly[0] && poly[0].length >= 3) {
          result.push({
            id: `imp-${Date.now()}-${idx}-${pIdx}`,
            name: `${String(nameProp)}${polys.length > 1 ? ` (${pIdx + 1})` : ''}`,
            owner: ownerProp ? String(ownerProp) : undefined,
            coordinates: extractRing(poly[0]),
            samples: [],
            createdAt: now,
            source: 'imported',
          });
        }
      });
    }
  });

  return result;
}

export interface CombinedParcelSample {
  id: string;
  lat: number;
  lon: number;
  n: number;
  p: number;
  k: number;
  ph: number;
  ec: number;
  temp: number;
  moist: number;
  recordedAt: string;
  source: 'ble' | 'manual' | 'sheet';
  tanaman?: string;
}

export function getParcelCombinedSamples(
  parcel: LandParcel,
  gpsMeasurements: Array<{
    rowIndex: number;
    lat: number | null;
    lon: number | null;
    n: number;
    p: number;
    k: number;
    ph: number;
    ec: number;
    temp: number;
    moist: number;
    waktuUkur: string;
    tanaman: string;
  }>
): CombinedParcelSample[] {
  const localPts: CombinedParcelSample[] = parcel.samples.map((s) => ({
    ...s,
    tanaman: parcel.targetCrop,
  }));

  const sheetPts: CombinedParcelSample[] = gpsMeasurements
    .filter(
      (m) =>
        m.lat !== null &&
        m.lon !== null &&
        pointInLatLngPolygon(m.lat, m.lon, parcel.coordinates)
    )
    .map((m) => ({
      id: `sheet-${m.rowIndex}`,
      lat: m.lat!,
      lon: m.lon!,
      n: m.n,
      p: m.p,
      k: m.k,
      ph: m.ph,
      ec: m.ec,
      temp: m.temp,
      moist: m.moist,
      recordedAt: m.waktuUkur,
      source: 'sheet' as const,
      tanaman: m.tanaman,
    }));

  // Avoid near-duplicate overlay if local point was already synced to sheet at identical coordinate
  const dedupedSheet = sheetPts.filter(
    (sp) =>
      !localPts.some(
        (lp) =>
          Math.abs(lp.lat - sp.lat) < 0.00003 &&
          Math.abs(lp.lon - sp.lon) < 0.00003
      )
  );

  return [...localPts, ...dedupedSheet];
}

export interface ParcelSoilSummary {
  sampleCount: number;
  avgN: number;
  avgP: number;
  avgK: number;
  avgPh: number;
  avgEc: number;
  avgTemp: number;
  avgMoist: number;
  minN: number;
  maxN: number;
  minP: number;
  maxP: number;
  minK: number;
  maxK: number;
  minPh: number;
  maxPh: number;
  areaM2: number;
}

export function summarizeParcelSoil(
  parcel: LandParcel,
  samples: CombinedParcelSample[]
): ParcelSoilSummary {
  const areaM2 = computeParcelAreaM2(parcel.coordinates);
  if (samples.length === 0) {
    return {
      sampleCount: 0,
      avgN: 0,
      avgP: 0,
      avgK: 0,
      avgPh: 0,
      avgEc: 0,
      avgTemp: 0,
      avgMoist: 0,
      minN: 0,
      maxN: 0,
      minP: 0,
      maxP: 0,
      minK: 0,
      maxK: 0,
      minPh: 0,
      maxPh: 0,
      areaM2,
    };
  }

  let sumN = 0,
    sumP = 0,
    sumK = 0,
    sumPh = 0,
    sumEc = 0,
    sumTemp = 0,
    sumMoist = 0;
  let minN = Infinity,
    maxN = -Infinity;
  let minP = Infinity,
    maxP = -Infinity;
  let minK = Infinity,
    maxK = -Infinity;
  let minPh = Infinity,
    maxPh = -Infinity;

  for (const s of samples) {
    sumN += s.n;
    sumP += s.p;
    sumK += s.k;
    sumPh += s.ph;
    sumEc += s.ec;
    sumTemp += s.temp;
    sumMoist += s.moist;

    if (s.n < minN) minN = s.n;
    if (s.n > maxN) maxN = s.n;
    if (s.p < minP) minP = s.p;
    if (s.p > maxP) maxP = s.p;
    if (s.k < minK) minK = s.k;
    if (s.k > maxK) maxK = s.k;
    if (s.ph < minPh) minPh = s.ph;
    if (s.ph > maxPh) maxPh = s.ph;
  }

  const len = samples.length;
  return {
    sampleCount: len,
    avgN: sumN / len,
    avgP: sumP / len,
    avgK: sumK / len,
    avgPh: sumPh / len,
    avgEc: sumEc / len,
    avgTemp: sumTemp / len,
    avgMoist: sumMoist / len,
    minN,
    maxN,
    minP,
    maxP,
    minK,
    maxK,
    minPh,
    maxPh,
    areaM2,
  };
}

