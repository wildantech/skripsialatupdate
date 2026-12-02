import {GoogleGenAI, Type} from '@google/genai';
import dotenv from 'dotenv';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import {fileURLToPath} from 'url';
import {createServer as createViteServer} from 'vite';
import {
  cleanMeasurementTime,
  normalizeCropName,
  type SoilMeasurement,
} from './src/lib/agronomy.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const GOOGLE_SHEET_CSV_URL =
  'https://docs.google.com/spreadsheets/d/1tDeGWOU8EyLa7rgxCcRVXAu05CcezDFlI9K0SmIPN1Y/export?format=csv&gid=569291149';
const GOOGLE_SHEET_WEB_URL =
  'https://docs.google.com/spreadsheets/d/1tDeGWOU8EyLa7rgxCcRVXAu05CcezDFlI9K0SmIPN1Y/edit?gid=569291149#gid=569291149';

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

function loadVillageIndex(): IndexedVillage[] {
  const geoPath = path.resolve(__dirname, 'public/data/peta_desa.json');
  if (!fs.existsSync(geoPath)) {
    return [];
  }
  try {
    const raw = JSON.parse(fs.readFileSync(geoPath, 'utf-8')) as {
      features?: Array<{
        properties?: {ds?: string; kec?: string; kab?: string};
        geometry?: {type?: string; coordinates?: unknown};
      }>;
    };
    const features = raw.features ?? [];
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
  } catch (err) {
    console.error('Failed to index peta_desa.json:', err);
    return [];
  }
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
  // Subtract holes if present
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

  // Area uji coba Yogyakarta / Sleman yang tercatat di dataset skripsi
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

const APPS_SCRIPT_SYNC_URL =
  'https://script.google.com/macros/s/AKfycbyNVtpc1zsiJzfnn9QDYtxgFtqAntvC-VzC1_rl-jd-QnRVGQAbFJjAITRcslL5fcHv/exec';

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function handleGeminiError(err: unknown, res: express.Response) {
  console.error('[Wildantech SIG] Gemini API error:', err);
  const message =
    err instanceof Error ? err.message : 'Terjadi kesalahan saat memanggil Gemini AI.';
  const lower = message.toLowerCase();

  if (lower.includes('403') || lower.includes('permission_denied')) {
    res.status(403).json({
      error:
        'Akses Gemini API ditolak (403). Periksa GEMINI_API_KEY pada panel Settings > Secrets.',
    });
    return;
  }
  if (lower.includes('400') || lower.includes('api_key_invalid')) {
    res.status(400).json({
      error:
        'Permintaan atau GEMINI_API_KEY tidak valid (400). Periksa kunci di Settings > Secrets.',
    });
    return;
  }
  if (lower.includes('429') || lower.includes('resource_exhausted')) {
    res.status(429).json({
      error:
        'Kuota Gemini API sedang penuh (429). Coba lagi beberapa saat atau periksa kuota di Settings > Secrets.',
    });
    return;
  }
  res.status(500).json({
    error: `Gagal memproses analisis Gemini AI: ${message}`,
  });
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  const PORT = 3000;

  app.use(express.json({limit: '2mb'}));
  app.use('/api', (req, res, next) => {
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    if (req.method === 'OPTIONS') {
      res.sendStatus(204);
      return;
    }
    next();
  });

  const villageIndex = loadVillageIndex();
  console.log(`[Wildtech SIG] Indexed ${villageIndex.length} village boundaries from peta_desa.json`);

  let cachedPayload: {
    measurements: SoilMeasurement[];
    fetchedAt: string;
    source: 'google_sheets' | 'fallback';
    totalRows: number;
    mappedRows: number;
    wonosoboRows: number;
    sheetUrl: string;
  } | null = null;
  let lastFetchMs = 0;
  const CACHE_TTL_MS = 10_000;

  const elevationCache = new Map<string, {elevation: number | null; label: string}>();

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      villagesIndexed: villageIndex.length,
      geminiConfigured: Boolean(getGeminiClient()),
    });
  });

  app.get('/api/measurements', async (req, res) => {
    const forceRefresh = req.query.refresh === '1';
    const now = Date.now();

    if (!forceRefresh && cachedPayload && now - lastFetchMs < CACHE_TTL_MS) {
      res.json(cachedPayload);
      return;
    }

    let csvText = '';
    let source: 'google_sheets' | 'fallback' = 'google_sheets';

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      const response = await fetch(GOOGLE_SHEET_CSV_URL, {
        signal: controller.signal,
        headers: {'User-Agent': 'Wildtech-SIG/1.0'},
      });
      clearTimeout(timeout);

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      csvText = await response.text();
      if (!csvText.includes('id_grup') && !csvText.includes('lat')) {
        throw new Error('Invalid CSV payload received');
      }
    } catch (err) {
      console.warn('[Wildtech SIG] Google Sheets fetch failed, using fallback:', err);
      csvText = FALLBACK_CSV;
      source = 'fallback';
    }

    const parsed = parseCsvRows(csvText);
    if (parsed.length < 2) {
      res.status(500).json({error: 'Dataset kosong atau tidak valid.'});
      return;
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

      const loc = findLocationInfo(hasGps ? lat : null, hasGps ? lon : null, villageIndex);
      const rawTanaman = idxTanaman >= 0 ? (row[idxTanaman] ?? '').trim() : 'Singkong';
      const waktuUpload = idxWaktuUpload >= 0 ? (row[idxWaktuUpload] ?? '').trim() : '';
      const waktuUkurRaw = idxWaktuUkur >= 0 ? (row[idxWaktuUkur] ?? '').trim() : '';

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

    const mappedRows = measurements.filter((m) => m.hasGps).length;
    const wonosoboRows = measurements.filter((m) => m.inWonosobo).length;

    cachedPayload = {
      measurements,
      fetchedAt: new Date().toISOString(),
      source,
      totalRows: measurements.length,
      mappedRows,
      wonosoboRows,
      sheetUrl: GOOGLE_SHEET_WEB_URL,
    };
    lastFetchMs = now;

    res.json(cachedPayload);
  });

  app.get('/api/elevation', async (req, res) => {
    const lat = Number(req.query.lat);
    const lon = Number(req.query.lon);

    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      res.status(400).json({error: 'Koordinat lat/lon tidak valid.'});
      return;
    }

    const key = `${lat.toFixed(4)},${lon.toFixed(4)}`;
    const hit = elevationCache.get(key);
    if (hit) {
      res.json(hit);
      return;
    }

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 4000);
      const url = `https://api.opentopodata.org/v1/srtm30m?locations=${lat},${lon}`;
      const response = await fetch(url, {signal: controller.signal});
      clearTimeout(timeout);

      if (response.ok) {
        const json = (await response.json()) as {
          results?: Array<{elevation?: number | null}>;
        };
        const elev = json.results?.[0]?.elevation ?? null;
        if (typeof elev === 'number' && Number.isFinite(elev)) {
          const result = {elevation: Math.round(elev), label: `${Math.round(elev)} MDPL`};
          elevationCache.set(key, result);
          res.json(result);
          return;
        }
      }
    } catch {
      // Fallback below
    }

    const fallback = {elevation: null, label: 'Data MDPL tidak tersedia'};
    elevationCache.set(key, fallback);
    res.json(fallback);
  });

  app.post('/api/sync-sheet', async (req, res) => {
    const body = req.body as {
      id_grup?: number;
      data_sensor?: Array<Record<string, unknown>>;
    };

    if (!body || !Array.isArray(body.data_sensor) || body.data_sensor.length === 0) {
      res.status(400).json({error: 'Data sensor untuk dikirim tidak boleh kosong.'});
      return;
    }

    const payload = {
      id_grup: Number(body.id_grup) || Math.floor(Date.now() / 1000) % 100000,
      data_sensor: body.data_sensor.map((pt) => ({
        waktu: String(pt.waktu || new Date().toISOString().slice(0, 19).replace('T', ' ')),
        tanaman: String(pt.tanaman || 'Singkong'),
        lat: pt.lat !== null && pt.lat !== undefined ? Number(pt.lat) : null,
        lng:
          pt.lng !== null && pt.lng !== undefined
            ? Number(pt.lng)
            : pt.lon !== null && pt.lon !== undefined
              ? Number(pt.lon)
              : null,
        n: Number(pt.n) || 0,
        p: Number(pt.p) || 0,
        k: Number(pt.k) || 0,
        ph: Number(pt.ph) || 0,
        moist: Number(pt.moist) || 0,
        ec: Number(pt.ec) || 0,
        temp: pt.temp !== null && pt.temp !== undefined ? Number(pt.temp) : null,
      })),
    };

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 12000);
      const response = await fetch(APPS_SCRIPT_SYNC_URL, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(payload),
        redirect: 'follow',
        signal: controller.signal,
      });
      clearTimeout(timeout);
      const text = await response.text();
      if (!response.ok) {
        res.status(502).json({
          error: `Google Apps Script merespons HTTP ${response.status}: ${text.slice(0, 160)}`,
        });
        return;
      }
      cachedPayload = null;
      lastFetchMs = 0;
      res.json({ok: true, responseText: text, sentCount: payload.data_sensor.length});
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Koneksi gagal';
      res.status(502).json({
        error: `Gagal mengirim data ke Google Sheets: ${msg}`,
      });
    }
  });

  app.post('/api/gemini/analyze', async (req, res) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'GEMINI_API_KEY belum dikonfigurasi pada server. Tambahkan kunci di panel Settings > Secrets untuk mengaktifkan Panduan Bertani AI.',
      });
      return;
    }

    const body = req.body as Record<string, unknown>;
    if (!body || !body.stats) {
      res.status(400).json({error: 'Konteks data tanah tidak lengkap.'});
      return;
    }

    try {
      const prompt = `Analisis kondisi kesuburan petak lahan berikut dan susun panduan bertani praktis dalam Bahasa Indonesia yang jelas untuk petani di Kabupaten Wonosobo:
Data Lahan & Sensor (JSON):
${JSON.stringify(body, null, 2)}

Instruksi:
1. Jelaskan kondisi hara aktual (termasuk variasi antar-titik jika ada rentang min-maks N/P/K/pH), kelebihan dan kekurangannya.
2. Berikan 3-5 langkah persiapan lahan praktis (pengapuran/dolomit atau belerang, olah tanah, bahan organik, drainase) yang sesuai dengan elevasi MDPL dan kelembapan/suhu terukur.
3. Susun jadwal pemupukan bertahap berdasarkan daftar racikan pupuk yang sudah dihitung dari stok petani (jangan menyarankan dosis yang bertentangan dengan angka racikan yang diberikan).
4. Berikan catatan khusus agroklimat Wonosobo (curah hujan lereng/embun/drainase sesuai MDPL).`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          systemInstruction:
            'Anda adalah ahli agronomi dan penyuluh pertanian lapangan profesional untuk wilayah dataran menengah hingga dataran tinggi Wonosobo & Dieng. Jawab ringkas, praktis, terstruktur, dan berbasis data sensor aktual.',
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              ringkasanLahan: {
                type: Type.STRING,
                description:
                  'Ringkasan kondisi hara, pH, variasi petak, dan kecocokan tanaman dalam 2-3 kalimat padat.',
              },
              langkahPersiapan: {
                type: Type.ARRAY,
                items: {type: Type.STRING},
                description:
                  'Daftar 3-5 langkah teknis olah tanah dan pengapuran/pembenahan sebelum tanam.',
              },
              jadwalPemupukan: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    fase: {type: Type.STRING},
                    waktu: {type: Type.STRING},
                    tindakan: {type: Type.STRING},
                  },
                },
                description:
                  'Jadwal aplikasi pupuk bertahap sesuai racikan stok petani.',
              },
              catatanIklimWonosobo: {
                type: Type.STRING,
                description:
                  'Saran penyesuaian elevasi MDPL, suhu, kelembapan, dan pengendalian risiko lahan pegunungan/lereng.',
              },
            },
          },
        },
      });

      const rawText = (response.text ?? '{}').trim();
      const parsed = JSON.parse(rawText);
      res.json({analysis: parsed});
    } catch (err) {
      handleGeminiError(err, res);
    }
  });

  app.post('/api/gemini/chat', async (req, res) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'GEMINI_API_KEY belum dikonfigurasi pada server. Tambahkan kunci di panel Settings > Secrets.',
      });
      return;
    }

    const body = req.body as {
      question?: string;
      plotContext?: unknown;
      history?: Array<{role: 'user' | 'model'; text: string}>;
    };

    const question = body?.question?.trim();
    if (!question) {
      res.status(400).json({error: 'Pertanyaan tidak boleh kosong.'});
      return;
    }

    try {
      const historyLines = (body.history ?? [])
        .slice(-6)
        .map((m) => `${m.role === 'user' ? 'Petani' : 'Agronom'}: ${m.text}`)
        .join('\n');

      const prompt = `Konteks Petak Lahan Saat Ini:
${JSON.stringify(body.plotContext ?? {}, null, 2)}

${historyLines ? `Riwayat Percakapan Sebelumnya:\n${historyLines}\n\n` : ''}Pertanyaan Petani: ${question}`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          systemInstruction:
            'Anda adalah asisten agronomi lapangan Wildtech SIG. Jawab pertanyaan petani dalam Bahasa Indonesia yang praktis, langsung pada solusi, memakai angka sensor dan stok pupuk dari konteks lahan jika tersedia.',
        },
      });

      res.json({answer: (response.text ?? '').trim()});
    } catch (err) {
      handleGeminiError(err, res);
    }
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: {server: httpServer},
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`[Wildtech SIG] Server running at http://0.0.0.0:${PORT}`);
  });
}

startServer();
