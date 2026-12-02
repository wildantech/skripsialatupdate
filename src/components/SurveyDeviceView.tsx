import {type User} from 'firebase/auth';
import L from 'leaflet';
import {
  AlertTriangle,
  BatteryCharging,
  Bluetooth,
  BluetoothOff,
  Check,
  CheckCircle2,
  Cloud,
  Compass,
  Crosshair,
  Droplets,
  Gauge,
  Lock,
  Map as MapIcon,
  Maximize2,
  Pencil,
  Plus,
  Radio,
  RefreshCw,
  Save,
  Send,
  Share2,
  Sprout,
  Thermometer,
  Trash2,
  Volume2,
  Zap,
} from 'lucide-react';
import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  analyzeSoilMeasurement,
  findTargetCrop,
  type KamusTanaman,
  recommendSuitableCrops,
} from '../lib/agronomy';
import {
  type BleConnectionHandle,
  type BleSensorPacket,
  connectWildantechBle,
  isWebBluetoothSupported,
} from '../lib/ble';
import {ClippedIdwHeatmapLayer} from '../lib/idwLayer';
import {
  type AreaUnit,
  computeConvexHullWithBuffer,
  formatParcelArea,
  type HeatmapMetric,
  type LandParcel,
  type ParcelSamplePoint,
  summarizeParcelSoil,
} from '../lib/parcels';
import {
  LiveMonitorView,
  type TelemetryHistoryPoint,
} from './LiveMonitorView';
import {ParcelPhotosPanel} from './ParcelPhotosPanel';

interface SurveyDeviceViewProps {
  kamusList: KamusTanaman[];
  parcels: LandParcel[];
  onParcelsChange: (next: LandParcel[]) => void;
  areaUnit: AreaUnit;
  onSheetSynced: () => void;
  onOpenOnMap: (parcel: LandParcel) => void;
  onAnalyzeParcel: (parcel: LandParcel) => void;
  cloudUser: User | null;
  onSignInGoogle: () => void;
  onToggleShareParcel: (parcel: LandParcel) => void;
  onPhotoCountChanged: (parcelId: string, count: number) => void;
}

export const SurveyDeviceView: React.FC<SurveyDeviceViewProps> = ({
  kamusList,
  parcels,
  onParcelsChange,
  areaUnit,
  onSheetSynced,
  onOpenOnMap,
  onAnalyzeParcel,
  cloudUser,
  onSignInGoogle,
  onToggleShareParcel,
  onPhotoCountChanged,
}) => {
  const bleSupported = useMemo(() => isWebBluetoothSupported(), []);
  const bleHandleRef = useRef<BleConnectionHandle | null>(null);

  const [bleStatus, setBleStatus] = useState<
    'disconnected' | 'connecting' | 'connected'
  >('disconnected');
  const [bleDeviceName, setBleDeviceName] = useState<string>('');
  const [bleError, setBleError] = useState<string | null>(null);
  const [lastBlePacket, setLastBlePacket] = useState<BleSensorPacket | null>(
    null
  );
  const [blePacketCount, setBlePacketCount] = useState(0);
  const [telemetryHistory, setTelemetryHistory] = useState<
    TelemetryHistoryPoint[]
  >([]);
  const [showLiveMonitor, setShowLiveMonitor] = useState(false);

  // Phone GPS fallback state
  const [phoneGps, setPhoneGps] = useState<{
    lat: number;
    lon: number;
    accuracy: number;
  } | null>(null);
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);

  // Editable / manual sensor fields (synced from BLE unless user switches to manual edit)
  const [inputMode, setInputMode] = useState<'ble' | 'manual'>('ble');
  const [showManualInputs, setShowManualInputs] = useState(false);
  const [evalCropName, setEvalCropName] = useState<string>('');
  const [valN, setValN] = useState('45');
  const [valP, setValP] = useState('28');
  const [valK, setValK] = useState('78');
  const [valPh, setValPh] = useState('5.8');
  const [valEc, setValEc] = useState('420');
  const [valTemp, setValTemp] = useState('24.5');
  const [valMoist, setValMoist] = useState('48');
  const [manualLat, setManualLat] = useState('-7.36500');
  const [manualLon, setManualLon] = useState('109.90500');

  // Active survey parcel state
  const [selectedParcelId, setSelectedParcelId] = useState<string>(
    () => parcels[0]?.id ?? ''
  );
  const [showNewParcelForm, setShowNewParcelForm] = useState(
    () => parcels.length === 0
  );
  const [newName, setNewName] = useState('');
  const [newOwner, setNewOwner] = useState('');
  const [newCrop, setNewCrop] = useState(kamusList[0]?.nama ?? 'Singkong');

  const [boundaryMode, setBoundaryMode] = useState<'auto_points' | 'manual_poly'>(
    'auto_points'
  );
  const [bufferMeters, setBufferMeters] = useState<number>(8);
  const [previewMetric, setPreviewMetric] = useState<HeatmapMetric>('fertility');
  const [pickCoordOnMap, setPickCoordOnMap] = useState(false);

  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);

  // Mini-map refs
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const idwLayerRef = useRef<ClippedIdwHeatmapLayer | null>(null);
  const polyLayerRef = useRef<L.LayerGroup | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);

  const activeParcel = useMemo(
    () => parcels.find((p) => p.id === selectedParcelId) ?? null,
    [parcels, selectedParcelId]
  );

  // Keep selectedParcelId valid when parcels change
  useEffect(() => {
    if (!selectedParcelId && parcels.length > 0) {
      setSelectedParcelId(parcels[0].id);
    } else if (
      selectedParcelId &&
      !parcels.some((p) => p.id === selectedParcelId)
    ) {
      setSelectedParcelId(parcels[0]?.id ?? '');
    }
  }, [parcels, selectedParcelId]);

  // Cleanup BLE connection on unmount
  useEffect(() => {
    return () => {
      bleHandleRef.current?.disconnect();
    };
  }, []);

  // Automatically fetch Phone GPS once on mount for quick readiness
  const handleRefreshPhoneGps = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsError('Perangkat/browser tidak mendukung GPS.');
      return;
    }
    setGpsLoading(true);
    setGpsError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const next = {
          lat: pos.coords.latitude,
          lon: pos.coords.longitude,
          accuracy: Math.round(pos.coords.accuracy),
        };
        setPhoneGps(next);
        setManualLat(next.lat.toFixed(6));
        setManualLon(next.lon.toFixed(6));
        setGpsLoading(false);
        if (mapRef.current && (!activeParcel || activeParcel.samples.length === 0)) {
          mapRef.current.setView([next.lat, next.lon], 18);
        }
      },
      (err) => {
        setGpsLoading(false);
        setGpsError(`GPS HP tidak tersedia: ${err.message}`);
      },
      {enableHighAccuracy: true, timeout: 10000, maximumAge: 5000}
    );
  };

  useEffect(() => {
    handleRefreshPhoneGps();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleConnectBle = async () => {
    setBleError(null);
    setBleStatus('connecting');
    try {
      const handle = await connectWildantechBle({
        onReading: (packet) => {
          setLastBlePacket(packet);
          setBlePacketCount((c) => c + 1);
          setTelemetryHistory((prev) => [
            ...prev.slice(-29),
            {
              ts: Date.now(),
              n: packet.n,
              p: packet.p,
              k: packet.k,
              ph: packet.ph,
              moist: packet.moist,
              temp: packet.temp,
              ec: packet.ec,
            },
          ]);
          setInputMode('ble');
          setValN(String(Math.round(packet.n)));
          setValP(String(Math.round(packet.p)));
          setValK(String(Math.round(packet.k)));
          setValPh(packet.ph.toFixed(1));
          setValEc(String(Math.round(packet.ec)));
          setValTemp(packet.temp.toFixed(1));
          setValMoist(packet.moist.toFixed(1));
          if (packet.lat !== null && packet.lon !== null) {
            setManualLat(packet.lat.toFixed(6));
            setManualLon(packet.lon.toFixed(6));
          }
        },
        onDisconnect: () => {
          setBleStatus('disconnected');
          setBleDeviceName('');
          setShowLiveMonitor(false);
          bleHandleRef.current = null;
        },
      });
      bleHandleRef.current = handle;
      setBleDeviceName(handle.deviceName);
      setBleStatus('connected');
      setShowLiveMonitor(true);
    } catch (err) {
      setBleStatus('disconnected');
      setBleError(
        err instanceof Error
          ? err.message
          : 'Gagal terhubung ke probe Wildtech.'
      );
    }
  };

  const handleDisconnectBle = () => {
    bleHandleRef.current?.disconnect();
    bleHandleRef.current = null;
    setBleStatus('disconnected');
    setBleDeviceName('');
    setShowLiveMonitor(false);
  };

  const handleSendBleCommand = async (cmd: string) => {
    try {
      await bleHandleRef.current?.sendCommand(cmd);
    } catch (err) {
      setBleError(
        err instanceof Error ? err.message : 'Gagal mengirim perintah ke alat.'
      );
    }
  };

  // Resolved coordinate to use when recording a sample
  const resolvedCoord = useMemo(() => {
    if (
      inputMode === 'ble' &&
      lastBlePacket?.gpsValid &&
      lastBlePacket.lat !== null &&
      lastBlePacket.lon !== null
    ) {
      return {
        lat: lastBlePacket.lat,
        lon: lastBlePacket.lon,
        label: 'GPS Alat ESP32',
      };
    }
    const mLat = Number(manualLat);
    const mLon = Number(manualLon);
    if (
      inputMode === 'manual' &&
      Number.isFinite(mLat) &&
      Number.isFinite(mLon) &&
      Math.abs(mLat) > 0.1
    ) {
      return {lat: mLat, lon: mLon, label: 'Koordinat Peta / Manual'};
    }
    if (phoneGps) {
      return {
        lat: phoneGps.lat,
        lon: phoneGps.lon,
        label: `GPS HP (±${phoneGps.accuracy}m)`,
      };
    }
    return {
      lat: Number.isFinite(mLat) ? mLat : -7.365,
      lon: Number.isFinite(mLon) ? mLon : 109.905,
      label: 'Koordinat Default (Seret Pin di Peta)',
    };
  }, [inputMode, lastBlePacket, manualLat, manualLon, phoneGps]);

  const handleCreateSurveyParcel = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName =
      newName.trim() || `Petak Survei #${parcels.length + 1}`;
    const newParcel: LandParcel = {
      id: `parcel-${Date.now()}`,
      name: cleanName,
      owner: newOwner.trim() || undefined,
      targetCrop: newCrop || 'Singkong',
      coordinates: [],
      samples: [],
      createdAt: new Date().toISOString(),
      source: 'auto_points',
      syncedToSheet: false,
      uid: cloudUser?.uid,
      isShared: true,
      photoCount: 0,
      syncedToCloud: Boolean(cloudUser),
    };
    const next = [newParcel, ...parcels];
    onParcelsChange(next);
    setSelectedParcelId(newParcel.id);
    setBoundaryMode('auto_points');
    setShowNewParcelForm(false);
    setNewName('');
    setNewOwner('');
  };

  const updateActiveParcel = (updated: LandParcel) => {
    const next = parcels.map((p) => (p.id === updated.id ? updated : p));
    onParcelsChange(next);
  };

  const handleRecordSamplePoint = () => {
    setSyncMessage(null);
    let targetParcel = activeParcel;

    // Auto-create parcel if none selected
    if (!targetParcel) {
      const created: LandParcel = {
        id: `parcel-${Date.now()}`,
        name: `Petak Survei #${parcels.length + 1}`,
        targetCrop: newCrop || 'Singkong',
        coordinates: [],
        samples: [],
        createdAt: new Date().toISOString(),
        source: 'auto_points',
        syncedToSheet: false,
        uid: cloudUser?.uid,
        isShared: true,
        photoCount: 0,
        syncedToCloud: Boolean(cloudUser),
      };
      targetParcel = created;
      const newPoint: ParcelSamplePoint = {
        id: `pt-${Date.now()}`,
        lat: resolvedCoord.lat,
        lon: resolvedCoord.lon,
        n: Number(valN) || 0,
        p: Number(valP) || 0,
        k: Number(valK) || 0,
        ph: Number(valPh) || 0,
        ec: Number(valEc) || 0,
        temp: Number(valTemp) || 0,
        moist: Number(valMoist) || 0,
        recordedAt: new Date().toISOString().slice(0, 19).replace('T', ' '),
        source: inputMode === 'ble' && bleStatus === 'connected' ? 'ble' : 'manual',
      };
      created.samples = [newPoint];
      created.coordinates = computeConvexHullWithBuffer(
        [[newPoint.lat, newPoint.lon]],
        bufferMeters
      );
      onParcelsChange([created, ...parcels]);
      setSelectedParcelId(created.id);
      setShowNewParcelForm(false);
      return;
    }

    const newPoint: ParcelSamplePoint = {
      id: `pt-${Date.now()}`,
      lat: resolvedCoord.lat,
      lon: resolvedCoord.lon,
      n: Number(valN) || 0,
      p: Number(valP) || 0,
      k: Number(valK) || 0,
      ph: Number(valPh) || 0,
      ec: Number(valEc) || 0,
      temp: Number(valTemp) || 0,
      moist: Number(valMoist) || 0,
      recordedAt: new Date().toISOString().slice(0, 19).replace('T', ' '),
      source: inputMode === 'ble' && bleStatus === 'connected' ? 'ble' : 'manual',
    };

    const nextSamples = [...targetParcel.samples, newPoint];
    const shouldAutoHull =
      boundaryMode === 'auto_points' || targetParcel.coordinates.length < 3;
    const nextCoords = shouldAutoHull
      ? computeConvexHullWithBuffer(
          nextSamples.map((s) => [s.lat, s.lon] as [number, number]),
          bufferMeters
        )
      : targetParcel.coordinates;

    updateActiveParcel({
      ...targetParcel,
      samples: nextSamples,
      coordinates: nextCoords,
      syncedToSheet: false,
      source: shouldAutoHull ? 'auto_points' : targetParcel.source,
    });
  };

  const handleRebuildAutoHull = (buf = bufferMeters) => {
    if (!activeParcel || activeParcel.samples.length === 0) return;
    const nextCoords = computeConvexHullWithBuffer(
      activeParcel.samples.map((s) => [s.lat, s.lon] as [number, number]),
      buf
    );
    updateActiveParcel({
      ...activeParcel,
      coordinates: nextCoords,
      source: 'auto_points',
    });
  };

  const handleDeleteSample = (sampleId: string) => {
    if (!activeParcel) return;
    const nextSamples = activeParcel.samples.filter((s) => s.id !== sampleId);
    const nextCoords =
      boundaryMode === 'auto_points' || activeParcel.source === 'auto_points'
        ? computeConvexHullWithBuffer(
            nextSamples.map((s) => [s.lat, s.lon] as [number, number]),
            bufferMeters
          )
        : activeParcel.coordinates;
    updateActiveParcel({
      ...activeParcel,
      samples: nextSamples,
      coordinates: nextCoords,
    });
  };

  const handleSyncToGoogleSheets = async () => {
    if (!activeParcel || activeParcel.samples.length === 0) return;
    setSyncing(true);
    setSyncMessage(null);
    try {
      const idGrup = Math.floor(Date.now() / 1000) % 100000;
      const res = await fetch('/api/sync-sheet', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          id_grup: idGrup,
          data_sensor: activeParcel.samples.map((s) => ({
            waktu: s.recordedAt,
            tanaman: activeParcel.targetCrop || 'Singkong',
            lat: s.lat,
            lng: s.lon,
            n: s.n,
            p: s.p,
            k: s.k,
            ph: s.ph,
            moist: s.moist,
            ec: s.ec,
            temp: s.temp,
          })),
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        sentCount?: number;
      };
      if (!res.ok || !json.ok) {
        throw new Error(json.error || `Gagal sinkron (${res.status})`);
      }
      updateActiveParcel({...activeParcel, syncedToSheet: true});
      setSyncMessage({
        type: 'ok',
        text: `${json.sentCount ?? activeParcel.samples.length} titik berhasil dikirim ke Google Sheets.`,
      });
      onSheetSynced();
    } catch (err) {
      setSyncMessage({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'Gagal mengirim data ke Google Sheets.',
      });
    } finally {
      setSyncing(false);
    }
  };

  // Initialize Survey Mini-Map once
  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: [-7.38, 109.91],
      zoom: 17,
      maxZoom: 22,
      zoomControl: true,
    });

    L.tileLayer('https://mt{s}.google.com/vt/lyrs=y&x={x}&y={y}&z={z}', {
      attribution: '&copy; Google Satellite',
      subdomains: ['0', '1', '2', '3'],
      maxNativeZoom: 20,
      maxZoom: 22,
    }).addTo(map);

    const polyGroup = L.layerGroup().addTo(map);
    const markersGroup = L.layerGroup().addTo(map);

    mapRef.current = map;
    polyLayerRef.current = polyGroup;
    markersLayerRef.current = markersGroup;

    return () => {
      map.remove();
      mapRef.current = null;
      idwLayerRef.current = null;
      polyLayerRef.current = null;
      markersLayerRef.current = null;
    };
  }, []);

  // Tap map to pick coordinate when pickCoordOnMap is active
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.getContainer().style.cursor = pickCoordOnMap ? 'crosshair' : '';
    if (!pickCoordOnMap) return;

    const onClick = (e: L.LeafletMouseEvent) => {
      setInputMode('manual');
      setManualLat(e.latlng.lat.toFixed(6));
      setManualLon(e.latlng.lng.toFixed(6));
      setPickCoordOnMap(false);
    };
    map.on('click', onClick);
    return () => {
      map.off('click', onClick);
      map.getContainer().style.cursor = '';
    };
  }, [pickCoordOnMap]);

  // Render active parcel polygon, clipped IDW preview, and draggable sample markers
  useEffect(() => {
    const map = mapRef.current;
    const polyGroup = polyLayerRef.current;
    const markersGroup = markersLayerRef.current;
    if (!map || !polyGroup || !markersGroup) return;

    polyGroup.clearLayers();
    markersGroup.clearLayers();

    if (!activeParcel) {
      if (idwLayerRef.current) {
        map.removeLayer(idwLayerRef.current);
        idwLayerRef.current = null;
      }
      return;
    }

    const {target: targetCrop} = findTargetCrop(
      activeParcel.targetCrop || 'Singkong',
      kamusList
    );

    if (
      activeParcel.coordinates.length >= 3 &&
      activeParcel.samples.length > 0
    ) {
      const idwInput = [
        {
          id: activeParcel.id,
          coordinates: activeParcel.coordinates,
          targetCrop,
          samples: activeParcel.samples,
        },
      ];
      if (!idwLayerRef.current) {
        const layer = new ClippedIdwHeatmapLayer(idwInput, previewMetric, 0.72);
        layer.addTo(map);
        idwLayerRef.current = layer;
      } else {
        idwLayerRef.current.setData(idwInput, previewMetric);
      }
    } else if (idwLayerRef.current) {
      map.removeLayer(idwLayerRef.current);
      idwLayerRef.current = null;
    }

    if (activeParcel.coordinates.length >= 3) {
      L.polygon(activeParcel.coordinates, {
        color: '#FFFFFF',
        weight: 2.5,
        fillOpacity: 0.04,
      }).addTo(polyGroup);
    }

    activeParcel.samples.forEach((s, idx) => {
      const marker = L.marker([s.lat, s.lon], {
        draggable: true,
        title: `Titik #${idx + 1} (Seret untuk koreksi posisi GPS)`,
      });

      marker.bindTooltip(
        `<div style="font-size:11px;"><strong>Titik #${idx + 1}</strong> (seret untuk geser)<br/>N:${s.n} P:${s.p} K:${s.k} · pH ${s.ph.toFixed(1)}</div>`,
        {direction: 'top'}
      );

      marker.on('dragend', (ev) => {
        const ll = (ev.target as L.Marker).getLatLng();
        const updatedSamples = activeParcel.samples.map((pt) =>
          pt.id === s.id ? {...pt, lat: ll.lat, lon: ll.lng} : pt
        );
        const updatedCoords =
          boundaryMode === 'auto_points' ||
          activeParcel.source === 'auto_points'
            ? computeConvexHullWithBuffer(
                updatedSamples.map((pt) => [pt.lat, pt.lon] as [number, number]),
                bufferMeters
              )
            : activeParcel.coordinates;
        updateActiveParcel({
          ...activeParcel,
          samples: updatedSamples,
          coordinates: updatedCoords,
        });
      });

      marker.addTo(markersGroup);
    });

    // Fit map gently when parcel has coordinates
    if (activeParcel.coordinates.length >= 3) {
      map.fitBounds(L.latLngBounds(activeParcel.coordinates).pad(0.35), {
        maxZoom: 19,
      });
    } else if (activeParcel.samples.length > 0) {
      const last = activeParcel.samples[activeParcel.samples.length - 1];
      map.setView([last.lat, last.lon], 18);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeParcel, previewMetric, kamusList, boundaryMode, bufferMeters]);

  const activeSummary = useMemo(() => {
    if (!activeParcel) return null;
    return summarizeParcelSoil(activeParcel, activeParcel.samples);
  }, [activeParcel]);

  const numN = Number(valN) || 0;
  const numP = Number(valP) || 0;
  const numK = Number(valK) || 0;
  const numPh = Number(valPh) || 0;
  const numMoist = Number(valMoist) || 0;
  const numTemp = Number(valTemp) || 0;
  const numEc = Number(valEc) || 0;

  const activeEvalCrop =
    evalCropName || activeParcel?.targetCrop || kamusList[0]?.nama || 'Singkong';

  const liveAnalysis = useMemo(
    () =>
      analyzeSoilMeasurement(
        {n: numN, p: numP, k: numK, ph: numPh, tanaman: activeEvalCrop},
        kamusList
      ),
    [numN, numP, numK, numPh, activeEvalCrop, kamusList]
  );

  const liveTopCrops = useMemo(
    () =>
      recommendSuitableCrops(
        {
          n: numN,
          p: numP,
          k: numK,
          ph: numPh,
          temp: numTemp,
          moist: numMoist,
          mdpl: activeParcel?.elevationMdpl ?? null,
        },
        kamusList
      ).slice(0, 3),
    [
      numN,
      numP,
      numK,
      numPh,
      numTemp,
      numMoist,
      activeParcel?.elevationMdpl,
      kamusList,
    ]
  );

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* LEFT COLUMN: Connect Card (auto-hidden when connected) -> Live Sensor Telemetry -> Instant Recommendation -> Coordinate Source -> Record CTA */}
        <div className="space-y-4 lg:col-span-5">
          {/* BLE Device Connection Card (hidden automatically once connected) */}
          {bleStatus !== 'connected' && (
            <section className="rounded-2xl border border-slate-200 bg-white p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <BluetoothOff className="h-4 w-4 text-slate-400" />
                    <h2 className="text-base font-bold text-slate-900">
                      Koneksi Alat ESP32 (Bluetooth BLE)
                    </h2>
                  </div>
                  <p className="mt-1 text-xs text-slate-600">
                    Hubungkan probe tanah Wildtech langsung via Web Bluetooth
                    tanpa kabel.
                  </p>
                </div>

                <button
                  type="button"
                  disabled={!bleSupported || bleStatus === 'connecting'}
                  onClick={handleConnectBle}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-900 px-3.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
                >
                  <Bluetooth className="h-3.5 w-3.5" />
                  {bleStatus === 'connecting'
                    ? 'Menghubungkan...'
                    : 'Hubungkan Alat'}
                </button>
              </div>

              {!bleSupported && (
                <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-relaxed text-amber-900">
                  Browser ini belum mendukung Web Bluetooth (umumnya terjadi di
                  iOS Safari atau Firefox). Gunakan Google Chrome di
                  Android/Desktop, atau gunakan tombol Edit Manual di bawah
                  untuk survei lapangan.
                </p>
              )}

              {bleError && (
                <p className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                  {bleError}
                </p>
              )}
            </section>
          )}

          {/* 1. Sensor Telemetry Dashboard Card */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5">
            {bleStatus === 'connected' && (
              <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/80 px-3 py-2 text-xs">
                <div className="flex flex-wrap items-center gap-2.5 text-emerald-950">
                  <span className="inline-flex items-center gap-1.5 font-semibold">
                    <Bluetooth className="h-3.5 w-3.5 text-emerald-700" />
                    {bleDeviceName || 'Wildtech Probe'}
                  </span>
                  <span className="text-slate-300">·</span>
                  <span className="inline-flex items-center gap-1 font-medium text-emerald-800">
                    <Radio className="h-3.5 w-3.5 text-emerald-700" />
                    Live
                  </span>
                  {lastBlePacket?.bat !== undefined && (
                    <>
                      <span className="text-slate-300">·</span>
                      <span className="inline-flex items-center gap-1 font-mono-data font-semibold">
                        <BatteryCharging className="h-3.5 w-3.5 text-emerald-700" />
                        {lastBlePacket.bat}%
                      </span>
                    </>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setShowLiveMonitor(true)}
                    className="inline-flex items-center gap-1 rounded-md bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-slate-800 cursor-pointer"
                  >
                    <Maximize2 className="h-3 w-3 text-emerald-400" />
                    Monitor Live
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSendBleCommand('READ_NOW')}
                    className="rounded-md border border-emerald-300 bg-white px-2 py-1 text-[11px] font-semibold text-emerald-900 hover:bg-emerald-50 cursor-pointer"
                  >
                    Baca Ulang
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSendBleCommand('BEEP')}
                    className="inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-white px-2 py-1 text-[11px] font-semibold text-emerald-900 hover:bg-emerald-50 cursor-pointer"
                  >
                    <Volume2 className="h-3 w-3" />
                    Beep
                  </button>
                  <button
                    type="button"
                    onClick={handleDisconnectBle}
                    className="rounded-md border border-red-200 bg-white px-2 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-50 cursor-pointer"
                  >
                    Putuskan
                  </button>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Pembacaan 7 Parameter Tanah
                </h3>
                <p className="text-[11px] text-slate-500">
                  {inputMode === 'ble' && bleStatus === 'connected'
                    ? 'Telemetry real-time dari probe sensor NPK.'
                    : 'Pemantauan N, P, K, pH, Kelembapan, Suhu & EC.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {bleStatus !== 'connected' && (
                  <button
                    type="button"
                    onClick={() => setShowLiveMonitor(true)}
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-slate-900 px-2.5 text-[11px] font-semibold text-white hover:bg-slate-800 cursor-pointer"
                  >
                    <Maximize2 className="h-3 w-3 text-emerald-400" />
                    Monitor Live
                  </button>
                )}
                <select
                  aria-label="Acuan Tanaman Evaluasi"
                  value={activeEvalCrop}
                  onChange={(e) => setEvalCropName(e.target.value)}
                  className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2 text-[11px] font-semibold text-slate-800 focus:border-emerald-700 focus:outline-none cursor-pointer"
                >
                  {kamusList.map((k) => (
                    <option key={k.id} value={k.nama}>
                      Acuan: {k.nama}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => setShowManualInputs((v) => !v)}
                  className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-[11px] font-semibold cursor-pointer ${
                    showManualInputs
                      ? 'border-emerald-700 bg-emerald-900 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <Pencil className="h-3 w-3" />
                  {showManualInputs ? 'Selesai' : 'Edit'}
                </button>
              </div>
            </div>

            {/* Hero 3 NPK Parameter Cards */}
            <div className="mt-3.5 grid grid-cols-3 gap-2.5">
              {[
                {
                  key: 'N',
                  label: 'Nitrogen',
                  val: numN,
                  target: liveAnalysis.target.n,
                },
                {
                  key: 'P',
                  label: 'Fosfor',
                  val: numP,
                  target: liveAnalysis.target.p,
                },
                {
                  key: 'K',
                  label: 'Kalium',
                  val: numK,
                  target: liveAnalysis.target.k,
                },
              ].map((npk) => {
                const ratio = npk.target > 0 ? npk.val / npk.target : 1;
                const pct = Math.max(0, Math.min(100, Math.round(ratio * 100)));
                const isLow = ratio < 0.55;
                const isMid = ratio >= 0.55 && ratio < 1;
                const barColor = isLow
                  ? 'bg-red-600'
                  : isMid
                    ? 'bg-amber-500'
                    : 'bg-emerald-600';
                const statusColor = isLow
                  ? 'text-red-700'
                  : isMid
                    ? 'text-amber-700'
                    : 'text-emerald-700';
                const deficit = Math.max(0, Math.round(npk.target - npk.val));

                return (
                  <div
                    key={npk.key}
                    className="rounded-xl border border-slate-200 bg-slate-50/70 p-3"
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[11px] font-semibold text-slate-600">
                        {npk.label} ({npk.key})
                      </span>
                    </div>
                    <div className="mt-1 flex items-baseline gap-1">
                      <span className="font-mono-data text-2xl font-extrabold tracking-tight text-slate-900">
                        {npk.val.toFixed(0)}
                      </span>
                      <span className="font-mono-data text-[10px] text-slate-500">
                        /{npk.target}
                      </span>
                    </div>
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                      <div
                        className={`h-full rounded-full transition-all ${barColor}`}
                        style={{width: `${pct}%`}}
                      />
                    </div>
                    <p
                      className={`mt-1.5 font-mono-data text-[10px] font-semibold ${statusColor}`}
                    >
                      {deficit > 0 ? `Kurang ${deficit} mg/kg` : 'Memenuhi'}
                    </p>
                  </div>
                );
              })}
            </div>

            {/* Secondary 4 Physical/Chemical Metrics */}
            <div className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
              <div className="rounded-xl border border-slate-200 bg-white p-2.5">
                <div className="flex items-center gap-1 text-[11px] font-medium text-slate-500">
                  <Gauge className="h-3.5 w-3.5 text-emerald-700" />
                  pH Tanah
                </div>
                <p className="mt-1 font-mono-data text-lg font-bold text-slate-900">
                  {numPh.toFixed(1)}
                </p>
                <p
                  className={`text-[10px] font-semibold ${
                    liveAnalysis.phCondition === 'Optimal'
                      ? 'text-emerald-700'
                      : 'text-amber-700'
                  }`}
                >
                  {liveAnalysis.phCondition}
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-2.5">
                <div className="flex items-center gap-1 text-[11px] font-medium text-slate-500">
                  <Droplets className="h-3.5 w-3.5 text-sky-600" />
                  Lembap
                </div>
                <p className="mt-1 font-mono-data text-lg font-bold text-slate-900">
                  {numMoist.toFixed(0)}
                  <span className="text-xs font-medium text-slate-500">%</span>
                </p>
                <p className="text-[10px] text-slate-500">
                  {numMoist < liveAnalysis.target.moistMin
                    ? 'Agak kering'
                    : numMoist > liveAnalysis.target.moistMax
                      ? 'Sangat basah'
                      : 'Ideal'}
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-2.5">
                <div className="flex items-center gap-1 text-[11px] font-medium text-slate-500">
                  <Thermometer className="h-3.5 w-3.5 text-amber-600" />
                  Suhu
                </div>
                <p className="mt-1 font-mono-data text-lg font-bold text-slate-900">
                  {numTemp.toFixed(1)}
                  <span className="text-xs font-medium text-slate-500">°C</span>
                </p>
                <p className="text-[10px] text-slate-500">Suhu tanah</p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-2.5">
                <div className="flex items-center gap-1 text-[11px] font-medium text-slate-500">
                  <Zap className="h-3.5 w-3.5 text-violet-600" />
                  EC
                </div>
                <p className="mt-1 font-mono-data text-lg font-bold text-slate-900">
                  {numEc.toFixed(0)}
                </p>
                <p className="text-[10px] text-slate-500">µS/cm</p>
              </div>
            </div>

            {/* Optional Expandable Manual Numeric Inputs */}
            {showManualInputs && (
              <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div className="mb-2 flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-slate-700">
                    Koreksi Nilai Manual
                  </span>
                  {bleStatus === 'connected' && (
                    <button
                      type="button"
                      onClick={() => setInputMode('ble')}
                      className="font-semibold text-emerald-800 hover:underline cursor-pointer"
                    >
                      Gunakan Stream BLE
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-4 gap-2">
                  {[
                    {label: 'N', val: valN, set: setValN, step: '1'},
                    {label: 'P', val: valP, set: setValP, step: '1'},
                    {label: 'K', val: valK, set: setValK, step: '1'},
                    {label: 'pH', val: valPh, set: setValPh, step: '0.1'},
                    {label: 'Moist%', val: valMoist, set: setValMoist, step: '1'},
                    {label: 'Suhu°C', val: valTemp, set: setValTemp, step: '0.1'},
                    {label: 'EC µS', val: valEc, set: setValEc, step: '1'},
                  ].map((item) => (
                    <div key={item.label}>
                      <label className="mb-0.5 block text-[10px] font-medium text-slate-600">
                        {item.label}
                      </label>
                      <input
                        type="number"
                        step={item.step}
                        value={item.val}
                        onChange={(e) => {
                          setInputMode('manual');
                          item.set(e.target.value);
                        }}
                        className="h-8 w-full rounded-lg border border-slate-200 bg-white px-2 font-mono-data text-xs font-semibold text-slate-900 focus:border-emerald-700 focus:outline-none"
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* 2. Live Recommendation Card (DIRECTLY BELOW Sensor Readings) */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                {liveAnalysis.status === 'optimal' ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0" />
                ) : (
                  <AlertTriangle
                    className={`h-4 w-4 shrink-0 ${
                      liveAnalysis.status === 'kritis'
                        ? 'text-red-600'
                        : 'text-amber-600'
                    }`}
                  />
                )}
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Rekomendasi Instan ({activeEvalCrop})
                  </h3>
                  <p
                    className={`text-xs font-semibold ${
                      liveAnalysis.status === 'optimal'
                        ? 'text-emerald-700'
                        : liveAnalysis.status === 'kritis'
                          ? 'text-red-700'
                          : 'text-amber-700'
                    }`}
                  >
                    Status: {liveAnalysis.statusLabel}
                  </p>
                </div>
              </div>
            </div>

            {/* Recommended Crops based on current reading */}
            <div className="mt-3">
              <p className="text-[11px] font-semibold text-slate-600">
                Tanaman Paling Cocok untuk Pembacaan Ini
              </p>
              <div className="mt-1.5 grid grid-cols-3 gap-2">
                {liveTopCrops.map((item, idx) => {
                  const isCurrent =
                    item.crop.nama.toLowerCase() ===
                    activeEvalCrop.toLowerCase();
                  return (
                    <button
                      key={item.crop.id}
                      type="button"
                      onClick={() => setEvalCropName(item.crop.nama)}
                      className={`rounded-xl border p-2 text-left transition-colors cursor-pointer ${
                        isCurrent
                          ? 'border-emerald-700 bg-emerald-50'
                          : 'border-slate-200 bg-slate-50/70 hover:bg-slate-100'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[10px] font-semibold text-slate-500">
                          #{idx + 1}
                        </span>
                        <span className="font-mono-data text-xs font-bold text-emerald-800">
                          {item.score}%
                        </span>
                      </div>
                      <p className="mt-0.5 truncate text-xs font-bold text-slate-900">
                        {item.crop.nama}
                      </p>
                      <p className="truncate text-[10px] text-slate-500">
                        {item.tier}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Fertilizer Dose Guidance */}
            <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
              <p className="text-[11px] font-semibold text-slate-700">
                Acuan Koreksi Pupuk ({activeEvalCrop})
              </p>
              <div className="mt-2 grid grid-cols-3 gap-2 text-center">
                <div className="rounded-lg border border-slate-200 bg-white py-1.5">
                  <span className="block text-[10px] text-slate-500">Urea</span>
                  <span className="font-mono-data text-xs font-bold text-slate-900">
                    +{liveAnalysis.ureaGram} g
                  </span>
                </div>
                <div className="rounded-lg border border-slate-200 bg-white py-1.5">
                  <span className="block text-[10px] text-slate-500">
                    SP-36
                  </span>
                  <span className="font-mono-data text-xs font-bold text-slate-900">
                    +{liveAnalysis.sp36Gram} g
                  </span>
                </div>
                <div className="rounded-lg border border-slate-200 bg-white py-1.5">
                  <span className="block text-[10px] text-slate-500">KCl</span>
                  <span className="font-mono-data text-xs font-bold text-slate-900">
                    +{liveAnalysis.kclGram} g
                  </span>
                </div>
              </div>
              <p className="mt-2 text-[11px] leading-relaxed text-slate-600">
                {liveAnalysis.phCondition !== 'Optimal'
                  ? liveAnalysis.phAction
                  : liveAnalysis.summaryNotes[0]}
              </p>
            </div>
          </section>

          {/* 3. Coordinate Source Card (BELOW Recommendation Card) */}
          <section className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                <Compass className="h-3.5 w-3.5 text-emerald-700" />
                <span>Sumber Lokasi: {resolvedCoord.label}</span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleRefreshPhoneGps}
                  disabled={gpsLoading}
                  className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  <Crosshair className="h-3 w-3" />
                  {gpsLoading ? 'Mengunci...' : 'GPS HP'}
                </button>
                <button
                  type="button"
                  onClick={() => setPickCoordOnMap((v) => !v)}
                  className={`inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] font-semibold cursor-pointer ${
                    pickCoordOnMap
                      ? 'border-emerald-700 bg-emerald-900 text-white'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {pickCoordOnMap ? 'Ketuk Peta...' : 'Pilih di Peta'}
                </button>
              </div>
            </div>

            <div className="mt-2.5 grid grid-cols-2 gap-2">
              <input
                type="text"
                value={manualLat}
                onChange={(e) => {
                  setInputMode('manual');
                  setManualLat(e.target.value);
                }}
                aria-label="Latitude"
                className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2.5 font-mono-data text-[11px] text-slate-800"
              />
              <input
                type="text"
                value={manualLon}
                onChange={(e) => {
                  setInputMode('manual');
                  setManualLon(e.target.value);
                }}
                aria-label="Longitude"
                className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2.5 font-mono-data text-[11px] text-slate-800"
              />
            </div>
            {gpsError && (
              <p className="mt-1.5 text-[11px] text-amber-800">{gpsError}</p>
            )}

            <button
              type="button"
              onClick={handleRecordSamplePoint}
              className="mt-3.5 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-emerald-900 text-xs font-bold text-white transition-colors hover:bg-emerald-800 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              Rekam Titik Tancap ke Petak Lahan
            </button>
          </section>
        </div>

        {/* RIGHT COLUMN: Survey Plot Builder + Live Clipped IDW Mini-Map */}
        <div className="space-y-4 lg:col-span-7">
          <section className="rounded-2xl border border-slate-200 bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Sesi Pemetaan Petak &amp; Gradasi IDW
                </h2>
                <p className="text-xs text-slate-500">
                  Rekam beberapa titik tancap agar batas lahan dan gradasi warna
                  IDW terbentuk otomatis.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowNewParcelForm((v) => !v)}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5 text-emerald-700" />
                Petak Baru
              </button>
            </div>

            {showNewParcelForm && (
              <form
                onSubmit={handleCreateSurveyParcel}
                className="mt-3 grid grid-cols-1 gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/50 p-3.5 sm:grid-cols-3"
              >
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Nama Petak (mis. Blok Timur)"
                  className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs"
                />
                <input
                  type="text"
                  value={newOwner}
                  onChange={(e) => setNewOwner(e.target.value)}
                  placeholder="Pemilik (opsional)"
                  className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs"
                />
                <div className="flex gap-2">
                  <select
                    value={newCrop}
                    onChange={(e) => setNewCrop(e.target.value)}
                    className="h-9 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium"
                  >
                    {kamusList.map((k) => (
                      <option key={k.id} value={k.nama}>
                        {k.nama}
                      </option>
                    ))}
                  </select>
                  <button
                    type="submit"
                    className="inline-flex h-9 items-center gap-1 rounded-lg bg-emerald-900 px-3 text-xs font-semibold text-white hover:bg-emerald-800 cursor-pointer"
                  >
                    <Check className="h-3.5 w-3.5" />
                    Buat
                  </button>
                </div>
              </form>
            )}

            {/* Parcel Selector + Boundary Mode Controls */}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <select
                value={selectedParcelId}
                onChange={(e) => setSelectedParcelId(e.target.value)}
                className="h-9 min-w-[200px] flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-900"
              >
                {parcels.length === 0 ? (
                  <option value="">
                    -- Belum ada petak (otomatis dibuat saat Rekam Titik) --
                  </option>
                ) : (
                  parcels.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.samples.length} titik ·{' '}
                      {p.targetCrop || 'Singkong'})
                    </option>
                  ))
                )}
              </select>

              <div className="flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-[11px] font-medium">
                <button
                  type="button"
                  onClick={() => setBoundaryMode('auto_points')}
                  className={`rounded-md px-2.5 py-1 cursor-pointer ${
                    boundaryMode === 'auto_points'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600'
                  }`}
                >
                  Auto-Batas Titik
                </button>
                <button
                  type="button"
                  onClick={() => setBoundaryMode('manual_poly')}
                  className={`rounded-md px-2.5 py-1 cursor-pointer ${
                    boundaryMode === 'manual_poly'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600'
                  }`}
                >
                  Pertahankan Poligon
                </button>
              </div>

              {boundaryMode === 'auto_points' && (
                <select
                  aria-label="Buffer batas"
                  value={bufferMeters}
                  onChange={(e) => {
                    const nextBuf = Number(e.target.value);
                    setBufferMeters(nextBuf);
                    handleRebuildAutoHull(nextBuf);
                  }}
                  className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-700"
                >
                  <option value={5}>Margin +5m</option>
                  <option value={8}>Margin +8m</option>
                  <option value={12}>Margin +12m</option>
                  <option value={20}>Margin +20m</option>
                </select>
              )}
            </div>

            {/* Satellite Mini-Map with Live Clipped IDW Preview */}
            <div className="relative mt-3 h-[300px] w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-200">
              <div ref={mapContainerRef} className="h-full w-full" />

              <div className="absolute top-2.5 right-2.5 z-10 flex items-center gap-1 rounded-lg border border-slate-200 bg-white/95 p-1 shadow-sm backdrop-blur-xs">
                {(['fertility', 'n', 'p', 'k', 'ph'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setPreviewMetric(m)}
                    className={`rounded px-2 py-0.5 text-[10px] font-semibold cursor-pointer ${
                      previewMetric === m
                        ? 'bg-emerald-900 text-white'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {m === 'fertility' ? 'Skor' : m.toUpperCase()}
                  </button>
                ))}
              </div>

              {pickCoordOnMap && (
                <div className="absolute bottom-2.5 left-1/2 z-10 -translate-x-1/2 rounded-lg bg-emerald-950/90 px-3 py-1.5 text-[11px] font-semibold text-white shadow-lg">
                  Ketuk lokasi di citra satelit untuk menaruh koordinat titik
                </div>
              )}
            </div>

            {/* Active Parcel Stats & Action Buttons */}
            {activeParcel && activeSummary && (
              <div className="mt-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                  <span>
                    Luas Petak:{' '}
                    <strong className="font-mono-data text-slate-900">
                      {formatParcelArea(activeSummary.areaM2, areaUnit)}
                    </strong>{' '}
                    · {activeParcel.samples.length} titik tancap terekam
                  </span>
                  {activeParcel.samples.length > 0 && (
                    <span className="font-mono-data text-slate-800">
                      Rata N {activeSummary.avgN.toFixed(0)} · P{' '}
                      {activeSummary.avgP.toFixed(0)} · K{' '}
                      {activeSummary.avgK.toFixed(0)} · pH{' '}
                      {activeSummary.avgPh.toFixed(1)}
                    </span>
                  )}
                </div>

                {/* Recorded Points Table */}
                {activeParcel.samples.length > 0 && (
                  <div className="max-h-44 overflow-y-auto rounded-xl border border-slate-200">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 text-[11px] text-slate-600">
                        <tr>
                          <th className="px-3 py-2 font-semibold">#</th>
                          <th className="px-3 py-2 font-semibold">Koordinat</th>
                          <th className="px-3 py-2 text-right font-semibold">
                            N / P / K
                          </th>
                          <th className="px-3 py-2 text-right font-semibold">
                            pH
                          </th>
                          <th className="px-3 py-2 text-right font-semibold">
                            Aksi
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {activeParcel.samples.map((s, idx) => (
                          <tr key={s.id} className="hover:bg-slate-50">
                            <td className="px-3 py-2 font-mono-data font-semibold text-slate-900">
                              {idx + 1}
                            </td>
                            <td className="px-3 py-2 font-mono-data text-[11px] text-slate-600">
                              {s.lat.toFixed(5)}, {s.lon.toFixed(5)}
                            </td>
                            <td className="px-3 py-2 text-right font-mono-data text-slate-800">
                              {s.n}/{s.p}/{s.k}
                            </td>
                            <td className="px-3 py-2 text-right font-mono-data text-slate-800">
                              {s.ph.toFixed(1)}
                            </td>
                            <td className="px-3 py-2 text-right">
                              <button
                                type="button"
                                onClick={() => handleDeleteSample(s.id)}
                                aria-label={`Hapus titik ${idx + 1}`}
                                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-red-600 hover:bg-red-50 cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {syncMessage && (
                  <p
                    className={`rounded-xl border px-3 py-2 text-xs font-medium ${
                      syncMessage.type === 'ok'
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                        : 'border-red-200 bg-red-50 text-red-800'
                    }`}
                  >
                    {syncMessage.text}
                  </p>
                )}

                {/* Parcel Photos Panel */}
                <ParcelPhotosPanel
                  parcel={activeParcel}
                  cloudUser={cloudUser}
                  onSignInRequest={onSignInGoogle}
                  onPhotoCountChanged={onPhotoCountChanged}
                />

                {/* Action Footer */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {(!activeParcel.uid ||
                    activeParcel.uid === cloudUser?.uid) && (
                    <button
                      type="button"
                      onClick={() => onToggleShareParcel(activeParcel)}
                      className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold cursor-pointer ${
                        activeParcel.isShared
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {activeParcel.isShared ? (
                        <Share2 className="h-3.5 w-3.5" />
                      ) : (
                        <Lock className="h-3.5 w-3.5" />
                      )}
                      {activeParcel.isShared ? 'Dibagikan' : 'Pribadi'}
                    </button>
                  )}

                  {!cloudUser && (
                    <button
                      type="button"
                      onClick={onSignInGoogle}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 text-xs font-semibold text-amber-900 hover:bg-amber-100 cursor-pointer"
                    >
                      <Cloud className="h-3.5 w-3.5" />
                      Sync Cloud
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => onOpenOnMap(activeParcel)}
                    disabled={activeParcel.coordinates.length < 3}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                  >
                    <MapIcon className="h-3.5 w-3.5 text-emerald-700" />
                    Lihat di Peta SIG
                  </button>

                  <button
                    type="button"
                    onClick={handleSyncToGoogleSheets}
                    disabled={syncing || activeParcel.samples.length === 0}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                  >
                    {syncing ? (
                      <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                    ) : activeParcel.syncedToSheet ? (
                      <Save className="h-3.5 w-3.5 text-emerald-700" />
                    ) : (
                      <Send className="h-3.5 w-3.5 text-emerald-700" />
                    )}
                    {activeParcel.syncedToSheet
                      ? 'Terkirim (Kirim Ulang)'
                      : 'Kirim ke Google Sheets'}
                  </button>

                  <button
                    type="button"
                    onClick={() => onAnalyzeParcel(activeParcel)}
                    disabled={activeParcel.samples.length === 0}
                    className="ml-auto inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-900 px-3.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-40 cursor-pointer"
                  >
                    <Sprout className="h-3.5 w-3.5" />
                    Analisis &amp; Racik Pupuk
                  </button>
                </div>
              </div>
            )}
          </section>
        </div>
      </div>

      {showLiveMonitor && (
        <LiveMonitorView
          bleStatus={bleStatus}
          bleDeviceName={bleDeviceName}
          lastBlePacket={lastBlePacket}
          packetCount={blePacketCount}
          history={telemetryHistory}
          n={numN}
          p={numP}
          k={numK}
          ph={numPh}
          moist={numMoist}
          temp={numTemp}
          ec={numEc}
          evalCropName={activeEvalCrop}
          onChangeEvalCrop={setEvalCropName}
          kamusList={kamusList}
          parcels={parcels}
          selectedParcelId={selectedParcelId}
          onSelectParcelId={setSelectedParcelId}
          resolvedCoordLabel={resolvedCoord.label}
          resolvedLat={resolvedCoord.lat}
          resolvedLon={resolvedCoord.lon}
          onRecordPoint={handleRecordSamplePoint}
          onSendCommand={handleSendBleCommand}
          onDisconnect={handleDisconnectBle}
          onCloseMonitor={() => setShowLiveMonitor(false)}
        />
      )}
    </div>
  );
};
