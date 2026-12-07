// 国土地理院の標高タイル(PNG)を取得して、標高(m)の配列にする。
import { DEM } from '../settings.js';
import { tileUrl } from '../map-coordinates.js';
import { clamp } from '../calculation/number-helpers.js';
import { HTTP_STATUS } from './http-status.js';
import { cachedFetch } from './cached-fetch.js';

const RGB_STRIDE = 4, R_SHIFT = 2 ** 16, G_SHIFT = 2 ** 8;
const decodeCanvas = new OffscreenCanvas(DEM.TILE_PX, DEM.TILE_PX);
const decodeCtx = decodeCanvas.getContext('2d', { willReadFrequently: true });

/** 標高タイルの URL(下ごしらえでも使う) */
export const demTileUrl = (z, x, y) => tileUrl(DEM.URL, z, x, y);

/** 標高タイルを取得する(保存領域にあればそこから)。データの無い所(海など)は null */
export async function fetchDemTile(z, x, y) {
  const res = await cachedFetch(demTileUrl(z, x, y));
  if (res.status === HTTP_STATUS.NOT_FOUND) return null;
  if (!res.ok) throw new Error(`標高タイルの取得に失敗 (HTTP ${res.status}) ${z}/${x}/${y}`);
  const img = await createImageBitmap(await res.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  decodeCtx.clearRect(0, 0, DEM.TILE_PX, DEM.TILE_PX);
  decodeCtx.drawImage(img, 0, 0);
  img.close();
  return decodeHeights(decodeCtx.getImageData(0, 0, DEM.TILE_PX, DEM.TILE_PX).data);
}

/** PNG の RGB を標高(m)にする。無効値は 0(海)として扱う */
function decodeHeights(rgba) {
  const out = new Float32Array(DEM.TILE_PX * DEM.TILE_PX);
  for (let i = 0, j = 0; i < out.length; i++, j += RGB_STRIDE) {
    const v = rgba[j] * R_SHIFT + rgba[j + 1] * G_SHIFT + rgba[j + 2];
    if (v === DEM.NO_DATA) out[i] = 0;
    else out[i] = (v > DEM.NO_DATA ? v - DEM.SIGN_OFFSET : v) * DEM.UNIT_M;
  }
  return out;
}

/** 正方形の格子(1辺 size 個)を双線形補間で引く関数を返す。座標は格子の番号(小数可) */
export function gridSampler(values, size) {
  const last = size - 1;
  return (fx, fy) => {
    fx = clamp(fx, 0, last); fy = clamp(fy, 0, last);
    const ix = Math.min(Math.floor(fx), last - 1), iy = Math.min(Math.floor(fy), last - 1);
    const ax = fx - ix, ay = fy - iy, i = iy * size + ix;
    return (values[i] * (1 - ax) + values[i + 1] * ax) * (1 - ay)
      + (values[i + size] * (1 - ax) + values[i + size + 1] * ax) * ay;
  };
}
