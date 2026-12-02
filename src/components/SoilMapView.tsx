import {type User} from 'firebase/auth';
import L from 'leaflet';
import {
  Check,
  Cloud,
  Crosshair,
  Download,
  Footprints,
  Layers,
  Lock,
  MapPin,
  PenTool,
  RefreshCw,
  Search,
  Share2,
  SlidersHorizontal,
  Trash2,
  Undo2,
  Upload,
  X,
} from 'lucide-react';
import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  analyzeSoilMeasurement,
  findTargetCrop,
  type KamusTanaman,
  type SoilMeasurement,
  type SoilStatus,
} from '../lib/agronomy';
import {
  ClippedIdwHeatmapLayer,
  type IdwParcelInput,
} from '../lib/idwLayer';
import {
  type AreaUnit,
  type CombinedParcelSample,
  computeParcelAreaM2,
  formatParcelArea,
  getMetricRangeLabel,
  getParcelCombinedSamples,
  haversineMeters,
  type HeatmapMetric,
  type LandParcel,
  parseGeoJsonToParcels,
  summarizeParcelSoil,
} from '../lib/parcels';
import {MeasurementDetailPanel} from './MeasurementDetailPanel';
import {ParcelPhotosPanel} from './ParcelPhotosPanel';

export interface GeoJsonFeatureCollection {
  type: 'FeatureCollection';
  features: Array<{
    type: 'Feature';
    properties?: {
      ds?: string;
      kec?: string;
      kab?: string;
      [key: string]: unknown;
    };
    geometry: unknown;
  }>;
}

interface SoilMapViewProps {
  measurements: SoilMeasurement[];
  kamusList: KamusTanaman[];
  parcels: LandParcel[];
  onParcelsChange: (next: LandParcel[]) => void;
  areaUnit: AreaUnit;
  desaGeoJson: GeoJsonFeatureCollection | null;
  wonosoboGeoJson: GeoJsonFeatureCollection | null;
  selectedMeasurement: SoilMeasurement | null;
  onSelectMeasurement: (m: SoilMeasurement | null) => void;
  onRefresh: () => void;
  isRefreshing: boolean;
  focusVillageRequest: {desa: string; kecamatan: string} | null;
  onClearFocusVillage: () => void;
  focusParcelRequest?: LandParcel | null;
  onClearFocusParcel?: () => void;
  onAnalyzeParcel: (parcel: LandParcel) => void;
  onAnalyzeMeasurement: (m: SoilMeasurement) => void;
  cloudUser: User | null;
  cloudSyncing: boolean;
  onSignInGoogle: () => void;
  onToggleShareParcel: (parcel: LandParcel) => void;
  onPhotoCountChanged: (parcelId: string, count: number) => void;
}

type BasemapId = 'osm' | 'topo' | 'satellite' | 'dark';

const BASEMAPS: Record<
  BasemapId,
  {
    label: string;
    url: string;
    attribution: string;
    maxNativeZoom: number;
    maxZoom: number;
    subdomains?: string | string[];
  }
> = {
  osm: {
    label: 'Peta Jalan',
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap',
    maxNativeZoom: 19,
    maxZoom: 22,
  },
  topo: {
    label: 'Topografi',
    url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenTopoMap',
    maxNativeZoom: 17,
    maxZoom: 22,
  },
  satellite: {
    label: 'Satelit',
    url: 'https://mt{s}.google.com/vt/lyrs=y&x={x}&y={y}&z={z}',
    attribution: '&copy; Google Satellite',
    subdomains: ['0', '1', '2', '3'],
    maxNativeZoom: 20,
    maxZoom: 22,
  },
  dark: {
    label: 'Gelap',
    url: 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png',
    attribution: '&copy; CARTO',
    maxNativeZoom: 19,
    maxZoom: 22,
  },
};

interface HeatPoint {
  lat: number;
  lon: number;
  status: SoilStatus;
  polygons?: number[][][][];
}

/**
 * Custom Canvas layer for localized soil fertility heatmap (per plot/point radius,
 * scaled to geographic meters and strictly clipped inside its village polygon
 * so unparcelled points never bleed into neighboring villages).
 */
class LocalSoilHeatLayer extends L.Layer {
  private canvas: HTMLCanvasElement | null = null;
  private points: HeatPoint[] = [];

  constructor(points: HeatPoint[]) {
    super();
    this.points = points;
  }

  setPoints(points: HeatPoint[]) {
    this.points = points;
    this.redraw();
  }

  onAdd(map: L.Map): this {
    this._map = map;
    const canvas = L.DomUtil.create(
      'canvas',
      'leaflet-layer pointer-events-none'
    ) as HTMLCanvasElement;
    canvas.style.position = 'absolute';
    canvas.style.top = '0';
    canvas.style.left = '0';
    canvas.style.pointerEvents = 'none';
    canvas.style.zIndex = '250';
    this.canvas = canvas;

    map.getPanes().overlayPane.appendChild(canvas);
    map.on('moveend zoomend resize', this.redraw, this);
    this.redraw();
    return this;
  }

  onRemove(map: L.Map): this {
    map.off('moveend zoomend resize', this.redraw, this);
    if (this.canvas && this.canvas.parentNode) {
      this.canvas.parentNode.removeChild(this.canvas);
    }
    this.canvas = null;
    return this;
  }

  private redraw = () => {
    const map = this._map;
    const canvas = this.canvas;
    if (!map || !canvas) return;

    const size = map.getSize();
    const topLeft = map.containerPointToLayerPoint([0, 0]);
    L.DomUtil.setPosition(canvas, topLeft);

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = size.x * dpr;
    canvas.height = size.y * dpr;
    canvas.style.width = `${size.x}px`;
    canvas.style.height = `${size.y}px`;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, size.x, size.y);

    const zoom = map.getZoom();
    // Physical ~140m radius converted to pixels at Wonosobo latitude (-7.38)
    const metersPerPx =
      (156543.03392 * Math.cos(-7.38 * (Math.PI / 180))) / Math.pow(2, zoom);
    const radiusPx = Math.max(5, Math.min(40, 140 / metersPerPx));

    for (const pt of this.points) {
      const p = map.latLngToContainerPoint([pt.lat, pt.lon]);
      if (
        p.x < -radiusPx ||
        p.y < -radiusPx ||
        p.x > size.x + radiusPx ||
        p.y > size.y + radiusPx
      ) {
        continue;
      }

      const rgb =
        pt.status === 'kritis'
          ? '220, 38, 38'
          : pt.status === 'perhatian'
            ? '217, 119, 6'
            : '22, 163, 74';

      const hasClip = Boolean(pt.polygons && pt.polygons.length > 0);
      if (hasClip && pt.polygons) {
        ctx.save();
        ctx.beginPath();
        for (const poly of pt.polygons) {
          for (const ring of poly) {
            for (let i = 0; i < ring.length; i++) {
              const [lon, lat] = ring[i];
              const c = map.latLngToContainerPoint([lat, lon]);
              if (i === 0) ctx.moveTo(c.x, c.y);
              else ctx.lineTo(c.x, c.y);
            }
            ctx.closePath();
          }
        }
        ctx.clip('evenodd');
      }

      const grad = ctx.createRadialGradient(p.x, p.y, 1, p.x, p.y, radiusPx);
      grad.addColorStop(0, `rgba(${rgb}, 0.48)`);
      grad.addColorStop(0.5, `rgba(${rgb}, 0.2)`);
      grad.addColorStop(1, `rgba(${rgb}, 0)`);

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(p.x, p.y, radiusPx, 0, Math.PI * 2);
      ctx.fill();

      if (hasClip) {
        ctx.restore();
      }
    }
  };
}

export const SoilMapView: React.FC<SoilMapViewProps> = ({
  measurements,
  kamusList,
  parcels,
  onParcelsChange,
  areaUnit,
  desaGeoJson,
  wonosoboGeoJson,
  selectedMeasurement,
  onSelectMeasurement,
  onRefresh,
  isRefreshing,
  focusVillageRequest,
  onClearFocusVillage,
  focusParcelRequest,
  onClearFocusParcel,
  onAnalyzeParcel,
  onAnalyzeMeasurement,
  cloudUser,
  cloudSyncing,
  onSignInGoogle,
  onToggleShareParcel,
  onPhotoCountChanged,
}) => {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const wonosoboLayerRef = useRef<L.GeoJSON | null>(null);
  const desaLayerRef = useRef<L.GeoJSON | null>(null);
  const hasAutoFittedWonosoboRef = useRef(false);
  const idwLayerRef = useRef<ClippedIdwHeatmapLayer | null>(null);
  const heatLayerRef = useRef<LocalSoilHeatLayer | null>(null);
  const parcelsLayerRef = useRef<L.LayerGroup | null>(null);
  const drawLayerRef = useRef<L.LayerGroup | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [basemap, setBasemap] = useState<BasemapId>('satellite');
  const [mapZoom, setMapZoom] = useState(11);
  const [showDesaLayer, setShowDesaLayer] = useState(true);
  const [showWonosoboLayer, setShowWonosoboLayer] = useState(true);
  const [showIdwParcelHeat, setShowIdwParcelHeat] = useState(true);
  const [showHeatLayer, setShowHeatLayer] = useState(true);
  const [showParcelLayer, setShowParcelLayer] = useState(true);
  const [showMarkersLayer, setShowMarkersLayer] = useState(true);
  const [heatMetric, setHeatMetric] = useState<HeatmapMetric>('fertility');

  const [showLayerMenu, setShowLayerMenu] = useState(false);
  const [showMobileFilterMenu, setShowMobileFilterMenu] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [filterKecamatan, setFilterKecamatan] = useState('Semua');
  const [filterTanaman, setFilterTanaman] = useState('Semua');
  const [filterStatus, setFilterStatus] = useState<'Semua' | SoilStatus>(
    'Semua'
  );
  const [areaScope, setAreaScope] = useState<'all_gps' | 'wonosobo'>(
    'all_gps'
  );

  // Land parcels (Batas Kepemilikan / Persil)
  const [selectedParcelId, setSelectedParcelId] = useState<string | null>(null);
  const selectedParcel = useMemo(
    () => parcels.find((p) => p.id === selectedParcelId) ?? null,
    [parcels, selectedParcelId]
  );
  const setSelectedParcel = (parcel: LandParcel | null) => {
    setSelectedParcelId(parcel ? parcel.id : null);
  };

  // Drawing + GPS Walk-Perimeter mode for ownership boundary
  const [isDrawingParcel, setIsDrawingParcel] = useState(false);
  const [isWalkingGps, setIsWalkingGps] = useState(false);
  const [walkGpsAccuracy, setWalkGpsAccuracy] = useState<number | null>(null);
  const [walkGpsError, setWalkGpsError] = useState<string | null>(null);
  const gpsWatchIdRef = useRef<number | null>(null);
  const [draftPoints, setDraftPoints] = useState<[number, number][]>([]);
  const [showSaveParcelModal, setShowSaveParcelModal] = useState(false);
  const [parcelNameInput, setParcelNameInput] = useState('');
  const [parcelOwnerInput, setParcelOwnerInput] = useState('');
  const [parcelCropInput, setParcelCropInput] = useState('Singkong');
  const [parcelShareInput, setParcelShareInput] = useState(true);
  const [parcelImportMessage, setParcelImportMessage] = useState<string | null>(
    null
  );

  const gpsMeasurements = useMemo(
    () =>
      measurements.filter(
        (m) => m.hasGps && m.lat !== null && m.lon !== null
      ),
    [measurements]
  );

  const kecamatanOptions = useMemo(() => {
    const set = new Set<string>();
    gpsMeasurements.forEach((m) => {
      if (m.kecamatan && m.kecamatan !== '-') set.add(m.kecamatan);
    });
    return ['Semua', ...Array.from(set).sort()];
  }, [gpsMeasurements]);

  const tanamanOptions = useMemo(() => {
    const set = new Set<string>();
    gpsMeasurements.forEach((m) => {
      if (m.tanaman) set.add(m.tanaman);
    });
    return ['Semua', ...Array.from(set).sort()];
  }, [gpsMeasurements]);

  const filteredMeasurements = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return gpsMeasurements.filter((m) => {
      if (areaScope === 'wonosobo' && !m.inWonosobo) return false;
      if (filterKecamatan !== 'Semua' && m.kecamatan !== filterKecamatan)
        return false;
      if (filterTanaman !== 'Semua' && m.tanaman !== filterTanaman) return false;

      if (filterStatus !== 'Semua') {
        const analysis = analyzeSoilMeasurement(m, kamusList);
        if (analysis.status !== filterStatus) return false;
      }

      if (q) {
        const haystack =
          `${m.idGrup} ${m.desa} ${m.kecamatan} ${m.tanaman}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      return true;
    });
  }, [
    gpsMeasurements,
    areaScope,
    filterKecamatan,
    filterTanaman,
    filterStatus,
    searchQuery,
    kamusList,
  ]);

  // Village point count for clean tooltip (outline-only layer!)
  const villagePointCountMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const m of gpsMeasurements) {
      if (!m.inWonosobo) continue;
      const key = `${m.desa.toLowerCase()}::${m.kecamatan.toLowerCase()}`;
      map.set(key, (map.get(key) ?? 0) + 1);
    }
    return map;
  }, [gpsMeasurements]);

  // Village polygon coordinates lookup for clipping unparcelled localized heatmaps
  const villagePolygonLookup = useMemo(() => {
    const map = new Map<string, number[][][][]>();
    if (!desaGeoJson?.features) return map;
    for (const f of desaGeoJson.features) {
      const ds = String(f.properties?.ds ?? '').trim().toLowerCase();
      const kec = String(f.properties?.kec ?? '').trim().toLowerCase();
      if (!ds) continue;
      const geom = f.geometry as {type?: string; coordinates?: unknown} | null;
      if (!geom?.type || !geom.coordinates) continue;
      const polys: number[][][][] =
        geom.type === 'Polygon'
          ? [geom.coordinates as number[][][]]
          : geom.type === 'MultiPolygon'
            ? (geom.coordinates as number[][][][])
            : [];
      if (polys.length > 0) {
        map.set(`${ds}::${kec}`, polys);
      }
    }
    return map;
  }, [desaGeoJson]);

  // Analyze each parcel strictly using combined samples (local survey + sheet GPS inside parcel)
  const parcelStatsMap = useMemo(() => {
    const map = new Map<
      string,
      {
        samples: CombinedParcelSample[];
        sheetPoints: SoilMeasurement[];
        status: SoilStatus | 'empty';
        avgN: number;
        avgP: number;
        avgK: number;
        avgPh: number;
        areaM2: number;
        targetCrop: KamusTanaman;
      }
    >();

    for (const parcel of parcels) {
      const samples = getParcelCombinedSamples(parcel, gpsMeasurements);
      const sheetPoints = gpsMeasurements.filter((m) =>
        samples.some((s) => s.id === `sheet-${m.rowIndex}`)
      );
      const summary = summarizeParcelSoil(parcel, samples);
      const targetName =
        parcel.targetCrop || samples[0]?.tanaman || 'Singkong';
      const {target: targetCrop} = findTargetCrop(targetName, kamusList);

      let status: SoilStatus | 'empty' = 'empty';
      if (samples.length > 0) {
        let kritis = 0;
        let perhatian = 0;
        for (const pt of samples) {
          const st = analyzeSoilMeasurement(
            {n: pt.n, p: pt.p, k: pt.k, ph: pt.ph, tanaman: targetCrop.nama},
            kamusList
          ).status;
          if (st === 'kritis') kritis++;
          else if (st === 'perhatian') perhatian++;
        }
        if (kritis > 0) status = 'kritis';
        else if (perhatian > 0) status = 'perhatian';
        else status = 'optimal';
      }

      map.set(parcel.id, {
        samples,
        sheetPoints,
        status,
        avgN: summary.avgN,
        avgP: summary.avgP,
        avgK: summary.avgK,
        avgPh: summary.avgPh,
        areaM2: summary.areaM2,
        targetCrop,
      });
    }

    return map;
  }, [parcels, gpsMeasurements, kamusList]);

  // Initialize Leaflet map once
  useEffect(() => {
    if (!mapContainerRef.current || mapInstanceRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: [-7.38, 109.91],
      zoom: 11,
      maxZoom: 22,
      zoomControl: false,
    });

    L.control.zoom({position: 'bottomright'}).addTo(map);

    const parcelsGroup = L.layerGroup().addTo(map);
    const drawGroup = L.layerGroup().addTo(map);
    const markersGroup = L.layerGroup().addTo(map);

    mapInstanceRef.current = map;
    parcelsLayerRef.current = parcelsGroup;
    drawLayerRef.current = drawGroup;
    markersLayerRef.current = markersGroup;

    const handleZoom = () => setMapZoom(map.getZoom());
    map.on('zoomend', handleZoom);

    return () => {
      map.off('zoomend', handleZoom);
      map.remove();
      mapInstanceRef.current = null;
      tileLayerRef.current = null;
      wonosoboLayerRef.current = null;
      desaLayerRef.current = null;
      idwLayerRef.current = null;
      heatLayerRef.current = null;
      parcelsLayerRef.current = null;
      drawLayerRef.current = null;
      markersLayerRef.current = null;
    };
  }, []);

  // Basemap layer switcher
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
    }

    const cfg = BASEMAPS[basemap];
    const tile = L.tileLayer(cfg.url, {
      attribution: cfg.attribution,
      maxNativeZoom: cfg.maxNativeZoom,
      maxZoom: cfg.maxZoom,
      ...(cfg.subdomains ? {subdomains: cfg.subdomains} : {}),
    }).addTo(map);
    tile.bringToBack();
    tileLayerRef.current = tile;
  }, [basemap]);

  // Kabupaten Wonosobo outer boundary & initial auto-frame
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    if (wonosoboLayerRef.current) {
      map.removeLayer(wonosoboLayerRef.current);
      wonosoboLayerRef.current = null;
    }

    const isDarkBg = basemap === 'satellite' || basemap === 'dark';

    if (showWonosoboLayer && wonosoboGeoJson) {
      const layer = L.geoJSON(wonosoboGeoJson as never, {
        style: {
          color: isDarkBg ? '#A3E635' : '#0F2922',
          weight: 2.5,
          opacity: 0.95,
          dashArray: '6 4',
          fillOpacity: 0,
        },
        interactive: false,
      }).addTo(map);
      wonosoboLayerRef.current = layer;

      if (
        !hasAutoFittedWonosoboRef.current &&
        !selectedMeasurement &&
        !focusVillageRequest &&
        !focusParcelRequest
      ) {
        map.fitBounds(layer.getBounds(), {
          paddingTopLeft: [16, 64],
          paddingBottomRight: [16, 52],
          animate: false,
        });
        hasAutoFittedWonosoboRef.current = true;
      }
    } else if (
      wonosoboGeoJson &&
      !hasAutoFittedWonosoboRef.current &&
      !selectedMeasurement &&
      !focusVillageRequest &&
      !focusParcelRequest
    ) {
      const bounds = L.geoJSON(wonosoboGeoJson as never).getBounds();
      map.fitBounds(bounds, {
        paddingTopLeft: [16, 64],
        paddingBottomRight: [16, 52],
        animate: false,
      });
      hasAutoFittedWonosoboRef.current = true;
    }
  }, [
    showWonosoboLayer,
    wonosoboGeoJson,
    basemap,
    selectedMeasurement,
    focusVillageRequest,
    focusParcelRequest,
  ]);

  // Village boundaries: OUTLINE ONLY with crisp neon accent on dark/satellite basemaps
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    if (desaLayerRef.current) {
      map.removeLayer(desaLayerRef.current);
      desaLayerRef.current = null;
    }

    if (showDesaLayer && desaGeoJson) {
      const isDarkBg = basemap === 'satellite' || basemap === 'dark';
      const layer = L.geoJSON(desaGeoJson as never, {
        style: () => ({
          color: isDarkBg ? '#22D3EE' : '#0F766E',
          weight: isDarkBg ? 1.25 : 1.15,
          opacity: isDarkBg ? 0.78 : 0.58,
          dashArray: isDarkBg ? '4 3' : '3 3',
          fillColor: isDarkBg ? '#06B6D4' : '#0F766E',
          fillOpacity: 0.01,
        }),
        onEachFeature: (feature, featureLayer) => {
          const ds = String(feature?.properties?.ds ?? 'Desa');
          const kec = String(feature?.properties?.kec ?? '-');
          const count =
            villagePointCountMap.get(
              `${ds.toLowerCase()}::${kec.toLowerCase()}`
            ) ?? 0;

          const tooltipHtml =
            count > 0
              ? `<div style="font-size:12px;"><strong>Desa ${ds}</strong> (${kec})<br/>${count} titik pengukuran sensor</div>`
              : `<div style="font-size:12px;"><strong>Desa ${ds}</strong> (${kec})<br/><span style="color:#64748b">Belum ada sampel sensor</span></div>`;

          featureLayer.bindTooltip(tooltipHtml, {sticky: true});
        },
      }).addTo(map);

      desaLayerRef.current = layer;
    }
  }, [showDesaLayer, desaGeoJson, villagePointCountMap, basemap]);

  // Clipped IDW Heatmap per Parcel (gradasi warna memenuhi 1 bidang tanah saja!)
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    if (!showIdwParcelHeat || !showParcelLayer || parcels.length === 0) {
      if (idwLayerRef.current) {
        map.removeLayer(idwLayerRef.current);
        idwLayerRef.current = null;
      }
      return;
    }

    const idwParcels: IdwParcelInput[] = parcels
      .map((p) => {
        const stats = parcelStatsMap.get(p.id);
        return {
          id: p.id,
          coordinates: p.coordinates,
          targetCrop: stats?.targetCrop,
          samples: stats?.samples ?? [],
        };
      })
      .filter((p) => p.samples.length > 0);

    if (!idwLayerRef.current) {
      const layer = new ClippedIdwHeatmapLayer(idwParcels, heatMetric, 0.72);
      layer.addTo(map);
      idwLayerRef.current = layer;
    } else {
      idwLayerRef.current.setData(idwParcels, heatMetric);
    }
  }, [showIdwParcelHeat, showParcelLayer, parcels, parcelStatsMap, heatMetric]);

  // Localized Spatial Heatmap layer (for points outside any drawn parcel, clipped to village boundary)
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    const heatPts: HeatPoint[] = filteredMeasurements
      .filter((m) => m.lat !== null && m.lon !== null)
      .filter(
        (m) =>
          !showIdwParcelHeat ||
          !parcels.some((p) => {
            const st = parcelStatsMap.get(p.id);
            return st?.sheetPoints.some((sp) => sp.rowIndex === m.rowIndex);
          })
      )
      .map((m) => ({
        lat: m.lat!,
        lon: m.lon!,
        status: analyzeSoilMeasurement(m, kamusList).status,
        polygons: m.inWonosobo
          ? villagePolygonLookup.get(
              `${m.desa.toLowerCase()}::${m.kecamatan.toLowerCase()}`
            )
          : undefined,
      }));

    if (!showHeatLayer) {
      if (heatLayerRef.current) {
        map.removeLayer(heatLayerRef.current);
        heatLayerRef.current = null;
      }
      return;
    }

    if (!heatLayerRef.current) {
      const layer = new LocalSoilHeatLayer(heatPts);
      layer.addTo(map);
      heatLayerRef.current = layer;
    } else {
      heatLayerRef.current.setPoints(heatPts);
    }
  }, [
    showHeatLayer,
    showIdwParcelHeat,
    filteredMeasurements,
    parcels,
    parcelStatsMap,
    kamusList,
    villagePolygonLookup,
  ]);

  // Land Parcels / Batas Kepemilikan Tanah Layer (outline crisp around clipped IDW)
  useEffect(() => {
    const map = mapInstanceRef.current;
    const group = parcelsLayerRef.current;
    if (!map || !group) return;

    group.clearLayers();
    if (!showParcelLayer) return;

    for (const parcel of parcels) {
      const stats = parcelStatsMap.get(parcel.id);
      const isSelected = selectedParcel?.id === parcel.id;
      const hasSamples = Boolean(stats && stats.samples.length > 0);

      let color = '#64748B';
      if (stats?.status === 'optimal') color = '#16A34A';
      else if (stats?.status === 'perhatian') color = '#D97706';
      else if (stats?.status === 'kritis') color = '#DC2626';

      const polygon = L.polygon(parcel.coordinates, {
        color: isSelected ? '#0F172A' : hasSamples ? '#FFFFFF' : color,
        weight: isSelected ? 3 : 2,
        dashArray: hasSamples ? undefined : '5 4',
        fillColor: hasSamples ? '#16A34A' : '#94A3B8',
        fillOpacity: hasSamples ? (showIdwParcelHeat ? 0.03 : 0.3) : 0.14,
      });

      const areaText = formatParcelArea(stats?.areaM2 ?? 0, areaUnit);
      const tooltipHtml =
        hasSamples && stats
          ? `<div style="font-size:12px;"><strong>${parcel.name}</strong> · ${areaText}<br/>${stats.samples.length} titik · N:${stats.avgN.toFixed(0)} P:${stats.avgP.toFixed(0)} K:${stats.avgK.toFixed(0)} · pH ${stats.avgPh.toFixed(1)}</div>`
          : `<div style="font-size:12px;"><strong>${parcel.name}</strong> · ${areaText}<br/><span style="color:#64748b">Belum ada titik sampel di dalam bidang ini</span></div>`;

      polygon.bindTooltip(tooltipHtml, {sticky: true});

      polygon.on('click', () => {
        if (isDrawingParcel) return;
        onSelectMeasurement(null);
        setSelectedParcel(parcel);
      });

      polygon.addTo(group);
    }
  }, [
    parcels,
    parcelStatsMap,
    showParcelLayer,
    showIdwParcelHeat,
    selectedParcel,
    isDrawingParcel,
    onSelectMeasurement,
    areaUnit,
  ]);

  // Interactive Drawing Mode: map click adds vertex
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    const container = map.getContainer();
    container.style.cursor = isDrawingParcel ? 'crosshair' : '';

    if (!isDrawingParcel) return;

    const onClick = (e: L.LeafletMouseEvent) => {
      setDraftPoints((prev) => [...prev, [e.latlng.lat, e.latlng.lng]]);
    };

    map.on('click', onClick);
    return () => {
      map.off('click', onClick);
      container.style.cursor = '';
    };
  }, [isDrawingParcel]);

  // Render live draft polygon while user draws
  useEffect(() => {
    const group = drawLayerRef.current;
    if (!group) return;
    group.clearLayers();

    if (draftPoints.length === 0) return;

    if (draftPoints.length >= 2) {
      L.polyline(draftPoints, {
        color: '#A3E635',
        weight: 2.5,
        dashArray: '5 4',
      }).addTo(group);
    }

    if (draftPoints.length >= 3) {
      L.polygon(draftPoints, {
        color: '#84CC16',
        weight: 2,
        fillColor: '#A3E635',
        fillOpacity: 0.25,
      }).addTo(group);
    }

    draftPoints.forEach((pt, idx) => {
      L.circleMarker(pt, {
        radius: idx === 0 ? 6 : 4.5,
        color: '#0F2922',
        weight: 2,
        fillColor: idx === 0 ? '#A3E635' : '#FFFFFF',
        fillOpacity: 1,
      }).addTo(group);
    });
  }, [draftPoints]);

  // Sensor Measurement Markers (Sheet + local parcel survey points)
  useEffect(() => {
    const map = mapInstanceRef.current;
    const group = markersLayerRef.current;
    if (!map || !group) return;

    group.clearLayers();
    if (!showMarkersLayer) return;

    const colorMap: Record<SoilStatus, string> = {
      optimal: '#16A34A',
      perhatian: '#D97706',
      kritis: '#DC2626',
    };

    for (const m of filteredMeasurements) {
      if (m.lat === null || m.lon === null) continue;
      const analysis = analyzeSoilMeasurement(m, kamusList);
      const isSelected = selectedMeasurement?.rowIndex === m.rowIndex;
      const markerColor = colorMap[analysis.status];

      const baseRadius = mapZoom <= 12 ? 4.5 : mapZoom <= 14 ? 5.5 : 7;
      const marker = L.circleMarker([m.lat, m.lon], {
        radius: isSelected ? 10 : baseRadius,
        color: isSelected ? '#0F172A' : '#FFFFFF',
        weight: isSelected ? 2.5 : 1.5,
        fillColor: markerColor,
        fillOpacity: 0.95,
      });

      marker.bindTooltip(
        `<div style="font-size:12px;"><strong>ID ${m.idGrup} · ${m.tanaman}</strong><br/>${m.desa}, ${m.kecamatan}<br/>N:${m.n} P:${m.p} K:${m.k} · pH ${m.ph.toFixed(1)} (${analysis.statusLabel})</div>`,
        {direction: 'top', offset: [0, -6]}
      );

      marker.on('click', () => {
        if (isDrawingParcel) return;
        setSelectedParcel(null);
        onSelectMeasurement(m);
        map.panTo([m.lat!, m.lon!], {animate: true});
      });

      marker.addTo(group);
    }

    // Local BLE/manual sample markers inside parcels
    for (const parcel of parcels) {
      const targetName = parcel.targetCrop || 'Singkong';
      for (const s of parcel.samples) {
        const analysis = analyzeSoilMeasurement(
          {n: s.n, p: s.p, k: s.k, ph: s.ph, tanaman: targetName},
          kamusList
        );
        const marker = L.circleMarker([s.lat, s.lon], {
          radius: mapZoom <= 12 ? 4.5 : 6.5,
          color: '#0F2922',
          weight: 2,
          fillColor: colorMap[analysis.status],
          fillOpacity: 1,
        });
        marker.bindTooltip(
          `<div style="font-size:12px;"><strong>${parcel.name}</strong> (${s.source === 'ble' ? 'BLE' : 'Survei'})<br/>N:${s.n} P:${s.p} K:${s.k} · pH ${s.ph.toFixed(1)} · Moist ${s.moist}%</div>`,
          {direction: 'top', offset: [0, -5]}
        );
        marker.on('click', () => {
          if (isDrawingParcel) return;
          onSelectMeasurement(null);
          setSelectedParcel(parcel);
        });
        marker.addTo(group);
      }
    }
  }, [
    filteredMeasurements,
    parcels,
    kamusList,
    selectedMeasurement,
    onSelectMeasurement,
    showMarkersLayer,
    isDrawingParcel,
    mapZoom,
  ]);

  // Pan to selected measurement if selected externally
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !selectedMeasurement) return;
    if (
      selectedMeasurement.hasGps &&
      selectedMeasurement.lat !== null &&
      selectedMeasurement.lon !== null
    ) {
      map.setView(
        [selectedMeasurement.lat, selectedMeasurement.lon],
        Math.max(map.getZoom(), 16),
        {animate: true}
      );
    }
  }, [selectedMeasurement]);

  // Focus parcel when requested externally (e.g., from Survey tab)
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !focusParcelRequest) return;
    if (focusParcelRequest.coordinates.length >= 3) {
      map.fitBounds(L.latLngBounds(focusParcelRequest.coordinates).pad(0.35), {
        maxZoom: 18,
      });
      setSelectedParcel(focusParcelRequest);
      onSelectMeasurement(null);
    }
    onClearFocusParcel?.();
  }, [focusParcelRequest, onClearFocusParcel, onSelectMeasurement]);

  // Focus village when requested from Regional Analytics
  useEffect(() => {
    if (!focusVillageRequest) return;
    const map = mapInstanceRef.current;
    setFilterKecamatan(focusVillageRequest.kecamatan);
    setSearchQuery(focusVillageRequest.desa);

    const matchingPoints = gpsMeasurements.filter(
      (m) =>
        m.desa.toLowerCase() === focusVillageRequest.desa.toLowerCase() &&
        m.lat !== null &&
        m.lon !== null
    );
    if (map && matchingPoints.length > 0) {
      const bounds = L.latLngBounds(
        matchingPoints.map((p) => [p.lat!, p.lon!] as [number, number])
      );
      map.fitBounds(bounds.pad(0.4), {maxZoom: 16});
      onSelectMeasurement(matchingPoints[matchingPoints.length - 1]);
    }
    onClearFocusVillage();
  }, [
    focusVillageRequest,
    gpsMeasurements,
    onSelectMeasurement,
    onClearFocusVillage,
  ]);

  useEffect(() => {
    const timer = setTimeout(() => {
      mapInstanceRef.current?.invalidateSize();
    }, 180);
    return () => clearTimeout(timer);
  }, [selectedMeasurement, selectedParcel]);

  const handleFitWonosobo = () => {
    const map = mapInstanceRef.current;
    if (!map) return;
    if (wonosoboLayerRef.current) {
      map.fitBounds(wonosoboLayerRef.current.getBounds(), {
        paddingTopLeft: [16, 64],
        paddingBottomRight: [16, 52],
      });
    } else if (wonosoboGeoJson) {
      map.fitBounds(L.geoJSON(wonosoboGeoJson as never).getBounds(), {
        paddingTopLeft: [16, 64],
        paddingBottomRight: [16, 52],
      });
    } else {
      map.setView([-7.38, 109.91], 11);
    }
  };

  const handleFitPoints = () => {
    const map = mapInstanceRef.current;
    if (!map || filteredMeasurements.length === 0) return;
    const coords = filteredMeasurements
      .filter((m) => m.lat !== null && m.lon !== null)
      .map((m) => [m.lat!, m.lon!] as [number, number]);
    if (coords.length > 0) {
      map.fitBounds(L.latLngBounds(coords).pad(0.25), {maxZoom: 17});
    }
  };

  const handleLocateMe = () => {
    const map = mapInstanceRef.current;
    if (!map || !navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        map.setView([pos.coords.latitude, pos.coords.longitude], 17);
      },
      () => {
        // Ignore denied geolocation
      }
    );
  };

  const stopGpsWatch = () => {
    if (
      gpsWatchIdRef.current !== null &&
      typeof navigator !== 'undefined' &&
      navigator.geolocation
    ) {
      navigator.geolocation.clearWatch(gpsWatchIdRef.current);
      gpsWatchIdRef.current = null;
    }
    setIsWalkingGps(false);
  };

  useEffect(() => {
    return () => {
      if (
        gpsWatchIdRef.current !== null &&
        typeof navigator !== 'undefined' &&
        navigator.geolocation
      ) {
        navigator.geolocation.clearWatch(gpsWatchIdRef.current);
      }
    };
  }, []);

  const handleToggleGpsWalk = () => {
    if (isWalkingGps) {
      stopGpsWatch();
      return;
    }
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setWalkGpsError('Browser/HP ini tidak mendukung pelacakan GPS.');
      return;
    }
    setWalkGpsError(null);
    setIsWalkingGps(true);
    gpsWatchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        const lat = pos.coords.latitude;
        const lon = pos.coords.longitude;
        const acc = Math.round(pos.coords.accuracy);
        setWalkGpsAccuracy(acc);

        const map = mapInstanceRef.current;
        if (map) {
          map.setView([lat, lon], Math.max(map.getZoom(), 18), {animate: true});
        }

        // Record vertex automatically every >= 3 meters walked (ignore rough >40m jumps unless first point)
        setDraftPoints((prev) => {
          if (prev.length === 0) return [[lat, lon]];
          if (acc > 40) return prev;
          const last = prev[prev.length - 1];
          const dist = haversineMeters(last[0], last[1], lat, lon);
          if (dist >= 3) {
            return [...prev, [lat, lon]];
          }
          return prev;
        });
      },
      (err) => {
        setWalkGpsError(`GPS error: ${err.message}`);
      },
      {enableHighAccuracy: true, maximumAge: 1000, timeout: 12000}
    );
  };

  const handlePinCurrentGpsVertex = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude;
        const lon = pos.coords.longitude;
        setWalkGpsAccuracy(Math.round(pos.coords.accuracy));
        setDraftPoints((prev) => [...prev, [lat, lon]]);
        mapInstanceRef.current?.setView([lat, lon], 18, {animate: true});
      },
      (err) => setWalkGpsError(`Gagal mengunci GPS: ${err.message}`),
      {enableHighAccuracy: true, timeout: 8000}
    );
  };

  const handleStartDrawParcel = () => {
    stopGpsWatch();
    setShowLayerMenu(false);
    setShowMobileFilterMenu(false);
    onSelectMeasurement(null);
    setSelectedParcel(null);
    setDraftPoints([]);
    setWalkGpsError(null);
    setIsDrawingParcel(true);
    // Zoom in gently if zoomed out too far for parcel digitizing
    const map = mapInstanceRef.current;
    if (map && map.getZoom() < 15) {
      const target =
        filteredMeasurements[filteredMeasurements.length - 1] ?? null;
      if (target && target.lat !== null && target.lon !== null) {
        map.setView([target.lat, target.lon], 17, {animate: true});
      }
    }
  };

  const handleSaveDrawnParcel = (e: React.FormEvent) => {
    e.preventDefault();
    if (draftPoints.length < 3) return;
    const cleanName =
      parcelNameInput.trim() || `Bidang Tanah #${parcels.length + 1}`;
    const newParcel: LandParcel = {
      id: `parcel-${Date.now()}`,
      name: cleanName,
      owner: parcelOwnerInput.trim() || undefined,
      targetCrop: parcelCropInput || 'Singkong',
      coordinates: draftPoints,
      samples: [],
      createdAt: new Date().toISOString(),
      source: isWalkingGps ? 'gps_walk' : 'drawn',
      uid: cloudUser?.uid,
      isShared: parcelShareInput,
      photoCount: 0,
      syncedToCloud: Boolean(cloudUser),
    };
    stopGpsWatch();
    const next = [newParcel, ...parcels];
    onParcelsChange(next);
    setShowSaveParcelModal(false);
    setIsDrawingParcel(false);
    setDraftPoints([]);
    setParcelNameInput('');
    setParcelOwnerInput('');
    setShowParcelLayer(true);
    setSelectedParcel(newParcel);
  };

  const handleDeleteParcel = (id: string) => {
    const next = parcels.filter((p) => p.id !== id);
    onParcelsChange(next);
    if (selectedParcel?.id === id) {
      setSelectedParcel(null);
    }
  };

  const handleImportGeoJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        const imported = parseGeoJsonToParcels(parsed);
        if (imported.length === 0) {
          setParcelImportMessage(
            'File GeoJSON tidak memuat poligon bidang tanah yang valid.'
          );
          return;
        }
        const next = [...parcels, ...imported];
        onParcelsChange(next);
        setShowParcelLayer(true);
        setParcelImportMessage(
          `Berhasil mengimpor ${imported.length} bidang tanah.`
        );
        const map = mapInstanceRef.current;
        if (map && imported[0].coordinates.length > 0) {
          map.fitBounds(L.latLngBounds(imported[0].coordinates).pad(0.4), {
            maxZoom: 17,
          });
        }
      } catch {
        setParcelImportMessage('Format JSON / GeoJSON tidak valid.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleExportParcelsGeoJson = () => {
    const geojson = {
      type: 'FeatureCollection',
      features: parcels.map((p) => ({
        type: 'Feature',
        properties: {
          id: p.id,
          nama: p.name,
          pemilik: p.owner ?? '',
          luas_m2: Math.round(computeParcelAreaM2(p.coordinates)),
        },
        geometry: {
          type: 'Polygon',
          coordinates: [
            [
              ...p.coordinates.map(([lat, lon]) => [lon, lat]),
              [p.coordinates[0][1], p.coordinates[0][0]],
            ],
          ],
        },
      })),
    };
    const blob = new Blob([JSON.stringify(geojson, null, 2)], {
      type: 'application/geo+json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `wildtech-bidang-tanah-${new Date().toISOString().slice(0, 10)}.geojson`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const selectedParcelStats = selectedParcel
    ? parcelStatsMap.get(selectedParcel.id)
    : null;

  const hasActiveFloatingCard = Boolean(
    selectedMeasurement || selectedParcel || isDrawingParcel
  );

  return (
    <div className="relative flex h-[calc(100dvh-64px)] w-full flex-col overflow-hidden bg-slate-200 md:h-[calc(100vh-88px)] md:rounded-2xl md:border md:border-slate-200 md:bg-white">
      {/* DESKTOP FILTER TOOLBAR (hidden on mobile so mobile stays full-screen map!) */}
      <div className="hidden flex-wrap items-center justify-between gap-2.5 border-b border-slate-200 bg-white px-4 py-2.5 md:flex">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <div className="relative min-w-[190px] max-w-xs flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari desa, ID grup, tanaman..."
              className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50 pr-3 pl-9 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-700 focus:bg-white focus:outline-none"
            />
          </div>

          <select
            aria-label="Filter Kecamatan"
            value={filterKecamatan}
            onChange={(e) => setFilterKecamatan(e.target.value)}
            className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 focus:border-emerald-700 focus:outline-none cursor-pointer"
          >
            {kecamatanOptions.map((kec) => (
              <option key={kec} value={kec}>
                Kec: {kec}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter Tanaman"
            value={filterTanaman}
            onChange={(e) => setFilterTanaman(e.target.value)}
            className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 focus:border-emerald-700 focus:outline-none cursor-pointer"
          >
            {tanamanOptions.map((tan) => (
              <option key={tan} value={tan}>
                Tanaman: {tan}
              </option>
            ))}
          </select>

          <div className="flex items-center rounded-lg border border-slate-200 bg-slate-100 p-0.5">
            {(['Semua', 'kritis', 'perhatian', 'optimal'] as const).map((st) => {
              const labelMap = {
                Semua: 'Semua',
                kritis: 'Kritis',
                perhatian: 'Perhatian',
                optimal: 'Optimal',
              };
              const active = filterStatus === st;
              return (
                <button
                  key={st}
                  type="button"
                  onClick={() => setFilterStatus(st)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {labelMap[st]}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleStartDrawParcel}
            className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              isDrawingParcel
                ? 'border-emerald-700 bg-emerald-900 text-white'
                : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
            }`}
          >
            <PenTool className="h-3.5 w-3.5" />
            Gambar Bidang Tanah
          </button>

          <button
            type="button"
            onClick={() =>
              setAreaScope((prev) =>
                prev === 'all_gps' ? 'wonosobo' : 'all_gps'
              )
            }
            className={`h-9 rounded-lg border px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              areaScope === 'wonosobo'
                ? 'border-emerald-700 bg-emerald-50 text-emerald-900'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            {areaScope === 'wonosobo' ? 'Wonosobo' : 'Semua GPS'}
          </button>

          <button
            type="button"
            onClick={onRefresh}
            disabled={isRefreshing}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`}
            />
            Sinkronkan
          </button>
        </div>
      </div>

      {/* Main Split: Leaflet Canvas + Side Detail Drawer */}
      <div className="relative flex flex-1 overflow-hidden">
        <div className="relative flex-1">
          <div ref={mapContainerRef} className="h-full w-full" />

          {/* MOBILE FLOATING SEARCH + QUICK ACTIONS BAR */}
          <div className="absolute top-3 right-3 left-3 z-20 flex items-center gap-2 md:hidden">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari desa, ID grup, tanaman..."
                className="h-11 w-full rounded-xl border border-slate-200/90 bg-white/95 pr-3 pl-9 text-xs font-medium text-slate-900 shadow-lg backdrop-blur-md placeholder:text-slate-400 focus:border-emerald-700 focus:outline-none"
              />
            </div>

            <button
              type="button"
              onClick={() => {
                setShowMobileFilterMenu((v) => !v);
                setShowLayerMenu(false);
              }}
              aria-label="Filter Peta"
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border shadow-lg backdrop-blur-md cursor-pointer ${
                filterKecamatan !== 'Semua' ||
                filterTanaman !== 'Semua' ||
                filterStatus !== 'Semua'
                  ? 'border-emerald-700 bg-emerald-900 text-white'
                  : 'border-slate-200/90 bg-white/95 text-slate-800'
              }`}
            >
              <SlidersHorizontal className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => {
                setShowLayerMenu((v) => !v);
                setShowMobileFilterMenu(false);
              }}
              aria-label="Layer Peta"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-200/90 bg-white/95 text-slate-800 shadow-lg backdrop-blur-md cursor-pointer"
            >
              <Layers className="h-4 w-4 text-emerald-700" />
            </button>

            <button
              type="button"
              onClick={handleStartDrawParcel}
              aria-label="Gambar Bidang Tanah"
              className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border shadow-lg backdrop-blur-md cursor-pointer ${
                isDrawingParcel
                  ? 'border-emerald-700 bg-emerald-900 text-white'
                  : 'border-slate-200/90 bg-white/95 text-slate-800'
              }`}
            >
              <PenTool className="h-4 w-4" />
            </button>
          </div>

          {/* MOBILE FLOATING FILTER POPOVER */}
          {showMobileFilterMenu && (
            <div className="absolute top-16 right-3 left-3 z-20 rounded-2xl border border-slate-200 bg-white/95 p-4 shadow-2xl backdrop-blur-md md:hidden">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-900">
                  Filter Data Peta
                </span>
                <button
                  type="button"
                  onClick={() => setShowMobileFilterMenu(false)}
                  className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <select
                  value={filterKecamatan}
                  onChange={(e) => setFilterKecamatan(e.target.value)}
                  className="h-10 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700"
                >
                  {kecamatanOptions.map((kec) => (
                    <option key={kec} value={kec}>
                      Kec: {kec}
                    </option>
                  ))}
                </select>
                <select
                  value={filterTanaman}
                  onChange={(e) => setFilterTanaman(e.target.value)}
                  className="h-10 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700"
                >
                  {tanamanOptions.map((tan) => (
                    <option key={tan} value={tan}>
                      Tanaman: {tan}
                    </option>
                  ))}
                </select>
              </div>
              <div className="mt-2.5 grid grid-cols-4 gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1">
                {(['Semua', 'kritis', 'perhatian', 'optimal'] as const).map(
                  (st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setFilterStatus(st)}
                      className={`rounded-md py-1.5 text-[11px] font-medium cursor-pointer ${
                        filterStatus === st
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600'
                      }`}
                    >
                      {st === 'Semua'
                        ? 'Semua'
                        : st === 'kritis'
                          ? 'Kritis'
                          : st === 'perhatian'
                            ? 'Perhatian'
                            : 'Optimal'}
                    </button>
                  )
                )}
              </div>
              <div className="mt-3 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setAreaScope((prev) =>
                      prev === 'all_gps' ? 'wonosobo' : 'all_gps'
                    )
                  }
                  className="h-9 flex-1 rounded-lg border border-slate-200 bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer"
                >
                  {areaScope === 'wonosobo'
                    ? 'Area: Wonosobo'
                    : 'Area: Semua GPS'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onRefresh();
                    setShowMobileFilterMenu(false);
                  }}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-900 px-3 text-xs font-semibold text-white cursor-pointer"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`}
                  />
                  Sinkronkan
                </button>
              </div>
            </div>
          )}

          {/* QUICK MAP FOCUS CONTROLS */}
          <div className="absolute top-16 left-3 z-10 flex flex-wrap items-center gap-1.5 md:top-3">
            <button
              type="button"
              onClick={handleFitWonosobo}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white/95 px-2.5 text-xs font-semibold text-slate-800 shadow-sm backdrop-blur-xs hover:bg-white cursor-pointer"
            >
              <MapPin className="h-3.5 w-3.5 text-emerald-700" />
              Wonosobo
            </button>
            <button
              type="button"
              onClick={handleFitPoints}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white/95 px-2.5 text-xs font-semibold text-slate-800 shadow-sm backdrop-blur-xs hover:bg-white cursor-pointer"
            >
              Fokus {filteredMeasurements.length} Titik
            </button>
            <button
              type="button"
              onClick={handleLocateMe}
              title="Pusatkan ke lokasi saya"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white/95 text-slate-700 shadow-sm backdrop-blur-xs hover:bg-white cursor-pointer"
            >
              <Crosshair className="h-4 w-4" />
            </button>
          </div>

          {/* LAYER & PARCEL MENU (Desktop top-right button + Popover) */}
          <div className="absolute top-16 right-3 z-20 md:top-3">
            <button
              type="button"
              onClick={() => setShowLayerMenu((v) => !v)}
              className="hidden h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white/95 px-3 text-xs font-semibold text-slate-800 shadow-sm backdrop-blur-xs hover:bg-white md:inline-flex cursor-pointer"
            >
              <Layers className="h-3.5 w-3.5 text-emerald-700" />
              Layer &amp; Bidang
            </button>

            {showLayerMenu && (
              <div className="mt-2 w-72 rounded-2xl border border-slate-200 bg-white/98 p-4 shadow-2xl backdrop-blur-md">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-bold text-slate-900">Peta Dasar</p>
                  <button
                    type="button"
                    onClick={() => setShowLayerMenu(false)}
                    className="rounded-md p-1 text-slate-400 hover:bg-slate-100 cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="mt-2 grid grid-cols-2 gap-1.5">
                  {(Object.keys(BASEMAPS) as BasemapId[]).map((id) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setBasemap(id)}
                      className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                        basemap === id
                          ? 'border-emerald-700 bg-emerald-50 text-emerald-900'
                          : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {BASEMAPS[id].label}
                    </button>
                  ))}
                </div>

                <p className="mt-3.5 text-xs font-bold text-slate-900">
                  Lapisan Spasial &amp; Heatmap
                </p>
                <div className="mt-2 space-y-2 text-xs text-slate-700">
                  <label className="flex cursor-pointer items-center justify-between">
                    <span>Heatmap Gradasi IDW per Petak</span>
                    <input
                      type="checkbox"
                      checked={showIdwParcelHeat}
                      onChange={(e) => setShowIdwParcelHeat(e.target.checked)}
                      className="h-4 w-4 accent-emerald-700"
                    />
                  </label>
                  <label className="flex cursor-pointer items-center justify-between">
                    <span>Titik Sensor Tanah</span>
                    <input
                      type="checkbox"
                      checked={showMarkersLayer}
                      onChange={(e) => setShowMarkersLayer(e.target.checked)}
                      className="h-4 w-4 accent-emerald-700"
                    />
                  </label>
                  <label className="flex cursor-pointer items-center justify-between">
                    <span>Heatmap Titik Lepas (Luar Petak)</span>
                    <input
                      type="checkbox"
                      checked={showHeatLayer}
                      onChange={(e) => setShowHeatLayer(e.target.checked)}
                      className="h-4 w-4 accent-emerald-700"
                    />
                  </label>
                  <label className="flex cursor-pointer items-center justify-between">
                    <span>
                      Bidang Tanah / Persil ({parcels.length})
                    </span>
                    <input
                      type="checkbox"
                      checked={showParcelLayer}
                      onChange={(e) => setShowParcelLayer(e.target.checked)}
                      className="h-4 w-4 accent-emerald-700"
                    />
                  </label>
                  <label className="flex cursor-pointer items-center justify-between">
                    <span>Garis Batas Desa (Outline)</span>
                    <input
                      type="checkbox"
                      checked={showDesaLayer}
                      onChange={(e) => setShowDesaLayer(e.target.checked)}
                      className="h-4 w-4 accent-emerald-700"
                    />
                  </label>
                  <label className="flex cursor-pointer items-center justify-between">
                    <span>Batas Kabupaten Wonosobo</span>
                    <input
                      type="checkbox"
                      checked={showWonosoboLayer}
                      onChange={(e) => setShowWonosoboLayer(e.target.checked)}
                      className="h-4 w-4 accent-emerald-700"
                    />
                  </label>
                </div>

                {showIdwParcelHeat && (
                  <div className="mt-3 border-t border-slate-200 pt-2.5">
                    <p className="text-[11px] font-semibold text-slate-600">
                      Parameter Gradasi Petak
                    </p>
                    <div className="mt-1.5 grid grid-cols-3 gap-1">
                      {(
                        [
                          ['fertility', 'Skor'],
                          ['n', 'N'],
                          ['p', 'P'],
                          ['k', 'K'],
                          ['ph', 'pH'],
                          ['moist', 'Moist'],
                        ] as const
                      ).map(([id, lbl]) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() => setHeatMetric(id)}
                          className={`rounded-md border py-1 text-[11px] font-medium cursor-pointer ${
                            heatMetric === id
                              ? 'border-emerald-700 bg-emerald-50 text-emerald-900'
                              : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Import / Export GeoJSON Persil */}
                <div className="mt-3.5 border-t border-slate-200 pt-3">
                  <p className="text-[11px] font-semibold text-slate-600">
                    Batas Kepemilikan (GeoJSON Persil)
                  </p>
                  <div className="mt-2 grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex h-8 items-center justify-center gap-1 rounded-lg border border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                    >
                      <Upload className="h-3 w-3" />
                      Impor GeoJSON
                    </button>
                    <button
                      type="button"
                      disabled={parcels.length === 0}
                      onClick={handleExportParcelsGeoJson}
                      className="inline-flex h-8 items-center justify-center gap-1 rounded-lg border border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                    >
                      <Download className="h-3 w-3" />
                      Ekspor
                    </button>
                  </div>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".geojson,.json,application/geo+json,application/json"
                    onChange={handleImportGeoJson}
                    className="hidden"
                  />
                  {parcelImportMessage && (
                    <p className="mt-1.5 text-[11px] text-emerald-800">
                      {parcelImportMessage}
                    </p>
                  )}
                </div>

                {/* Cloud Sync Status (Mobile & Desktop quick access) */}
                <div className="mt-3.5 border-t border-slate-200 pt-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-800">
                      <Cloud
                        className={`h-3.5 w-3.5 ${
                          cloudSyncing
                            ? 'animate-pulse text-amber-600'
                            : cloudUser
                              ? 'text-emerald-700'
                              : 'text-slate-400'
                        }`}
                      />
                      <span>
                        {cloudUser
                          ? `Cloud: ${cloudUser.displayName?.split(' ')[0] || 'Aktif'}`
                          : 'Simpan Cloud (Lintas HP)'}
                      </span>
                    </div>
                    {!cloudUser && (
                      <button
                        type="button"
                        onClick={onSignInGoogle}
                        className="rounded-lg bg-emerald-900 px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-emerald-800 cursor-pointer"
                      >
                        Masuk Google
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* FLOATING PARCEL DRAWING & GPS WALK CONTROLS */}
          {isDrawingParcel && (
            <div className="fixed inset-x-3 bottom-[76px] z-30 rounded-2xl border border-slate-200 bg-white/95 p-3.5 shadow-2xl backdrop-blur-md md:absolute md:inset-x-auto md:bottom-4 md:left-1/2 md:w-[480px] md:-translate-x-1/2">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-bold text-slate-900">
                    {isWalkingGps
                      ? `Rekam Keliling GPS Aktif (${draftPoints.length} titik)`
                      : `Mode Gambar Bidang (${draftPoints.length} titik)`}
                  </p>
                  <p className="text-[11px] text-slate-600">
                    {draftPoints.length < 3
                      ? isWalkingGps
                        ? 'Jalan menyusuri batas lahan — titik otomatis terekam tiap 3m.'
                        : 'Ketuk peta atau aktifkan Keliling GPS untuk berjalan menyusuri batas.'
                      : `Perkiraan luas: ${formatParcelArea(computeParcelAreaM2(draftPoints), areaUnit)}`}
                    {walkGpsAccuracy !== null && isWalkingGps
                      ? ` · Akurasi GPS ±${walkGpsAccuracy}m`
                      : ''}
                  </p>
                </div>
              </div>

              {walkGpsError && (
                <p className="mt-1.5 text-[11px] text-red-700">
                  {walkGpsError}
                </p>
              )}

              <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleToggleGpsWalk}
                  className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-[11px] font-semibold cursor-pointer ${
                    isWalkingGps
                      ? 'border-emerald-700 bg-emerald-900 text-white'
                      : 'border-emerald-200 bg-emerald-50 text-emerald-900 hover:bg-emerald-100'
                  }`}
                >
                  <Footprints className="h-3.5 w-3.5" />
                  {isWalkingGps ? 'Hentikan GPS' : 'Keliling GPS'}
                </button>

                <button
                  type="button"
                  onClick={handlePinCurrentGpsVertex}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <Crosshair className="h-3.5 w-3.5 text-emerald-700" />
                  + Titik GPS
                </button>

                <button
                  type="button"
                  onClick={() => setDraftPoints((p) => p.slice(0, -1))}
                  disabled={draftPoints.length === 0}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                >
                  <Undo2 className="h-3.5 w-3.5" />
                  Undo
                </button>

                <button
                  type="button"
                  onClick={() => {
                    stopGpsWatch();
                    setIsDrawingParcel(false);
                    setDraftPoints([]);
                  }}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Batal
                </button>

                <button
                  type="button"
                  disabled={draftPoints.length < 3}
                  onClick={() => setShowSaveParcelModal(true)}
                  className="ml-auto inline-flex h-8 items-center gap-1 rounded-lg bg-emerald-900 px-3 text-[11px] font-semibold text-white hover:bg-emerald-800 disabled:opacity-40 cursor-pointer"
                >
                  <Check className="h-3.5 w-3.5" />
                  Simpan
                </button>
              </div>
            </div>
          )}

          {/* FLOATING SELECTED PARCEL CARD */}
          {selectedParcel && selectedParcelStats && !isDrawingParcel && (
            <div className="fixed inset-x-3 bottom-[76px] z-30 max-h-[65dvh] overflow-y-auto rounded-2xl border border-slate-200 bg-white/95 p-4 shadow-2xl backdrop-blur-md md:absolute md:inset-x-auto md:bottom-4 md:left-4 md:w-[410px]">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-slate-500">
                      Bidang Tanah ·{' '}
                      {formatParcelArea(selectedParcelStats.areaM2, areaUnit)}
                    </span>
                    {selectedParcel.syncedToCloud && (
                      <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-emerald-700">
                        <Cloud className="h-3 w-3" />
                        Cloud
                      </span>
                    )}
                  </div>
                  <h3 className="text-sm font-bold text-slate-900">
                    {selectedParcel.name}
                  </h3>
                  <p className="text-xs text-slate-600">
                    {selectedParcel.owner ? `Pemilik: ${selectedParcel.owner} · ` : ''}
                    Target: {selectedParcelStats.targetCrop.nama}
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  {(!selectedParcel.uid ||
                    selectedParcel.uid === cloudUser?.uid) && (
                    <button
                      type="button"
                      onClick={() => onToggleShareParcel(selectedParcel)}
                      title={
                        selectedParcel.isShared
                          ? 'Dibagikan (bisa dilihat dari akun/HP lain). Klik untuk jadikan pribadi.'
                          : 'Pribadi (hanya akun Anda). Klik untuk bagikan ke HP lain.'
                      }
                      className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2 text-[11px] font-semibold cursor-pointer ${
                        selectedParcel.isShared
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {selectedParcel.isShared ? (
                        <Share2 className="h-3.5 w-3.5" />
                      ) : (
                        <Lock className="h-3.5 w-3.5" />
                      )}
                      {selectedParcel.isShared ? 'Dibagikan' : 'Pribadi'}
                    </button>
                  )}
                  {(!selectedParcel.uid ||
                    selectedParcel.uid === cloudUser?.uid) && (
                    <button
                      type="button"
                      onClick={() => handleDeleteParcel(selectedParcel.id)}
                      title="Hapus bidang ini"
                      className="flex h-8 w-8 items-center justify-center rounded-lg text-red-600 hover:bg-red-50 cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setSelectedParcel(null)}
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {selectedParcelStats.samples.length > 0 ? (
                <div className="mt-3 space-y-2.5">
                  <div className="grid grid-cols-4 gap-1.5 text-center">
                    <div className="rounded-lg border border-slate-200 bg-slate-50 py-1.5">
                      <span className="block text-[10px] text-slate-500">
                        Rata N
                      </span>
                      <span className="font-mono-data text-xs font-bold text-slate-900">
                        {selectedParcelStats.avgN.toFixed(0)}
                      </span>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-slate-50 py-1.5">
                      <span className="block text-[10px] text-slate-500">
                        Rata P
                      </span>
                      <span className="font-mono-data text-xs font-bold text-slate-900">
                        {selectedParcelStats.avgP.toFixed(0)}
                      </span>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-slate-50 py-1.5">
                      <span className="block text-[10px] text-slate-500">
                        Rata K
                      </span>
                      <span className="font-mono-data text-xs font-bold text-slate-900">
                        {selectedParcelStats.avgK.toFixed(0)}
                      </span>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-slate-50 py-1.5">
                      <span className="block text-[10px] text-slate-500">
                        Rata pH
                      </span>
                      <span className="font-mono-data text-xs font-bold text-slate-900">
                        {selectedParcelStats.avgPh.toFixed(1)}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onAnalyzeParcel(selectedParcel)}
                      className="flex-1 rounded-lg bg-emerald-900 py-2 text-xs font-semibold text-white hover:bg-emerald-800 cursor-pointer"
                    >
                      Analisis &amp; Racik Pupuk ({selectedParcelStats.samples.length} Titik)
                    </button>
                    {selectedParcelStats.sheetPoints.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          const pt =
                            selectedParcelStats.sheetPoints[
                              selectedParcelStats.sheetPoints.length - 1
                            ];
                          setSelectedParcel(null);
                          onSelectMeasurement(pt);
                        }}
                        className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        Titik Sheet
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <p className="mt-2.5 text-xs text-slate-600">
                  Belum ada titik pembacaan sensor di dalam batas bidang tanah
                  ini. Rekam titik lewat menu Survei &amp; Alat untuk memunculkan
                  gradasi IDW.
                </p>
              )}

              <div className="mt-3">
                <ParcelPhotosPanel
                  parcel={selectedParcel}
                  cloudUser={cloudUser}
                  onSignInRequest={onSignInGoogle}
                  onPhotoCountChanged={onPhotoCountChanged}
                  compact
                />
              </div>
            </div>
          )}

          {/* MAP LEGEND (Bottom Left, hides on mobile when a floating card is active) */}
          <div
            className={`absolute bottom-3 left-3 z-10 rounded-xl border border-slate-200 bg-white/95 px-3 py-2 text-[11px] text-slate-700 shadow-sm backdrop-blur-xs ${
              hasActiveFloatingCard ? 'hidden md:block' : ''
            }`}
          >
            {showIdwParcelHeat && parcels.some((p) => (parcelStatsMap.get(p.id)?.samples.length ?? 0) > 0) ? (
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-3">
                  <span className="font-semibold text-slate-900">
                    Gradasi IDW: {getMetricRangeLabel(heatMetric).label}
                  </span>
                  <div className="flex items-center gap-1">
                    {(['fertility', 'n', 'p', 'k', 'ph'] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setHeatMetric(m)}
                        className={`rounded px-1.5 py-0.5 text-[10px] font-semibold cursor-pointer ${
                          heatMetric === m
                            ? 'bg-emerald-900 text-white'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        {m === 'fertility' ? 'Skor' : m.toUpperCase()}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[10px] text-red-700">
                    {getMetricRangeLabel(heatMetric).lowLabel}
                  </span>
                  <div
                    className="h-2 w-28 rounded-full"
                    style={{
                      background:
                        'linear-gradient(90deg, #DC2626 0%, #F59E0B 50%, #16A34A 100%)',
                    }}
                  />
                  <span className="text-[10px] text-emerald-800">
                    {getMetricRangeLabel(heatMetric).highLabel}
                  </span>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-3">
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <span className="h-2.5 w-2.5 rounded-full bg-emerald-600" />
                  Optimal
                </span>
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <span className="h-2.5 w-2.5 rounded-full bg-amber-500" />
                  Perhatian
                </span>
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <span className="h-2.5 w-2.5 rounded-full bg-red-600" />
                  Kritis
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Selected Point Detail Panel (Desktop Right Drawer + Mobile Floating Card) */}
        {selectedMeasurement && (
          <MeasurementDetailPanel
            measurement={selectedMeasurement}
            allMeasurements={measurements}
            kamusList={kamusList}
            parcels={parcels}
            areaUnit={areaUnit}
            onClose={() => onSelectMeasurement(null)}
            onSelectMeasurement={(m) => onSelectMeasurement(m)}
            onAnalyzeParcel={onAnalyzeParcel}
            onAnalyzeMeasurement={onAnalyzeMeasurement}
            mode="drawer"
          />
        )}
      </div>

      {/* Save Drawn Parcel Modal */}
      {showSaveParcelModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleSaveDrawnParcel}
            className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl"
          >
            <h3 className="text-base font-bold text-slate-900">
              Simpan Batas Bidang Tanah
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              Luas terukur: {formatParcelArea(computeParcelAreaM2(draftPoints), areaUnit)}
            </p>

            <div className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Nama Bidang / Kode Persil
                </label>
                <input
                  type="text"
                  required
                  value={parcelNameInput}
                  onChange={(e) => setParcelNameInput(e.target.value)}
                  placeholder="Contoh: Kebun Singkong Blok A"
                  className="h-10 w-full rounded-lg border border-slate-200 px-3 text-xs focus:border-emerald-700 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Komoditas Target
                </label>
                <select
                  value={parcelCropInput}
                  onChange={(e) => setParcelCropInput(e.target.value)}
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-800 focus:border-emerald-700 focus:outline-none"
                >
                  {kamusList.map((k) => (
                    <option key={k.id} value={k.nama}>
                      {k.nama}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Nama Pemilik / Kelompok Tani (Opsional)
                </label>
                <input
                  type="text"
                  value={parcelOwnerInput}
                  onChange={(e) => setParcelOwnerInput(e.target.value)}
                  placeholder="Contoh: Pak Slamet / Gapoktan Karangsari"
                  className="h-10 w-full rounded-lg border border-slate-200 px-3 text-xs focus:border-emerald-700 focus:outline-none"
                />
              </div>

              <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={parcelShareInput}
                  onChange={(e) => setParcelShareInput(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-emerald-700"
                />
                <span>
                  <strong className="block text-slate-900">
                    Bagikan agar bisa dilihat dari HP / akun lain
                  </strong>
                  <span className="text-[11px] text-slate-500">
                    {cloudUser
                      ? 'Langsung tersinkronisasi ke database cloud.'
                      : 'Masuk Google untuk mengaktifkan sinkronisasi lintas HP.'}
                  </span>
                </span>
              </label>
            </div>

            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowSaveParcelModal(false)}
                className="h-10 rounded-lg border border-slate-200 px-4 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Kembali
              </button>
              <button
                type="submit"
                className="h-10 rounded-lg bg-emerald-900 px-4 text-xs font-semibold text-white hover:bg-emerald-800 cursor-pointer"
              >
                Simpan Bidang
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
