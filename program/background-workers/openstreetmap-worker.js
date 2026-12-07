// OSM タイルの取得・読み取り・表面の地図の画像・建物メッシュ作りを、描画とは別のスレッドで行う。
// 受け取り: { id, kind: 'surface'|'buildings', z, x, y, heights(Float32Array|null) }
// 返す:     { id, result } または { id, error }
import { LOADER } from '../settings.js';
import { tileKey } from '../map-coordinates.js';
import { fetchOsmTile } from '../map-data/openstreetmap-tiles.js';
import { paintMapSurface } from '../terrain/map-surface-painting.js';
import { buildBuildingMesh } from '../terrain/building-mesh.js';
import { heightSampler } from '../terrain/terrain-mesh.js';
import { OSM_JOB } from '../map-data/openstreetmap-job-types.js';
import { OSM } from '../settings.js';

/** 読み取り済みのタイル(新しいものほど後ろ) */
const layerCache = new Map();

async function layersFor(z, x, y) {
  const key = tileKey(z, x, y);
  if (layerCache.has(key)) {
    const hit = layerCache.get(key);
    layerCache.delete(key); layerCache.set(key, hit);
    return hit;
  }
  const layers = fetchOsmTile(z, x, y);
  layerCache.set(key, layers);
  layers.catch(() => layerCache.delete(key));
  while (layerCache.size > LOADER.WORKER_TILE_CACHE) layerCache.delete(layerCache.keys().next().value);
  return layers;
}

const JOBS = {
  [OSM_JOB.SURFACE]: (layers, { z, x, y }, source) => {
    const image = paintMapSurface(layers, { z, x, y }, source);
    return { result: image, transfer: image ? [image.data.buffer] : [] };
  },
  [OSM_JOB.BUILDINGS]: (layers, { heights }) => {
    const mesh = heights ? buildBuildingMesh(layers, heightSampler(heights)) : null;
    return { result: mesh, transfer: mesh ? [mesh.vertices.buffer, mesh.indices.buffer] : [] };
  },
};

self.onmessage = async ({ data }) => {
  const { id, kind, z, x, y } = data;
  try {
    // データより細かいズームのタイルは、OSM の最も細かいズームの親タイルのデータから描く
    const dz = Math.max(0, z - OSM.MAX_ZOOM);
    const source = { z: z - dz, x: x >> dz, y: y >> dz };
    const layers = await layersFor(source.z, source.x, source.y);
    if (!layers) { self.postMessage({ id, result: null }); return; }
    const { result, transfer } = JOBS[kind](layers, data, source);
    self.postMessage({ id, result }, transfer);
  } catch (err) {
    self.postMessage({ id, error: String(err?.message ?? err) });
  }
};
