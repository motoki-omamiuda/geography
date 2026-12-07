// カメラ: 注視点(メルカトル座標)を中心に、方位・仰角・距離で見る。
// 移動・回転・カーソル位置への拡大を扱う。動画の動き(1周・記録した動き)は video-export が作る。
import { CAMERA, VIEW, EARTH_CIRCUMFERENCE_M } from './settings.js';
import { clampToRegion } from './region/region-area.js';
import { lonToX, latToY, xToLon, yToLat, secAt, metersPerUnit, toRadians } from './map-coordinates.js';
import { clamp } from './calculation/number-helpers.js';
import { perspective, lookAt, multiply } from './calculation/matrix.js';

const M_PER_KM = 1000;
const UP = [0, 1, 0];

export class Camera {
  constructor() {
    this.tx = 0; this.ty = 0; this.dist = 1;
    this.az = CAMERA.START_AZ_DEG; this.el = CAMERA.START_EL_DEG;
    this.groundH = 0;
    this.fov = toRadians(VIEW.FOV_DEG);
    this.aspect = VIEW.WIDTH / VIEW.HEIGHT;
  }

  get lat() { return yToLat(this.ty); }
  get lon() { return xToLon(this.tx); }

  /** 「見える範囲(km)」が画面の短い辺に収まる距離(メルカトル単位) */
  distForRange(rangeKm, lat) {
    const shortFov = 2 * Math.atan(Math.tan(this.fov / 2) * Math.min(this.aspect, 1));
    const meters = (rangeKm * M_PER_KM / (2 * Math.tan(shortFov / 2))) * CAMERA.RANGE_FIT_MARGIN;
    return meters / (EARTH_CIRCUMFERENCE_M * Math.cos(toRadians(lat)));
  }

  jumpTo(lat, lon, rangeKm) {
    this.tx = lonToX(lon); this.ty = latToY(lat); this.dist = this.distForRange(rangeKm, lat);
    this.#clampDist();
  }

  /** 動画の1コマの状態(tx, ty, dist, az, el, groundH)にそろえる */
  applyState(state) { Object.assign(this, state); }

  /**
   * 時間を進める。
   * @returns {boolean} 見た目が変わったか
   */
  update(dt, { groundHeight }) {
    let changed = false;
    const gh = groundHeight(this.tx, this.ty);
    if (Math.abs(gh - this.groundH) > CAMERA.GROUND_EPSILON_M) {
      this.groundH += (gh - this.groundH) * Math.min(dt * CAMERA.GROUND_FOLLOW_PER_S, 1);
      changed = true;
    }
    return changed;
  }

  /** 画面上のドラッグ量(描画の画素)だけ地図を動かす */
  pan(dxPx, dyPx) {
    const az = toRadians(this.az), s = 2 * Math.tan(this.fov / 2) / VIEW.HEIGHT * this.dist;
    const depth = 1 / Math.max(Math.sin(toRadians(this.el)), CAMERA.PAN_MIN_SIN_EL);
    this.tx -= (dxPx * Math.cos(az) + dyPx * Math.sin(az) * depth) * s;
    this.ty -= (-dxPx * Math.sin(az) + dyPx * Math.cos(az) * depth) * s;
    [this.tx, this.ty] = clampToRegion(this.tx, this.ty, CAMERA.PAN_MARGIN_KM);
  }

  rotate(dxPx, dyPx) {
    this.az -= dxPx * CAMERA.ROTATE_AZ_DEG_PER_PX;
    this.el = clamp(this.el + dyPx * CAMERA.ROTATE_EL_DEG_PER_PX, CAMERA.EL_MIN_DEG, CAMERA.EL_MAX_DEG);
  }

  /** ホイールの量に応じて、画面上の位置(ndcX, ndcY は -1〜1)に向かって近づく・離れる */
  zoomWheel(wheelDelta, ndcX, ndcY) { this.zoomAt(Math.exp(wheelDelta * CAMERA.ZOOM_PER_WHEEL_DELTA), ndcX, ndcY); }

  /**
   * 距離を factor 倍にし、画面上の位置の地面が同じ場所に見え続けるよう注視点も動かす(Google Earth と同じ動き)。
   * 地平線より上を指したときは、画面の中心に向かって拡大する。
   */
  zoomAt(factor, ndcX, ndcY) {
    const before = this.dist;
    this.dist *= factor;
    this.#clampDist();
    const k = this.dist / before;
    const hit = this.#groundUnder(ndcX, ndcY);
    if (!hit) return;
    // 描画座標(注視点まで 1)の地面の点へ、(1 - k) の割合だけ注視点を寄せる
    this.tx += hit[0] * before * (1 - k);
    this.ty += hit[1] * before * (1 - k);
    [this.tx, this.ty] = clampToRegion(this.tx, this.ty, CAMERA.PAN_MARGIN_KM);
  }

  /** 画面上の位置から視線を伸ばし、注視点の高さの水平面と交わる点(描画座標の x, z) */
  #groundUnder(ndcX, ndcY) {
    const az = toRadians(this.az), el = toRadians(this.el);
    const eye = [Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)];
    const f = eye.map((v) => -v);                                   // 前(注視点へ向かう向き)
    const r = [Math.cos(az), 0, -Math.sin(az)];                     // 右
    const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];   // 上 = 右 × 前
    const t = Math.tan(this.fov / 2);
    const d = f.map((v, i) => v + r[i] * ndcX * t * this.aspect + u[i] * ndcY * t);
    if (d[1] >= 0) return null;                                     // 地平線より上
    const s = -eye[1] / d[1];
    return [eye[0] + d[0] * s, eye[2] + d[2] * s];
  }

  #clampDist() {
    const m = metersPerUnit(this.ty);
    this.dist = clamp(this.dist, CAMERA.DIST_MIN_M / m, CAMERA.DIST_MAX_M / m);
  }

  /** 見ている距離(m)。等高線の自動間隔などに使う */
  get viewMeters() { return this.dist * metersPerUnit(this.ty); }

  /**
   * このフレームの視点。描画座標は「注視点を原点、注視点までの距離を 1」とする。
   * @param exag 高さの強調
   */
  frameView(exag) {
    const hk = exag / EARTH_CIRCUMFERENCE_M / this.dist;
    const targetY = this.groundH * hk * secAt(this.ty);
    const az = toRadians(this.az), el = toRadians(this.el);
    const eye = [Math.cos(el) * Math.sin(az), targetY + Math.sin(el), Math.cos(el) * Math.cos(az)];
    const mvp = multiply(perspective(this.fov, this.aspect, VIEW.NEAR, VIEW.FAR), lookAt(eye, [0, targetY, 0], UP));
    return {
      mvp, eye, hk, targetY, exag,
      tx: this.tx, ty: this.ty, dist: this.dist,
      near: VIEW.NEAR, far: VIEW.FAR,
      pxPerUnit: VIEW.HEIGHT / (2 * Math.tan(this.fov / 2)),
      el: this.el,
    };
  }
}
