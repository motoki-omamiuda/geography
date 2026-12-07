// 地域のデータを、ブラウザの保存領域(Cache Storage)から先に探して取得する。
// 画面側と Web Worker の両方から使う(どちらでも Cache Storage が使える)。
import { REGION } from '../settings.js';
import { HTTP_STATUS } from './http-status.js';

let cachePromise = null;
/**
 * 保存領域を開く。localhost 以外の http で開いた場合など、保存領域が使えない環境では null
 * (そのときは保存せず、毎回取得する)。
 */
const openCache = () => (cachePromise ??= (typeof caches === 'undefined'
  ? Promise.resolve(null)
  : caches.open(REGION.CACHE_NAME).catch((err) => { console.warn('保存領域が使えません', err); return null; })));

/** 保存してよい応答か(データ無しの 404 も「無い」と分かったことを保存する) */
const storable = (res) => res.ok || res.status === HTTP_STATUS.NOT_FOUND;

/**
 * 保存領域にあればそれを返し、無ければ取得して保存する。
 * @param store 取得したものを保存するか(地域の外のデータは保存しない)
 */
export async function cachedFetch(url, store = true) {
  const cache = await openCache();
  const hit = cache && (await cache.match(url));
  if (hit) return hit;
  const res = await fetch(url, { mode: 'cors' });
  if (cache && store && storable(res)) await cache.put(url, res.clone()).catch((err) => console.warn(err));
  return res;
}

/** 保存領域にあるか(下ごしらえで、取得済みのものを飛ばすため) */
export async function isCached(url) {
  const cache = await openCache();
  return Boolean(cache && (await cache.match(url)));
}

/** 保存領域が使えるか(使えないときは下ごしらえをしない) */
export async function canStore() { return Boolean(await openCache()); }
