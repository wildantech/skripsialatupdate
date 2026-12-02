import {Capacitor, CapacitorHttp} from '@capacitor/core';
import {
  cleanMeasurementTime,
  normalizeCropName,
  type SoilMeasurement,
} from './agronomy';

export const GOOGLE_SHEET_CSV_URL =
  'https://docs.google.com/spreadsheets/d/1tDeGWOU8EyLa7rgxCcRVXAu05CcezDFlI9K0SmIPN1Y/export?format=csv&gid=569291149';
export const GOOGLE_SHEET_GVIZ_CSV_URL =
  'https://docs.google.com/spreadsheets/d/1tDeGWOU8EyLa7rgxCcRVXAu05CcezDFlI9K0SmIPN1Y/gviz/tq?tqx=out:csv&gid=569291149';
export const GOOGLE_SHEET_WEB_URL =
  'https://docs.google.com/spreadsheets/d/1tDeGWOU8EyLa7rgxCcRVXAu05CcezDFlI9K0SmIPN1Y/edit?gid=569291149#gid=569291149';
export const APPS_SCRIPT_SYNC_URL =
  'https://script.google.com/macros/s/AKfycbyNVtpc1zsiJzfnn9QDYtxgFtqAntvC-VzC1_rl-jd-QnRVGQAbFJjAITRcslL5fcHv/exec';

const PUBLISHED_API_ORIGIN =
  (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim() ||
  'https://ais-pre-dyxc2hidbm5tnl6uip5b2u-84521942437.asia-northeast1.run.app';

export interface MeasurementsApiResponse {
  measurements: SoilMeasurement[];
  fetchedAt: string;
  source: 'google_sheets' | 'fallback';
  totalRows: number;
  mappedRows: number;
  wonosoboRows: number;
  sheetUrl: string;
}

type Ring = number[][];

interface IndexedVillage {
  desa: string;
  kecamatan: string;
  kabupaten: string;
  minLon: number;
  minLat: number;
  maxLon: number;
  maxLat: number;
  polygons: Ring[][];
}

let cachedVillageIndexPromise: Promise<IndexedVillage[]> | null = null;

function buildVillageIndex(raw: {
  features?: Array<{
    properties?: {ds?: string; kec?: string; kab?: string};
    geometry?: {type?: string; coordinates?: unknown};
  }>;
}): IndexedVillage[] {
  const features = raw?.features ?? [];
  const index: IndexedVillage[] = [];

  for (const feat of features) {
    const geom = feat.geometry;
    if (!geom || !geom.coordinates) continue;

    let polygons: Ring[][] = [];
    if (geom.type === 'Polygon') {
      polygons = [geom.coordinates as Ring[]];
    } else if (geom.type === 'MultiPolygon') {
      polygons = geom.coordinates as Ring[][];
    } else {
      continue;
    }

    let minLon = Infinity;
    let minLat = Infinity;
    let maxLon = -Infinity;
    let maxLat = -Infinity;

    for (const poly of polygons) {
      for (const ring of poly) {
        for (const pt of ring) {
          const lon = pt[0];
          const lat = pt[1];
          if (lon < minLon) minLon = lon;
          if (lon > maxLon) maxLon = lon;
          if (lat < minLat) minLat = lat;
          if (lat > maxLat) maxLat = lat;
        }
      }
    }

    index.push({
      desa: feat.properties?.ds?.trim() || 'Desa Terdeteksi',
      kecamatan: feat.properties?.kec?.trim() || '-',
      kabupaten: feat.properties?.kab?.trim() || 'WONOSOBO',
      minLon,
      minLat,
      maxLon,
      maxLat,
      polygons,
    });
  }
  return index;
}

function getVillageIndex(): Promise<IndexedVillage[]> {
  if (!cachedVillageIndexPromise) {
    cachedVillageIndexPromise = fetch('/data/peta_desa.json')
      .then((res) => {
        if (!res.ok) return [];
        return res.json().then((raw) => buildVillageIndex(raw));
      })
      .catch(() => []);
  }
  return cachedVillageIndexPromise;
}

function pointInRing(lon: number, lat: number, ring: Ring): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];

    const intersect =
      yi > lat !== yj > lat &&
      lon < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-15) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function pointInPolygon(lon: number, lat: number, rings: Ring[]): boolean {
  if (rings.length === 0 || !pointInRing(lon, lat, rings[0])) {
    return false;
  }
  for (let i = 1; i < rings.length; i++) {
    if (pointInRing(lon, lat, rings[i])) return false;
  }
  return true;
}

function findLocationInfo(
  lat: number | null,
  lon: number | null,
  villageIndex: IndexedVillage[]
): {desa: string; kecamatan: string; kabupaten: string; inWonosobo: boolean} {
  if (lat === null || lon === null || Number.isNaN(lat) || Number.isNaN(lon)) {
    return {
      desa: 'Lokasi Belum Terkunci',
      kecamatan: 'Tanpa GPS',
      kabupaten: '-',
      inWonosobo: false,
    };
  }

  for (const v of villageIndex) {
    if (
      lon < v.minLon ||
      lon > v.maxLon ||
      lat < v.minLat ||
      lat > v.maxLat
    ) {
      continue;
    }
    for (const poly of v.polygons) {
      if (pointInPolygon(lon, lat, poly)) {
        return {
          desa: v.desa,
          kecamatan: v.kecamatan,
          kabupaten: v.kabupaten,
          inWonosobo: true,
        };
      }
    }
  }

  if (lat >= -7.95 && lat <= -7.55 && lon >= 110.15 && lon <= 110.6) {
    return {
      desa: 'Area Uji Coba Yogyakarta',
      kecamatan: 'Sleman / Kota',
      kabupaten: 'D.I. Yogyakarta',
      inWonosobo: false,
    };
  }

  return {
    desa: 'Luar Batas Desa Wonosobo',
    kecamatan: 'Luar Wilayah',
    kabupaten: 'Luar Wonosobo',
    inWonosobo: false,
  };
}

function parseCsvRows(csvText: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < csvText.length; i++) {
    const ch = csvText[i];
    if (inQuotes) {
      if (ch === '"') {
        if (csvText[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      continue;
    } else if (ch === '\n') {
      row.push(field);
      if (row.some((c) => c.trim() !== '')) {
        rows.push(row);
      }
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    if (row.some((c) => c.trim() !== '')) {
      rows.push(row);
    }
  }

  return rows;
}

function toNumber(val: string | undefined): number | null {
  if (!val) return null;
  const cleaned = val.replace(',', '.').trim();
  if (!cleaned) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

const FALLBACK_CSV = `id_grup,waktu_ukur,waktu_upload,lat,lon,n,p,k,ph,ec,temp,moist,tanaman
1,2026-08-12 09:00:00,2026-08-12 09:05:00,-7.359,109.902,45,30,60,6.5,450,26.5,35.2,Singkong
2,2026-08-12 09:15:00,2026-08-12 09:20:00,-7.360,109.903,80,40,75,6.8,600,27.1,40.5,Singkong
3,2026-08-12 09:30:00,2026-08-12 09:35:00,-7.361,109.901,20,15,40,5.5,200,26.0,20.0,Singkong
4,2026-08-12 09:45:00,2026-08-12 09:50:00,-7.375,109.910,55,35,65,6.2,400,27.5,30.8,Jagung`;

function parseCsvToMeasurementsResponse(
  csvText: string,
  source: 'google_sheets' | 'fallback',
  villageIndex: IndexedVillage[]
): MeasurementsApiResponse {
  const parsed = parseCsvRows(csvText);
  if (parsed.length < 2) {
    throw new Error('Dataset Google Sheets kosong atau tidak valid.');
  }

  const headers = parsed[0].map((h) => h.trim().toLowerCase());
  const colIdx = (name: string) => headers.indexOf(name);

  const idxId = colIdx('id_grup') !== -1 ? colIdx('id_grup') : colIdx('id');
  const idxWaktuUkur = colIdx('waktu_ukur');
  const idxWaktuUpload = colIdx('waktu_upload');
  const idxLat = colIdx('lat');
  const idxLon = colIdx('lon');
  const idxN = colIdx('n');
  const idxP = colIdx('p');
  const idxK = colIdx('k');
  const idxPh = colIdx('ph');
  const idxEc = colIdx('ec');
  const idxTemp = colIdx('temp');
  const idxMoist = colIdx('moist');
  const idxTanaman = colIdx('tanaman');

  const measurements: SoilMeasurement[] = [];

  for (let i = 1; i < parsed.length; i++) {
    const row = parsed[i];
    const lat = idxLat >= 0 ? toNumber(row[idxLat]) : null;
    const lon = idxLon >= 0 ? toNumber(row[idxLon]) : null;
    const hasGps =
      lat !== null &&
      lon !== null &&
      Math.abs(lat) > 0.1 &&
      Math.abs(lon) > 0.1 &&
      lat >= -90 &&
      lat <= 90 &&
      lon >= -180 &&
      lon <= 180;

    const loc = findLocationInfo(
      hasGps ? lat : null,
      hasGps ? lon : null,
      villageIndex
    );
    const rawTanaman =
      idxTanaman >= 0 ? (row[idxTanaman] ?? '').trim() : 'Singkong';
    const waktuUpload =
      idxWaktuUpload >= 0 ? (row[idxWaktuUpload] ?? '').trim() : '';
    const waktuUkurRaw =
      idxWaktuUkur >= 0 ? (row[idxWaktuUkur] ?? '').trim() : '';

    measurements.push({
      rowIndex: i,
      idGrup: Math.round(toNumber(idxId >= 0 ? row[idxId] : undefined) ?? i),
      waktuUkur: cleanMeasurementTime(waktuUkurRaw, waktuUpload),
      waktuUpload: waktuUpload || '-',
      lat: hasGps ? lat : null,
      lon: hasGps ? lon : null,
      hasGps,
      n: toNumber(idxN >= 0 ? row[idxN] : undefined) ?? 0,
      p: toNumber(idxP >= 0 ? row[idxP] : undefined) ?? 0,
      k: toNumber(idxK >= 0 ? row[idxK] : undefined) ?? 0,
      ph: toNumber(idxPh >= 0 ? row[idxPh] : undefined) ?? 0,
      ec: toNumber(idxEc >= 0 ? row[idxEc] : undefined) ?? 0,
      temp: toNumber(idxTemp >= 0 ? row[idxTemp] : undefined) ?? 0,
      moist: toNumber(idxMoist >= 0 ? row[idxMoist] : undefined) ?? 0,
      tanamanRaw: rawTanaman || 'Singkong',
      tanaman: normalizeCropName(rawTanaman),
      desa: loc.desa,
      kecamatan: loc.kecamatan,
      kabupaten: loc.kabupaten,
      inWonosobo: loc.inWonosobo,
    });
  }

  return {
    measurements,
    fetchedAt: new Date().toISOString(),
    source,
    totalRows: measurements.length,
    mappedRows: measurements.filter((m) => m.hasGps).length,
    wonosoboRows: measurements.filter((m) => m.inWonosobo).length,
    sheetUrl: GOOGLE_SHEET_WEB_URL,
  };
}

/**
 * Safely fetches JSON from a URL without ever throwing "Unexpected token '<'"
 * when a static host or SPA fallback returns HTML instead of JSON.
 */
async function safeFetchJson<T>(
  url: string,
  init?: RequestInit
): Promise<{ok: boolean; status: number; data: T | null; isHtml: boolean}> {
  const res = await fetch(url, init);
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const text = await res.text();
  const trimmed = text.trim();
  const looksLikeHtml =
    contentType.includes('text/html') ||
    trimmed.startsWith('<!') ||
    trimmed.startsWith('<html');

  if (looksLikeHtml || !trimmed) {
    return {ok: false, status: res.status, data: null, isHtml: looksLikeHtml};
  }

  try {
    const parsed = JSON.parse(trimmed) as T;
    return {ok: res.ok, status: res.status, data: parsed, isHtml: false};
  } catch {
    return {ok: false, status: res.status, data: null, isHtml: false};
  }
}

async function fetchGoogleSheetCsvDirectNative(): Promise<string> {
  const urls = [GOOGLE_SHEET_CSV_URL, GOOGLE_SHEET_GVIZ_CSV_URL];
  for (const url of urls) {
    try {
      const res = await CapacitorHttp.get({
        url,
        responseType: 'text',
        connectTimeout: 10000,
        readTimeout: 10000,
        headers: {'User-Agent': 'Wildtech-SIG-Android/1.0'},
      });
      const text =
        typeof res.data === 'string' ? res.data : String(res.data ?? '');
      if (
        res.status >= 200 &&
        res.status < 300 &&
        (text.includes('id_grup') || text.includes('lat'))
      ) {
        return text;
      }
    } catch {
      // Try next endpoint
    }
  }
  throw new Error('Tidak dapat terhubung ke Google Sheets CSV');
}

export async function fetchMeasurementsSmart(
  force = false
): Promise<MeasurementsApiResponse> {
  // 1. Native Android APK (Capacitor): fetch Google Sheets directly via native HTTP (no CORS, no localhost /api HTML fallback!)
  if (Capacitor.isNativePlatform()) {
    const villageIndex = await getVillageIndex();
    try {
      const csvText = await fetchGoogleSheetCsvDirectNative();
      return parseCsvToMeasurementsResponse(
        csvText,
        'google_sheets',
        villageIndex
      );
    } catch {
      // Try published server as secondary source before built-in fallback
      try {
        const remote = await CapacitorHttp.get({
          url: `${PUBLISHED_API_ORIGIN}/api/measurements${force ? '?refresh=1' : ''}`,
          connectTimeout: 8000,
          readTimeout: 8000,
        });
        if (
          remote.status >= 200 &&
          remote.status < 300 &&
          remote.data &&
          Array.isArray(remote.data.measurements)
        ) {
          return remote.data as MeasurementsApiResponse;
        }
      } catch {
        // Ignore remote error
      }
      return parseCsvToMeasurementsResponse(
        FALLBACK_CSV,
        'fallback',
        villageIndex
      );
    }
  }

  // 2. Web / PWA: try local Express /api/measurements safely
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const localUrl = force
      ? '/api/measurements?refresh=1'
      : '/api/measurements';
    const local = await safeFetchJson<MeasurementsApiResponse>(localUrl, {
      cache: 'no-store',
      credentials: 'same-origin',
      signal: controller.signal,
    });
    if (local.ok && local.data && Array.isArray(local.data.measurements)) {
      return local.data;
    }

    // If local /api returned HTML (e.g. PWA installed on static/dev origin), try published API or fallback
    const remote = await safeFetchJson<MeasurementsApiResponse>(
      `${PUBLISHED_API_ORIGIN}/api/measurements${force ? '?refresh=1' : ''}`,
      {cache: 'no-store', signal: controller.signal}
    );
    if (remote.ok && remote.data && Array.isArray(remote.data.measurements)) {
      return remote.data;
    }

    throw new Error(
      local.isHtml
        ? 'Server API lokal tidak tersedia pada mode offline/APK. Menggunakan cache data terakhir.'
        : `Gagal memuat data server (${local.status}).`
    );
  } finally {
    clearTimeout(timeout);
  }
}

export async function fetchElevationSmart(
  lat: number,
  lon: number
): Promise<{elevation: number | null; label: string}> {
  // 1. Native Android APK: call OpenTopoData / Open-Meteo directly via CapacitorHttp
  if (Capacitor.isNativePlatform()) {
    try {
      const res = await CapacitorHttp.get({
        url: `https://api.opentopodata.org/v1/srtm30m?locations=${lat},${lon}`,
        connectTimeout: 6000,
        readTimeout: 6000,
      });
      const json =
        typeof res.data === 'string' ? JSON.parse(res.data) : res.data;
      const elev = json?.results?.[0]?.elevation ?? null;
      if (typeof elev === 'number' && Number.isFinite(elev)) {
        return {
          elevation: Math.round(elev),
          label: `${Math.round(elev)} MDPL`,
        };
      }
    } catch {
      // Fallback to Open-Meteo
    }

    try {
      const res = await CapacitorHttp.get({
        url: `https://api.open-meteo.com/v1/elevation?latitude=${lat}&longitude=${lon}`,
        connectTimeout: 6000,
        readTimeout: 6000,
      });
      const json =
        typeof res.data === 'string' ? JSON.parse(res.data) : res.data;
      const elev = json?.elevation?.[0] ?? null;
      if (typeof elev === 'number' && Number.isFinite(elev)) {
        return {
          elevation: Math.round(elev),
          label: `${Math.round(elev)} MDPL`,
        };
      }
    } catch {
      // Ignore
    }

    return {elevation: null, label: 'Data MDPL tidak tersedia'};
  }

  // 2. Web / PWA
  try {
    const res = await safeFetchJson<{elevation?: number | null; label?: string}>(
      `/api/elevation?lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`
    );
    if (res.ok && res.data) {
      return {
        elevation:
          typeof res.data.elevation === 'number' ? res.data.elevation : null,
        label: res.data.label || 'Data MDPL tidak tersedia',
      };
    }
  } catch {
    // Fallback below
  }

  try {
    const om = await safeFetchJson<{elevation?: number[]}>(
      `https://api.open-meteo.com/v1/elevation?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lon)}`
    );
    const elev = om.data?.elevation?.[0];
    if (typeof elev === 'number' && Number.isFinite(elev)) {
      return {
        elevation: Math.round(elev),
        label: `${Math.round(elev)} MDPL`,
      };
    }
  } catch {
    // Ignore
  }

  return {elevation: null, label: 'Data MDPL tidak tersedia'};
}

export async function syncSheetSmart(payload: {
  id_grup: number;
  data_sensor: Array<Record<string, unknown>>;
}): Promise<{ok: boolean; sentCount: number; error?: string}> {
  if (Capacitor.isNativePlatform()) {
    try {
      const res = await CapacitorHttp.post({
        url: APPS_SCRIPT_SYNC_URL,
        headers: {'Content-Type': 'application/json'},
        data: payload,
        connectTimeout: 12000,
        readTimeout: 12000,
      });
      if (res.status >= 200 && res.status < 400) {
        return {ok: true, sentCount: payload.data_sensor.length};
      }
      return {
        ok: false,
        sentCount: 0,
        error: `Google Apps Script merespons HTTP ${res.status}.`,
      };
    } catch (err) {
      return {
        ok: false,
        sentCount: 0,
        error:
          err instanceof Error
            ? err.message
            : 'Gagal mengirim data langsung ke Google Sheets.',
      };
    }
  }

  const res = await safeFetchJson<{
    ok?: boolean;
    error?: string;
    sentCount?: number;
  }>('/api/sync-sheet', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(payload),
  });

  if (res.ok && res.data?.ok) {
    return {
      ok: true,
      sentCount: res.data.sentCount ?? payload.data_sensor.length,
    };
  }

  return {
    ok: false,
    sentCount: 0,
    error:
      res.data?.error ||
      (res.isHtml
        ? 'Server /api/sync-sheet tidak tersedia dari halaman offline.'
        : `Gagal sinkron (${res.status}).`),
  };
}

export async function postGeminiEndpointSmart<T extends {error?: string}>(
  endpointPath: '/api/gemini/analyze' | '/api/gemini/chat',
  payload: unknown
): Promise<T> {
  if (Capacitor.isNativePlatform()) {
    const res = await CapacitorHttp.post({
      url: `${PUBLISHED_API_ORIGIN}${endpointPath}`,
      headers: {'Content-Type': 'application/json'},
      data: payload,
      connectTimeout: 20000,
      readTimeout: 20000,
    });
    const raw =
      typeof res.data === 'string' ? res.data.trim() : res.data;
    if (typeof raw === 'string') {
      if (raw.startsWith('<!') || raw.startsWith('<html')) {
        throw new Error(
          'Panduan Gemini AI membutuhkan koneksi ke server web yang sudah dipublikasikan.'
        );
      }
      return JSON.parse(raw) as T;
    }
    if (res.status >= 400) {
      throw new Error(
        raw?.error || `Layanan Gemini AI belum dapat diakses (${res.status}).`
      );
    }
    return raw as T;
  }

  const res = await safeFetchJson<T>(endpointPath, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify(payload),
  });

  if (res.data && res.ok) {
    return res.data;
  }

  throw new Error(
    res.data?.error ||
      (res.isHtml
        ? 'Layanan Gemini AI hanya aktif saat terhubung ke server web.'
        : `Gagal menghubungi layanan Gemini AI (${res.status}).`)
  );
}
