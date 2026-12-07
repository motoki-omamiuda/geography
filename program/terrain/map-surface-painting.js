// 地形の表面に貼る地図の画像を、OSM のデータから描く(タイルごとに1枚)。
// 下から順に: 緑・土地の使われ方 → 公園・空港 → 水域 → 河川 → 道路 → 線路 → 建物の形
import { SURFACE, OSM, STYLE } from '../settings.js';
import { GEOM_TYPE } from '../map-data/vector-tile-reader.js';
import { metersPerUnit, tileCount } from '../map-coordinates.js';

const TILE_CENTER = 0.5;
const COLOR_MAX = 255;
const pixelsFor = (z) => (z >= SURFACE.DETAIL_FROM_ZOOM ? SURFACE.PX_DETAIL : SURFACE.PX_COARSE);
const cssColor = (rgb) => `rgb(${rgb.map((c) => Math.round(c * COLOR_MAX)).join(',')})`;
const isTunnel = (f) => f.props.brunnel === SURFACE.SKIP_BRUNNEL;

/**
 * @returns {{ width, height, data: Uint8ClampedArray } | null} 描くものが無ければ null
 */
/**
 * @param target 描くタイル { z, x, y }
 * @param source データを読んだタイル { z, x, y }(target と同じか、その祖先)。
 *               target の方が細かいときは、source のデータの target の部分だけを拡大して描く
 */
export function paintMapSurface(layers, target, source = target) {
  const { z, y } = target;
  if (!Object.values(layers).some((l) => l.features.length)) return null;
  const px = pixelsFor(z);
  const canvas = new OffscreenCanvas(px, px);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const n = tileCount(z);
  const metersPerPx = metersPerUnit((y + TILE_CENTER) / n) / n / px;
  const painter = new Painter(ctx, px, metersPerPx, target, source);
  const L = OSM.LAYERS;

  painter.polygonsByClass(layers[L.LANDCOVER], SURFACE.LANDCOVER);
  painter.polygonsByClass(layers[L.LANDUSE], SURFACE.LANDUSE);
  painter.polygons(layers[L.PARK], () => SURFACE.PARK);
  painter.polygons(layers[L.AEROWAY], () => SURFACE.AEROWAY);
  painter.polygons(layers[L.WATER], () => cssColor(STYLE.WATER));
  painter.waterways(layers[L.WATERWAY], cssColor(STYLE.WATER));
  painter.roads(layers[L.TRANSPORTATION], z);
  painter.rails(layers[L.TRANSPORTATION], z);
  if (z >= SURFACE.BUILDING_FOOTPRINT_FROM_ZOOM) painter.polygons(layers[L.BUILDING], () => SURFACE.BUILDING_FOOTPRINT);

  return { width: px, height: px, data: ctx.getImageData(0, 0, px, px).data };
}

/** タイル座標の図形を、画像の画素に合わせて描く道具 */
class Painter {
  constructor(ctx, px, metersPerPx, target, source) {
    Object.assign(this, { ctx, px, metersPerPx });
    const zoom = 2 ** (target.z - source.z);   // source のタイル1枚が target の何枚分か(1辺)
    this.zoom = zoom;
    // source のタイル座標で、target の左上がどこか(画像の画素)
    this.offsetX = (target.x - source.x * zoom) * px;
    this.offsetY = (target.y - source.y * zoom) * px;
  }

  /** 実際の幅(m)を画素にする。遠くで消えないよう最小幅を下回らない */
  widthPx(widthM, minPx) { return Math.max(widthM / this.metersPerPx, minPx); }

  trace(layer, f, close) {
    const s = (this.px * this.zoom) / layer.extent, ctx = this.ctx, ox = this.offsetX, oy = this.offsetY;
    for (const r of f.rings) {
      ctx.moveTo(r[0] * s - ox, r[1] * s - oy);
      for (let i = 2; i < r.length; i += 2) ctx.lineTo(r[i] * s - ox, r[i + 1] * s - oy);
      if (close) ctx.closePath();
    }
  }

  /** 面を塗る。colorOf(feature) が色を返したものだけ */
  polygons(layer, colorOf) {
    if (!layer) return;
    for (const f of layer.features) {
      const color = f.type === GEOM_TYPE.POLYGON && colorOf(f);
      if (!color) continue;
      this.ctx.beginPath();
      this.trace(layer, f, true);
      this.ctx.fillStyle = color;
      this.ctx.fill('evenodd');
    }
  }

  polygonsByClass(layer, palette) { this.polygons(layer, (f) => palette[f.props.class]); }

  stroke(layer, f, color, widthPx, dash = []) {
    const ctx = this.ctx;
    ctx.beginPath();
    this.trace(layer, f, false);
    ctx.strokeStyle = color;
    ctx.lineWidth = widthPx;
    ctx.setLineDash(dash);
    ctx.stroke();
  }

  waterways(layer, color) {
    if (!layer) return;
    const W = SURFACE.WATERWAY;
    for (const f of layer.features) {
      if (f.type !== GEOM_TYPE.LINE || isTunnel(f)) continue;
      const cls = f.props.class;
      this.stroke(layer, f, color, this.widthPx(W.WIDTH_M[cls] ?? W.DEFAULT_WIDTH_M, W.MIN_PX[cls] ?? W.DEFAULT_MIN_PX));
    }
  }

  /** 道路: まず全部の縁取り、次に全部の塗り。細い道から順に描き、太い道を上にする */
  roads(layer, z) {
    if (!layer) return;
    const shown = SURFACE.ROAD_ORDER.filter((c) => z >= SURFACE.ROAD[c].MIN_ZOOM);
    const byClass = new Map(shown.map((c) => [c, []]));
    for (const f of layer.features) {
      if (f.type === GEOM_TYPE.LINE && !isTunnel(f) && byClass.has(f.props.class)) byClass.get(f.props.class).push(f);
    }
    for (const pass of ['CASING', 'FILL']) {
      for (const [cls, list] of byClass) {
        const style = SURFACE.ROAD[cls];
        const color = style[pass];
        if (!color) continue;
        const width = this.widthPx(style.WIDTH_M, style.MIN_PX) * (pass === 'CASING' ? SURFACE.ROAD_CASING_RATIO : 1);
        for (const f of list) this.stroke(layer, f, color, width);
      }
    }
  }

  /** 線路: 灰色の線に白い破線を重ねる */
  rails(layer, z) {
    const R = SURFACE.RAIL;
    if (!layer || z < R.MIN_ZOOM) return;
    const width = this.widthPx(R.WIDTH_M, R.MIN_PX);
    const dash = Math.max(R.DASH_M / this.metersPerPx, width * 2);
    for (const f of layer.features) {
      if (f.type !== GEOM_TYPE.LINE || isTunnel(f) || !R.CLASSES.includes(f.props.class)) continue;
      this.stroke(layer, f, R.COLOR, width);
      this.stroke(layer, f, R.DASH_COLOR, width * R.DASH_WIDTH_RATIO, [dash, dash]);
    }
    this.ctx.setLineDash([]);
  }
}
