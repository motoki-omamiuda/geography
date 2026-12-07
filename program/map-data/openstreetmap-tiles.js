// OpenFreeMap(OpenStreetMap)のベクトルタイルの取得。
import { OSM } from '../settings.js';
import { tileUrl } from '../map-coordinates.js';
import { decodeMvt } from './vector-tile-reader.js';
import { HTTP_STATUS } from './http-status.js';
import { cachedFetch } from './cached-fetch.js';

let templatePromise = null;

/** TileJSON から、版の入ったタイル URL の雛形を得る(1回だけ取得する) */
function tileTemplate() {
  // TileJSON も保存しておく。中のタイル URL には版が入るので、保存したタイルと版がそろう
  templatePromise ??= cachedFetch(OSM.TILEJSON_URL)
    .then((res) => { if (!res.ok) throw new Error(`OpenFreeMap TileJSON (HTTP ${res.status})`); return res.json(); })
    .then((json) => json.tiles[0])
    .catch((err) => { templatePromise = null; throw err; });
  return templatePromise;
}

/** OSM タイルの URL(下ごしらえでも使う) */
export const osmTileUrl = async (z, x, y) => tileUrl(await tileTemplate(), z, x, y);

/** 地図に使うレイヤを読む(保存領域にあればそこから)。OSM の最大ズームを超えるタイルは扱わない */
export async function fetchOsmTile(z, x, y) {
  if (z > OSM.MAX_ZOOM) return null;
  const res = await cachedFetch(await osmTileUrl(z, x, y));
  if (res.status === HTTP_STATUS.NOT_FOUND || res.status === HTTP_STATUS.NO_CONTENT) return {};
  if (!res.ok) throw new Error(`OSM タイルの取得に失敗 (HTTP ${res.status}) ${z}/${x}/${y}`);
  return decodeMvt(await res.arrayBuffer(), Object.values(OSM.LAYERS));
}
