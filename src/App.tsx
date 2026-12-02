import {onAuthStateChanged, type User} from 'firebase/auth';
import {
  BarChart3,
  Bluetooth,
  BookOpen,
  Cloud,
  ExternalLink,
  Map as MapIcon,
  Sprout,
} from 'lucide-react';
import {useCallback, useEffect, useRef, useState} from 'react';
import {AnalysisFertilizerView} from './components/AnalysisFertilizerView';
import {DataRegionalView} from './components/DataRegionalView';
import {OfflineIndicator} from './components/OfflineIndicator';
import {PWAInstallButton} from './components/PWAInstallButton';
import {SettingsKamusView} from './components/SettingsKamusView';
import {
  type GeoJsonFeatureCollection,
  SoilMapView,
} from './components/SoilMapView';
import {SurveyDeviceView} from './components/SurveyDeviceView';
import {
  DEFAULT_KAMUS_NPK,
  type KamusTanaman,
  type SoilMeasurement,
} from './lib/agronomy';
import {
  auth,
  ensureUserProfile,
  signInWithGoogle,
  signOutFirebase,
} from './lib/firebase';
import {
  addParcelPhotoToCloud,
  deleteParcelFromCloud,
  sanitizeFirestoreId,
  subscribeToCloudParcels,
  toggleParcelSharingInCloud,
  upsertParcelToCloud,
} from './lib/parcelCloud';
import {
  type AreaUnit,
  type LandParcel,
  loadLandParcels,
  loadLocalParcelPhotos,
  saveLandParcels,
} from './lib/parcels';

type TabId = 'peta' | 'survei' | 'analisis' | 'data' | 'pengaturan';

const STORAGE_KAMUS_KEY = 'wildantech_custom_kamus_v1';
const STORAGE_AREA_UNIT_KEY = 'wildantech_area_unit_v1';
const STORAGE_MEASUREMENTS_CACHE_KEY = 'wildtech_cached_measurements_v1';

interface MeasurementsApiResponse {
  measurements: SoilMeasurement[];
  fetchedAt: string;
  source: 'google_sheets' | 'fallback';
  totalRows: number;
  mappedRows: number;
  wonosoboRows: number;
  sheetUrl: string;
}

function loadCachedMeasurements(): MeasurementsApiResponse | null {
  try {
    const raw = localStorage.getItem(STORAGE_MEASUREMENTS_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as MeasurementsApiResponse;
    if (Array.isArray(parsed?.measurements) && parsed.measurements.length > 0) {
      return parsed;
    }
  } catch {
    // Ignore corrupt cache
  }
  return null;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>('peta');
  const [cloudUser, setCloudUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [cloudSyncing, setCloudSyncing] = useState(false);
  const [cloudError, setCloudError] = useState<string | null>(null);

  const [measurements, setMeasurements] = useState<SoilMeasurement[]>(
    () => loadCachedMeasurements()?.measurements ?? []
  );
  const [sheetMeta, setSheetMeta] = useState<{
    fetchedAt: string;
    source: 'google_sheets' | 'fallback';
    sheetUrl: string;
  } | null>(() => {
    const cached = loadCachedMeasurements();
    return cached
      ? {
          fetchedAt: cached.fetchedAt,
          source: cached.source,
          sheetUrl: cached.sheetUrl,
        }
      : null;
  });

  const [desaGeoJson, setDesaGeoJson] =
    useState<GeoJsonFeatureCollection | null>(null);
  const [wonosoboGeoJson, setWonosoboGeoJson] =
    useState<GeoJsonFeatureCollection | null>(null);

  const [parcels, setParcels] = useState<LandParcel[]>(() => loadLandParcels());
  const parcelsRef = useRef<LandParcel[]>(parcels);
  parcelsRef.current = parcels;

  const [areaUnit, setAreaUnit] = useState<AreaUnit>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_AREA_UNIT_KEY);
      if (saved === 'm2' || saved === 'ubin' || saved === 'ha') return saved;
    } catch {
      // Ignore storage error
    }
    return 'm2';
  });

  const [selectedMeasurement, setSelectedMeasurement] =
    useState<SoilMeasurement | null>(null);
  const [focusVillageRequest, setFocusVillageRequest] = useState<{
    desa: string;
    kecamatan: string;
  } | null>(null);
  const [focusParcelRequest, setFocusParcelRequest] =
    useState<LandParcel | null>(null);

  const [analysisParcelId, setAnalysisParcelId] = useState<string | null>(null);
  const [analysisMeasurement, setAnalysisMeasurement] =
    useState<SoilMeasurement | null>(null);

  const [isLoading, setIsLoading] = useState(
    () => (loadCachedMeasurements()?.measurements.length ?? 0) === 0
  );
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [customKamus, setCustomKamus] = useState<KamusTanaman[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KAMUS_KEY);
      if (saved) {
        return JSON.parse(saved) as KamusTanaman[];
      }
    } catch {
      // Ignore invalid localStorage
    }
    return [];
  });

  const kamusList = [...DEFAULT_KAMUS_NPK, ...customKamus];

  // Track Firebase Auth state
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setCloudUser(user);
      setAuthReady(true);
      if (user) {
        void ensureUserProfile(user).catch((err) => {
          console.warn('Gagal menyinkronkan profil pengguna:', err);
        });
      }
    });
    return () => unsub();
  }, []);

  // Subscribe to Firestore parcels & auto-migrate local parcels once authenticated
  useEffect(() => {
    if (!authReady || !cloudUser) return;

    let cancelled = false;
    setCloudSyncing(true);
    setCloudError(null);

    const migrateLocalParcels = async () => {
      const localList = loadLandParcels();
      const pending = localList.filter(
        (p) => !p.uid || (p.uid === cloudUser.uid && !p.syncedToCloud)
      );
      for (const localParcel of pending) {
        if (cancelled) return;
        try {
          const normalized: LandParcel = {
            ...localParcel,
            id: sanitizeFirestoreId(localParcel.id),
            uid: cloudUser.uid,
            syncedToCloud: true,
          };
          await upsertParcelToCloud(normalized, cloudUser.uid);

          // Migrate any offline photos attached before login
          const localPhotos = loadLocalParcelPhotos(localParcel.id);
          for (let i = 0; i < localPhotos.length; i++) {
            const ph = localPhotos[i];
            if (!ph.uid) {
              await addParcelPhotoToCloud(
                normalized,
                cloudUser.uid,
                {
                  caption: ph.caption,
                  dataUrl: ph.dataUrl,
                  lat: ph.lat,
                  lon: ph.lon,
                },
                i
              );
            }
          }
        } catch (err) {
          console.warn('Migrasi petak lokal tertunda:', err);
        }
      }
    };

    void migrateLocalParcels();

    const unsub = subscribeToCloudParcels(
      cloudUser.uid,
      (cloudParcels) => {
        if (cancelled) return;
        const cloudIds = new Set(cloudParcels.map((p) => p.id));
        const localOnly = parcelsRef.current.filter(
          (p) => !p.syncedToCloud && !cloudIds.has(sanitizeFirestoreId(p.id))
        );
        const merged = [...localOnly, ...cloudParcels];
        setParcels(merged);
        saveLandParcels(merged);
        setCloudSyncing(false);
      },
      (err) => {
        if (cancelled) return;
        setCloudSyncing(false);
        setCloudError(
          err instanceof Error
            ? err.message
            : 'Gagal menyinkronkan petak lahan dengan cloud.'
        );
      }
    );

    return () => {
      cancelled = true;
      unsub();
    };
  }, [authReady, cloudUser]);

  const handleSignInGoogle = useCallback(async () => {
    setCloudError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setCloudError(
        err instanceof Error
          ? err.message
          : 'Login Google dibatalkan atau gagal.'
      );
    }
  }, []);

  const handleSignOutCloud = useCallback(async () => {
    setCloudError(null);
    try {
      await signOutFirebase();
    } catch (err) {
      setCloudError(
        err instanceof Error ? err.message : 'Gagal keluar dari akun.'
      );
    }
  }, []);

  const handleParcelsChange = useCallback(
    (next: LandParcel[]) => {
      const prev = parcelsRef.current;
      const normalizedNext = next.map((p) => {
        if (cloudUser && !p.uid) {
          return {
            ...p,
            id: sanitizeFirestoreId(p.id),
            uid: cloudUser.uid,
            syncedToCloud: true,
          };
        }
        return p;
      });

      setParcels(normalizedNext);
      saveLandParcels(normalizedNext);

      if (!cloudUser) return;

      const prevMap = new Map(prev.map((p) => [p.id, p]));
      const nextIds = new Set(normalizedNext.map((p) => p.id));

      for (const item of normalizedNext) {
        const isOwned = !item.uid || item.uid === cloudUser.uid;
        if (!isOwned) continue;
        const before = prevMap.get(item.id);
        if (!before || JSON.stringify(before) !== JSON.stringify(item)) {
          void upsertParcelToCloud(item, cloudUser.uid).catch((err) => {
            setCloudError(
              err instanceof Error ? err.message : 'Gagal menyimpan ke cloud.'
            );
          });
        }
      }

      for (const oldItem of prev) {
        const isOwned = !oldItem.uid || oldItem.uid === cloudUser.uid;
        if (isOwned && !nextIds.has(oldItem.id)) {
          void deleteParcelFromCloud(oldItem.id, cloudUser.uid).catch((err) => {
            setCloudError(
              err instanceof Error ? err.message : 'Gagal menghapus di cloud.'
            );
          });
        }
      }
    },
    [cloudUser]
  );

  const handleToggleShareParcel = useCallback(
    async (parcel: LandParcel) => {
      const nextShared = !parcel.isShared;
      const updated = parcelsRef.current.map((p) =>
        p.id === parcel.id ? {...p, isShared: nextShared} : p
      );
      setParcels(updated);
      saveLandParcels(updated);

      if (cloudUser && (!parcel.uid || parcel.uid === cloudUser.uid)) {
        try {
          await upsertParcelToCloud(
            {...parcel, isShared: nextShared},
            cloudUser.uid
          );
          await toggleParcelSharingInCloud(parcel.id, cloudUser.uid, nextShared);
        } catch (err) {
          setCloudError(
            err instanceof Error
              ? err.message
              : 'Gagal mengubah status berbagi petak.'
          );
        }
      }
    },
    [cloudUser]
  );

  const handlePhotoCountChanged = useCallback(
    (parcelId: string, count: number) => {
      const updated = parcelsRef.current.map((p) =>
        p.id === parcelId ? {...p, photoCount: count} : p
      );
      setParcels(updated);
      saveLandParcels(updated);
    },
    []
  );

  const handleChangeAreaUnit = useCallback((unit: AreaUnit) => {
    setAreaUnit(unit);
    try {
      localStorage.setItem(STORAGE_AREA_UNIT_KEY, unit);
    } catch {
      // Ignore storage error
    }
  }, []);

  const fetchMeasurements = useCallback(async (force = false) => {
    if (force) setIsRefreshing(true);
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 15000);
      const res = await fetch(
        force ? '/api/measurements?refresh=1' : '/api/measurements',
        {cache: 'no-store', credentials: 'same-origin', signal: controller.signal}
      );
      clearTimeout(timeout);
      if (!res.ok) {
        throw new Error(`Gagal memuat data (${res.status})`);
      }
      const data = (await res.json()) as MeasurementsApiResponse;
      setMeasurements(data.measurements);
      setSheetMeta({
        fetchedAt: data.fetchedAt,
        source: data.source,
        sheetUrl: data.sheetUrl,
      });
      try {
        localStorage.setItem(
          STORAGE_MEASUREMENTS_CACHE_KEY,
          JSON.stringify(data)
        );
      } catch {
        // Ignore storage quota error
      }
      setLoadError(null);
    } catch (err) {
      const cached = loadCachedMeasurements();
      if (cached && cached.measurements.length > 0) {
        setMeasurements(cached.measurements);
        setSheetMeta({
          fetchedAt: cached.fetchedAt,
          source: cached.source,
          sheetUrl: cached.sheetUrl,
        });
        setLoadError(
          'Mode cache offline aktif — sinkronisasi server gagal dijangkau. Jika diinstal dari URL dev (ais-dev), pasang ulang dari URL Publish/Share (ais-pre).'
        );
      } else {
        const msg =
          err instanceof Error
            ? err.message
            : 'Gagal mengambil data sensor tanah.';
        setLoadError(
          msg.toLowerCase().includes('fetch') || msg.toLowerCase().includes('abort')
            ? 'Gagal terhubung ke server API (/api/measurements). Jika aplikasi diinstal dari link Preview/Dev (ais-dev), buka & pasang dari link hasil Publish agar koneksi server berjalan normal di luar browser.'
            : msg
        );
      }
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchMeasurements(false);

    fetch('/data/peta_wonosobo.json')
      .then((r) => (r.ok ? r.json() : null))
      .then((g: GeoJsonFeatureCollection | null) => setWonosoboGeoJson(g))
      .catch(() => {});

    fetch('/data/peta_desa.json')
      .then((r) => (r.ok ? r.json() : null))
      .then((g: GeoJsonFeatureCollection | null) => setDesaGeoJson(g))
      .catch(() => {});
  }, [fetchMeasurements]);

  const handleAddCrop = (crop: KamusTanaman) => {
    const next = [...customKamus, crop];
    setCustomKamus(next);
    try {
      localStorage.setItem(STORAGE_KAMUS_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage error
    }
  };

  const handleRemoveCrop = (id: string) => {
    const next = customKamus.filter((c) => c.id !== id);
    setCustomKamus(next);
    try {
      localStorage.setItem(STORAGE_KAMUS_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage error
    }
  };

  const handleInspectOnMap = (m: SoilMeasurement) => {
    setSelectedMeasurement(m);
    setActiveTab('peta');
  };

  const handleFocusVillage = (desa: string, kecamatan: string) => {
    setFocusVillageRequest({desa, kecamatan});
    setActiveTab('peta');
  };

  const handleOpenParcelOnMap = (parcel: LandParcel) => {
    setFocusParcelRequest(parcel);
    setActiveTab('peta');
  };

  const handleAnalyzeParcel = (parcel: LandParcel) => {
    setAnalysisParcelId(parcel.id);
    setAnalysisMeasurement(null);
    setActiveTab('analisis');
  };

  const handleAnalyzeMeasurement = (m: SoilMeasurement) => {
    setAnalysisMeasurement(m);
    setAnalysisParcelId(null);
    setActiveTab('analisis');
  };

  const navItems: Array<{
    id: TabId;
    label: string;
    mobileLabel: string;
    icon: typeof MapIcon;
  }> = [
    {id: 'peta', label: 'Peta SIG', mobileLabel: 'Peta', icon: MapIcon},
    {
      id: 'survei',
      label: 'Survei & Alat',
      mobileLabel: 'Survei',
      icon: Bluetooth,
    },
    {
      id: 'analisis',
      label: 'Analisis & Pupuk',
      mobileLabel: 'Analisis',
      icon: Sprout,
    },
    {
      id: 'data',
      label: 'Data & Wilayah',
      mobileLabel: 'Data',
      icon: BarChart3,
    },
    {
      id: 'pengaturan',
      label: 'Kamus & Alat',
      mobileLabel: 'Kamus',
      icon: BookOpen,
    },
  ];

  const isMobileFullMap = activeTab === 'peta';

  return (
    <div
      className={`min-h-screen bg-slate-50 text-slate-900 pt-safe ${
        isMobileFullMap ? 'pb-16 md:pb-6' : 'pb-20 md:pb-6'
      }`}
    >
      {/* 3-Zone Top Bar Contract (Desktop only — mobile uses full viewport + bottom tab bar on all menus) */}
      <header className="sticky top-0 z-30 hidden border-b border-slate-200 bg-white/95 backdrop-blur-xs md:block no-print">
        <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-6 px-4 py-3 sm:px-6">
          {/* Zone 1: Single-line Brand Wordmark + Logo */}
          <a
            href="#peta"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('peta');
            }}
            className="inline-flex items-center gap-2.5 font-display text-lg font-extrabold tracking-tight text-emerald-950 whitespace-nowrap shrink-0"
          >
            <img
              src="/pwa-192x192.png"
              alt="Logo Wildtech SIG"
              className="h-8 w-8 rounded-lg object-cover shadow-xs"
            />
            <span>Wildtech SIG</span>
          </a>

          {/* Zone 2: 5 concise single-line text links */}
          <nav
            aria-label="Navigasi utama"
            className="hidden md:flex items-center gap-5"
          >
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`border-b-2 py-1 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'border-emerald-800 text-emerald-950 font-semibold'
                      : 'border-transparent text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Primary Actions */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() =>
                cloudUser ? void handleSignOutCloud() : void handleSignInGoogle()
              }
              title={
                cloudUser
                  ? `Tersinkronisasi sebagai ${cloudUser.email ?? cloudUser.displayName}. Klik untuk keluar.`
                  : 'Masuk Google untuk sinkronisasi petak lahan & foto lintas HP'
              }
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                cloudUser
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900 hover:bg-emerald-100'
                  : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-100'
              }`}
            >
              <Cloud
                className={`h-3.5 w-3.5 ${
                  cloudSyncing
                    ? 'animate-pulse text-amber-600'
                    : cloudUser
                      ? 'text-emerald-700'
                      : 'text-slate-500'
                }`}
              />
              {cloudUser
                ? cloudUser.displayName?.split(' ')[0] || 'Cloud Aktif'
                : 'Masuk Cloud'}
            </button>
            <PWAInstallButton />
            {sheetMeta?.sheetUrl && (
              <a
                href={sheetMeta.sheetUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-100 whitespace-nowrap shrink-0"
              >
                Sumber Sheet
                <ExternalLink className="h-3.5 w-3.5 text-slate-500" />
              </a>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main
        className={
          isMobileFullMap
            ? 'mx-auto max-w-[1440px] p-0 md:px-6 md:pt-4'
            : 'mx-auto max-w-[1440px] px-4 pt-4 sm:px-6'
        }
      >
        {loadError && (
          <div className="m-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-800 md:mx-0 md:mt-0">
            {loadError}
          </div>
        )}
        {cloudError && (
          <div className="m-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-900 md:mx-0 md:mt-0">
            {cloudError}
          </div>
        )}

        {isLoading ? (
          <div className="space-y-4 p-4 md:p-0">
            <div className="h-14 animate-pulse rounded-xl border border-slate-200 bg-white" />
            <div className="h-[520px] animate-pulse rounded-2xl border border-slate-200 bg-white" />
          </div>
        ) : (
          <>
            {activeTab === 'peta' && (
              <SoilMapView
                measurements={measurements}
                kamusList={kamusList}
                parcels={parcels}
                onParcelsChange={handleParcelsChange}
                areaUnit={areaUnit}
                desaGeoJson={desaGeoJson}
                wonosoboGeoJson={wonosoboGeoJson}
                selectedMeasurement={selectedMeasurement}
                onSelectMeasurement={setSelectedMeasurement}
                onRefresh={() => fetchMeasurements(true)}
                isRefreshing={isRefreshing}
                focusVillageRequest={focusVillageRequest}
                onClearFocusVillage={() => setFocusVillageRequest(null)}
                focusParcelRequest={focusParcelRequest}
                onClearFocusParcel={() => setFocusParcelRequest(null)}
                onAnalyzeParcel={handleAnalyzeParcel}
                onAnalyzeMeasurement={handleAnalyzeMeasurement}
                cloudUser={cloudUser}
                cloudSyncing={cloudSyncing}
                onSignInGoogle={handleSignInGoogle}
                onToggleShareParcel={handleToggleShareParcel}
                onPhotoCountChanged={handlePhotoCountChanged}
              />
            )}

            {activeTab === 'survei' && (
              <SurveyDeviceView
                kamusList={kamusList}
                parcels={parcels}
                onParcelsChange={handleParcelsChange}
                areaUnit={areaUnit}
                onSheetSynced={() => fetchMeasurements(true)}
                onOpenOnMap={handleOpenParcelOnMap}
                onAnalyzeParcel={handleAnalyzeParcel}
                cloudUser={cloudUser}
                onSignInGoogle={handleSignInGoogle}
                onToggleShareParcel={handleToggleShareParcel}
                onPhotoCountChanged={handlePhotoCountChanged}
              />
            )}

            {activeTab === 'analisis' && (
              <AnalysisFertilizerView
                kamusList={kamusList}
                parcels={parcels}
                measurements={measurements}
                areaUnit={areaUnit}
                initialParcelId={analysisParcelId}
                initialMeasurement={analysisMeasurement}
              />
            )}

            {activeTab === 'data' && (
              <DataRegionalView
                measurements={measurements}
                kamusList={kamusList}
                parcels={parcels}
                areaUnit={areaUnit}
                totalVillagesInGeoJson={desaGeoJson?.features?.length ?? 265}
                onFocusVillage={handleFocusVillage}
                onInspectOnMap={handleInspectOnMap}
                onOpenSurvey={() => setActiveTab('survei')}
                onAnalyzeParcel={handleAnalyzeParcel}
                cloudUser={cloudUser}
                cloudSyncing={cloudSyncing}
                onSignInGoogle={handleSignInGoogle}
                onToggleShareParcel={handleToggleShareParcel}
                onOpenParcelOnMap={handleOpenParcelOnMap}
              />
            )}

            {activeTab === 'pengaturan' && (
              <SettingsKamusView
                kamusList={kamusList}
                onAddCrop={handleAddCrop}
                onRemoveCrop={handleRemoveCrop}
                areaUnit={areaUnit}
                onChangeAreaUnit={handleChangeAreaUnit}
                cloudUser={cloudUser}
                cloudSyncing={cloudSyncing}
                onSignInGoogle={handleSignInGoogle}
                onSignOutCloud={handleSignOutCloud}
              />
            )}
          </>
        )}
      </main>

      {/* Mobile Fixed Bottom Tab Bar (5 tabs, <= 15% height cap, 44x44px touch targets) */}
      <nav
        aria-label="Navigasi seluler"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur-md md:hidden pb-safe no-print"
      >
        <div className="grid h-16 grid-cols-5 items-center">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex min-h-[44px] flex-col items-center justify-center gap-1 transition-colors cursor-pointer ${
                  active ? 'text-emerald-900' : 'text-slate-500'
                }`}
              >
                <Icon className="h-5 w-5" strokeWidth={active ? 2.4 : 1.8} />
                <span className="text-[10px] font-semibold tracking-tight whitespace-nowrap">
                  {item.mobileLabel}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      <OfflineIndicator />
    </div>
  );
}
