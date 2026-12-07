// 経緯度とウェブメルカトル座標(0〜1)の変換。
import { EARTH_CIRCUMFERENCE_M } from './settings.js';

const HALF_TURN_DEG = 180, FULL_TURN_DEG = 360;
const DEG = Math.PI / HALF_TURN_DEG;

export const lonToX = (lon) => (lon + HALF_TURN_DEG) / FULL_TURN_DEG;
export const latToY = (lat) => {
  const r = lat * DEG;
  return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2;
};
export const xToLon = (x) => x * FULL_TURN_DEG - HALF_TURN_DEG;
export const yToLat = (y) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) / DEG;

/** メルカトルの拡大率 1/cos(緯度)。シェーダーでも同じ式を使う。 */
export const secAt = (y) => Math.cosh(Math.PI * (1 - 2 * y));

/** メルカトル 1 単位が地上で何 m か */
export const metersPerUnit = (y) => EARTH_CIRCUMFERENCE_M / secAt(y);

export const tileCount = (z) => 2 ** z;
export const tileKey = (z, x, y) => `${z}/${x}/${y}`;

/** {z}{x}{y} を埋めたタイルの URL */
export const tileUrl = (template, z, x, y) =>
  template.replace('{z}', z).replace('{x}', x).replace('{y}', y);

export const toRadians = (deg) => deg * DEG;

/** 方位(北=0、時計回り)と高度から、描画座標(+x 東、-z 北、+y 上)の単位ベクトル */
export function directionFromAzEl(azDeg, elDeg) {
  const az = azDeg * DEG, el = elDeg * DEG;
  return [Math.cos(el) * Math.sin(az), Math.sin(el), -Math.cos(el) * Math.cos(az)];
}
