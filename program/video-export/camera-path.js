// カメラの動きを記録し、動画の1コマごとの位置に直す。
// GPU が無いと操作中の描画はまばら(毎秒数コマ)なので、記録した点の間を補い、なめらかにしてから書き出す。
import { EXPORT } from '../settings.js';

const MS_PER_S = 1000;
const FULL_TURN_DEG = 360;
const HALF_TURN_DEG = 180;

/** カメラの状態のうち、動画に必要なもの */
export const snapshot = (cam) => ({ tx: cam.tx, ty: cam.ty, dist: cam.dist, az: cam.az, el: cam.el, groundH: cam.groundH });

export class CameraPathRecorder {
  constructor() { this.points = null; }
  get active() { return Boolean(this.points); }

  start(cam, now) { this.points = [{ t: now, ...snapshot(cam) }]; }

  /** 毎フレーム呼ぶ。止まっている間も時間は進むので、同じ位置でも記録する */
  sample(cam, now) { if (this.points) this.points.push({ t: now, ...snapshot(cam) }); }

  /**
   * 記録を終え、fps ごとのカメラの状態の配列を返す
   * @returns {object[]} 1コマごとのカメラの状態
   */
  stop(cam, now, fps) {
    this.sample(cam, now);
    const pts = unwrapAzimuth(this.points);
    this.points = null;
    const t0 = pts[0].t, seconds = (pts[pts.length - 1].t - t0) / MS_PER_S;
    const count = Math.max(1, Math.round(seconds * fps));
    const frames = [];
    let k = 0;
    for (let i = 0; i < count; i++) {
      const t = t0 + (i / fps) * MS_PER_S;
      while (k < pts.length - 2 && pts[k + 1].t < t) k++;
      frames.push(interpolate(pts[k], pts[k + 1] ?? pts[k], t));
    }
    return smooth(frames, Math.round(EXPORT.PATH_SMOOTHING_SEC * fps));
  }
}

/** 1周回る動きの、1コマごとのカメラの状態 */
export function orbitFrames(cam, seconds, fps) {
  const start = snapshot(cam), count = Math.round(seconds * fps);
  return Array.from({ length: count }, (_, i) => ({ ...start, az: start.az + FULL_TURN_DEG * (i / count) }));
}

/** 方位が 359°→1° のように飛ばないよう、つながった角度にする */
function unwrapAzimuth(points) {
  const out = [points[0]];
  for (let i = 1; i < points.length; i++) {
    let d = points[i].az - out[i - 1].az;
    d -= FULL_TURN_DEG * Math.round(d / FULL_TURN_DEG);
    if (Math.abs(d) > HALF_TURN_DEG) d -= Math.sign(d) * FULL_TURN_DEG;
    out.push({ ...points[i], az: out[i - 1].az + d });
  }
  return out;
}

function interpolate(a, b, t) {
  const f = b.t > a.t ? Math.min(Math.max((t - a.t) / (b.t - a.t), 0), 1) : 0;
  const lerp = (x, y) => x + (y - x) * f;
  return {
    tx: lerp(a.tx, b.tx), ty: lerp(a.ty, b.ty),
    dist: Math.exp(lerp(Math.log(a.dist), Math.log(b.dist))),   // 拡大は比で補う
    az: lerp(a.az, b.az), el: lerp(a.el, b.el), groundH: lerp(a.groundH, b.groundH),
  };
}

/** 前後 radius コマの平均をとって、動きのカクつきをならす */
function smooth(frames, radius) {
  if (radius < 1) return frames;
  const keys = Object.keys(frames[0]);
  return frames.map((_, i) => {
    const lo = Math.max(0, i - radius), hi = Math.min(frames.length - 1, i + radius);
    const out = {};
    for (const key of keys) {
      let s = 0;
      for (let j = lo; j <= hi; j++) s += key === 'dist' ? Math.log(frames[j][key]) : frames[j][key];
      s /= hi - lo + 1;
      out[key] = key === 'dist' ? Math.exp(s) : s;
    }
    return out;
  });
}
