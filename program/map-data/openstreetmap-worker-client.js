// OSM の処理を Web Worker に頼み、結果を Promise で受け取る。
import { LOADER, OSM } from '../settings.js';

export { OSM_JOB } from './openstreetmap-job-types.js';

const workers = [];
const pending = new Map();
let nextId = 0;

function ensureWorkers() {
  if (workers.length) return;
  for (let i = 0; i < LOADER.OSM_WORKERS; i++) {
    const w = new Worker(new URL('../background-workers/openstreetmap-worker.js', import.meta.url), { type: 'module' });
    w.onmessage = ({ data }) => {
      const p = pending.get(data.id);
      if (!p) return;
      pending.delete(data.id);
      if (data.error) p.reject(new Error(data.error)); else p.resolve(data.result);
    };
    workers.push(w);
  }
}

/** 同じデータのタイル(細かいズームは OSM の親タイル)は同じ Worker に送り、Worker 側の読み取り結果を使い回す */
function workerFor(z, x, y) {
  const dz = Math.max(0, z - OSM.MAX_ZOOM);
  return workers[((x >> dz) + (y >> dz)) % workers.length];
}

/**
 * @param kind OSM_JOB(openstreetmap-job-types.js)のどれか
 * @param heights 標高の格子(建物を地面に置くため)。送ると使えなくなるので複製して渡す
 */
export function processOsmTile(kind, z, x, y, heights = null) {
  ensureWorkers();
  const id = nextId++;
  const copy = heights ? heights.slice() : null;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    workerFor(z, x, y).postMessage({ id, kind, z, x, y, heights: copy }, copy ? [copy.buffer] : []);
  });
}
