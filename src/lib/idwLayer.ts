import L from 'leaflet';
import {type KamusTanaman} from './agronomy';
import {
  getSoilColorRgb,
  type HeatmapMetric,
  interpolateIdwValue,
} from './parcels';

export interface IdwParcelInput {
  id: string;
  coordinates: [number, number][];
  targetCrop?: KamusTanaman;
  samples: Array<{
    lat: number;
    lon: number;
    n: number;
    p: number;
    k: number;
    ph: number;
    moist: number;
  }>;
}

/**
 * Leaflet Canvas Layer yang merender interpolasi IDW (Inverse Distance Weighting)
 * sebagai gradasi warna mulus yang ter-klip ketat hanya di dalam poligon bidang tanah.
 */
export class ClippedIdwHeatmapLayer extends L.Layer {
  private canvas: HTMLCanvasElement | null = null;
  private parcels: IdwParcelInput[] = [];
  private metric: HeatmapMetric = 'fertility';
  private opacity = 0.68;

  constructor(
    parcels: IdwParcelInput[],
    metric: HeatmapMetric = 'fertility',
    opacity = 0.68
  ) {
    super();
    this.parcels = parcels;
    this.metric = metric;
    this.opacity = opacity;
  }

  setData(parcels: IdwParcelInput[], metric: HeatmapMetric) {
    this.parcels = parcels;
    this.metric = metric;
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
    canvas.style.zIndex = '260';
    this.canvas = canvas;

    map.getPanes().overlayPane.appendChild(canvas);
    map.on('moveend zoomend resize viewreset', this.redraw, this);
    this.redraw();
    return this;
  }

  onRemove(map: L.Map): this {
    map.off('moveend zoomend resize viewreset', this.redraw, this);
    if (this.canvas && this.canvas.parentNode) {
      this.canvas.parentNode.removeChild(this.canvas);
    }
    this.canvas = null;
    return this;
  }

  redraw = () => {
    const map = this._map;
    const canvas = this.canvas;
    if (!map || !canvas) return;

    const size = map.getSize();
    if (size.x <= 0 || size.y <= 0) return;

    const topLeft = map.containerPointToLayerPoint([0, 0]);
    L.DomUtil.setPosition(canvas, topLeft);

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = size.x * dpr;
    canvas.height = size.y * dpr;
    canvas.style.width = `${size.x}px`;
    canvas.style.height = `${size.y}px`;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.x, size.y);

    const offscreen = document.createElement('canvas');
    const offCtx = offscreen.getContext('2d');
    if (!offCtx) return;

    for (const parcel of this.parcels) {
      if (parcel.coordinates.length < 3 || parcel.samples.length === 0) {
        continue;
      }

      const screenPts = parcel.coordinates.map(([lat, lon]) =>
        map.latLngToContainerPoint([lat, lon])
      );

      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;

      for (const p of screenPts) {
        if (p.x < minX) minX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.x > maxX) maxX = p.x;
        if (p.y > maxY) maxY = p.y;
      }

      // Skip if completely outside viewport
      if (maxX < 0 || maxY < 0 || minX > size.x || minY > size.y) {
        continue;
      }

      const clampedMinX = Math.max(0, Math.floor(minX));
      const clampedMinY = Math.max(0, Math.floor(minY));
      const clampedMaxX = Math.min(size.x, Math.ceil(maxX));
      const clampedMaxY = Math.min(size.y, Math.ceil(maxY));

      const bw = clampedMaxX - clampedMinX;
      const bh = clampedMaxY - clampedMinY;
      if (bw < 2 || bh < 2) continue;

      // Adaptive sampling grid (smooth bilinear upscale inside polygon clip)
      const cols = Math.max(12, Math.min(64, Math.ceil(bw / 5)));
      const rows = Math.max(12, Math.min(64, Math.ceil(bh / 5)));

      offscreen.width = cols;
      offscreen.height = rows;
      const imgData = offCtx.createImageData(cols, rows);
      const data = imgData.data;
      const alphaByte = Math.round(this.opacity * 255);

      for (let r = 0; r < rows; r++) {
        const py = clampedMinY + ((r + 0.5) / rows) * bh;
        for (let c = 0; c < cols; c++) {
          const px = clampedMinX + ((c + 0.5) / cols) * bw;
          const latLng = map.containerPointToLatLng([px, py]);
          const val = interpolateIdwValue(
            latLng.lat,
            latLng.lng,
            parcel.samples,
            this.metric,
            parcel.targetCrop,
            2
          );
          const [red, green, blue] = getSoilColorRgb(
            val,
            this.metric,
            parcel.targetCrop
          );
          const idx = (r * cols + c) * 4;
          data[idx] = red;
          data[idx + 1] = green;
          data[idx + 2] = blue;
          data[idx + 3] = alphaByte;
        }
      }

      offCtx.putImageData(imgData, 0, 0);

      ctx.save();
      ctx.beginPath();
      screenPts.forEach((p, idx) => {
        if (idx === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      });
      ctx.closePath();
      ctx.clip();

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(offscreen, clampedMinX, clampedMinY, bw, bh);
      ctx.restore();
    }
  };
}
