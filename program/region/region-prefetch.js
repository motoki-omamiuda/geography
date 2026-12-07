// 下ごしらえ: 地域のタイル(標高と OpenStreetMap)を最初に一度だけまとめて取得し、保存領域に入れる。
// 取得済みのものは飛ばすので、2回目以降はすぐ終わる。途中で閉じても、続きから再開できる。
import { DEM, OSM, REGION } from '../settings.js';
import { prefetchTiles } from './region-area.js';
import { cachedFetch, isCached, canStore } from '../map-data/cached-fetch.js';
import { demTileUrl } from '../map-data/elevation-tiles.js';
import { osmTileUrl } from '../map-data/openstreetmap-tiles.js';

/**
 * @param onProgress (done, total) => void
 * @returns {Promise<{ total: number, failed: number, stored: boolean }>} stored: 保存領域が使えたか
 */
export async function prefetchRegion(onProgress) {
  if (!(await canStore())) return { total: 0, failed: 0, stored: false };
  const urls = [];
  for (const { z, x, y } of prefetchTiles(DEM.MIN_ZOOM, DEM.MAX_ZOOM, REGION.OUTSIDE_MAX_ZOOM)) {
    urls.push(demTileUrl(z, x, y));
    if (z <= OSM.MAX_ZOOM) urls.push(await osmTileUrl(z, x, y));
  }
  let next = 0, done = 0, failed = 0;
  const worker = async () => {
    while (next < urls.length) {
      const url = urls[next++];
      try {
        if (!(await isCached(url))) await cachedFetch(url);
      } catch (err) {
        console.warn(err);
        failed++;
      }
      onProgress(++done, urls.length);
    }
  };
  await Promise.all(Array.from({ length: REGION.PREFETCH_PARALLEL }, worker));
  return { total: urls.length, failed, stored: true };
}
