// タイルの読み込み待ち行列・キャッシュ・破棄。
// 1枚のタイルは「標高」「表面の地図(緑・道路・線路・水など)」「建物」の3つを別々に読み込む。
import { LOADER, DEM, BUILDINGS } from '../settings.js';
import { tileKey, tileCount } from '../map-coordinates.js';
import { fetchDemTile } from '../map-data/elevation-tiles.js';
import { processOsmTile, OSM_JOB } from '../map-data/openstreetmap-worker-client.js';
import { createTexture, createIndexedVao, deleteVao } from '../graphics/webgl-helpers.js';
import { buildTerrainVertices, heightSampler, childPixelHeights, segmentsFor } from './terrain-mesh.js';

export const STATE = { NEW: 'new', QUEUED: 'queued', LOADING: 'loading', READY: 'ready', ERROR: 'error' };
const KIND = { DEM: 'dem', SURFACE: OSM_JOB.SURFACE, BUILDINGS: OSM_JOB.BUILDINGS };
/** 読み込みの優先順(小さいほど先) */
const KIND_ORDER = { [KIND.DEM]: 0, [KIND.SURFACE]: 1, [KIND.BUILDINGS]: 2 };
const BUILDING_LAYOUT = [{ name: 'aUV', size: 2 }, { name: 'aGround', size: 1 }, { name: 'aHeight', size: 1 }, { name: 'aN', size: 3 }];

export class TileCache {
  /**
   * @param gridFor (分割数) => 共有の格子メッシュ(TileGrid)
   * @param buildingProgram 建物のシェーダー
   * @param onChange タイルが読み込まれたときに呼ぶ
   */
  constructor(gl, gridFor, buildingProgram, onChange) {
    Object.assign(this, { gl, gridFor, buildingProgram, onChange });
    this.tiles = new Map();
    this.queue = [];
    this.inFlight = 0;
    this.frame = 0;
    this.frameTime = performance.now();
  }

  get pending() { return this.inFlight + this.queue.length; }

  beginFrame() { this.frame++; this.frameTime = performance.now(); }

  /** タイルを取得(無ければ作る)し、今のフレームで使ったことを記録する */
  get(z, x, y) {
    const key = tileKey(z, x, y);
    let t = this.tiles.get(key);
    if (!t) {
      t = { key, z, x, y, last: 0, lastTime: 0, jobs: Object.fromEntries(Object.values(KIND).map((k) => [k, { state: STATE.NEW }])) };
      this.tiles.set(key, t);
    }
    t.last = this.frame;
    t.lastTime = this.frameTime;
    return t;
  }

  isReady(t) { return t.jobs[KIND.DEM].state === STATE.READY; }
  requestDem(t) { this.#enqueue(t, KIND.DEM); }
  requestSurface(t) { if (this.isReady(t) && !t.sea) this.#enqueue(t, KIND.SURFACE); }
  /** 建物はデータのズーム(BUILDINGS.MIN_ZOOM)のタイル単位で作る。それより細かいタイルの上には祖先の建物を描く */
  requestBuildings(t) { if (this.isReady(t) && !t.sea && t.z === BUILDINGS.MIN_ZOOM) this.#enqueue(t, KIND.BUILDINGS); }

  #enqueue(t, kind) {
    const s = t.jobs[kind];
    const retry = s.state === STATE.ERROR && performance.now() > s.retryAt;
    if (s.state !== STATE.NEW && !retry) return;
    s.state = STATE.QUEUED;
    this.queue.push({ t, kind });
  }

  /** 待ち行列から、同時に読み込める数まで読み込みを始める */
  pump() {
    // 粗いタイル・標高を先に(配列の末尾から取り出す)
    // 優先の高いものを配列の末尾に置き、末尾から取り出す。
    // 1. 今のフレームで見ているタイル 2. 標高 → 表面の地図 → 建物 3. 粗いズーム
    this.queue.sort((a, b) => a.t.last - b.t.last || KIND_ORDER[b.kind] - KIND_ORDER[a.kind] || b.t.z - a.t.z);
    while (this.inFlight < LOADER.MAX_IN_FLIGHT && this.queue.length) {
      const { t, kind } = this.queue.pop();
      const s = t.jobs[kind];
      if (this.frameTime - t.lastTime > LOADER.STALE_MS) { s.state = STATE.NEW; continue; }
      s.state = STATE.LOADING;
      this.inFlight++;
      const job = this.#loaders[kind](t);
      job.then(() => { s.state = STATE.READY; })
        .catch((err) => { console.warn(err); s.state = STATE.ERROR; s.retryAt = performance.now() + LOADER.RETRY_MS; })
        .finally(() => { this.inFlight--; this.onChange(); this.pump(); });
    }
  }

  async #loadDem(t) {
    const px = t.z > DEM.MAX_ZOOM ? this.#derivedHeights(t) : await fetchDemTile(t.z, t.x, t.y);
    if (!px) { Object.assign(t, { sea: true, minH: 0, maxH: 0 }); return; }
    const seg = segmentsFor(t.z);
    const { data, heights, minH, maxH } = buildTerrainVertices(px, t.z, t.y, seg);
    Object.assign(t, { sea: maxH <= DEM.SEA_LEVEL_M, heights, minH, maxH, terrain: this.gridFor(seg).createVao(data) });
  }

  /** データより細かいズームのタイルの標高を、親のタイルから作る。親が海なら null(海) */
  #derivedHeights(t) {
    const parent = this.tiles.get(tileKey(t.z - 1, t.x >> 1, t.y >> 1));
    if (!parent || !this.isReady(parent)) throw new Error(`親のタイルがまだありません ${t.key}`);
    return parent.heights ? childPixelHeights(parent.heights, t.x & 1, t.y & 1) : null;
  }

  // 河川・建物の取得・読み取り・メッシュ作りは Web Worker で行い、ここでは GPU に送るだけにする
  async #loadSurface(t) {
    const image = await processOsmTile(OSM_JOB.SURFACE, t.z, t.x, t.y);
    if (image && this.tiles.has(t.key)) t.surfaceTex = createTexture(this.gl, image);
  }

  async #loadBuildings(t) {
    const mesh = await processOsmTile(OSM_JOB.BUILDINGS, t.z, t.x, t.y, t.heights);
    if (mesh && this.tiles.has(t.key)) t.buildings = createIndexedVao(this.gl, this.buildingProgram, mesh.vertices, mesh.indices, BUILDING_LAYOUT);
  }

  #loaders = {
    [KIND.DEM]: (t) => this.#loadDem(t),
    [KIND.SURFACE]: (t) => this.#loadSurface(t),
    [KIND.BUILDINGS]: (t) => this.#loadBuildings(t),
  };

  /**
   * GPU のメモリを抑える。しばらく使っていないタイルは表面の画像と建物を先に捨て(また必要になれば読み直す)、
   * それでも数が多ければタイルごと捨てる。
   */
  evict() {
    const busy = (t) => Object.values(t.jobs).some(({ state }) => state === STATE.LOADING || state === STATE.QUEUED);
    for (const t of this.tiles.values()) {
      if (busy(t) || this.frame - t.last < LOADER.RELEASE_IDLE_FRAMES) continue;
      this.#releaseOsm(t);
    }
    if (this.tiles.size <= LOADER.CACHE_MAX) return;
    const old = [...this.tiles.values()].filter((t) => !busy(t) && t.last < this.frame).sort((a, b) => a.last - b.last);
    for (const t of old.slice(0, this.tiles.size - LOADER.CACHE_KEEP)) {
      this.#releaseOsm(t);
      deleteVao(this.gl, t.terrain);
      this.tiles.delete(t.key);
    }
  }

  #releaseOsm(t) {
    if (t.surfaceTex) { this.gl.deleteTexture(t.surfaceTex); t.surfaceTex = null; }
    if (t.buildings) { deleteVao(this.gl, t.buildings); t.buildings = null; }
    t.jobs[KIND.SURFACE] = { state: STATE.NEW };
    t.jobs[KIND.BUILDINGS] = { state: STATE.NEW };
  }

  /** 読み込み済みのいちばん細かいタイルから、地点(メルカトル座標)の標高を引く */
  groundHeight(mx, my) {
    for (let z = DEM.MAX_ZOOM; z >= DEM.MIN_ZOOM; z--) {
      const n = tileCount(z), tx = Math.floor(mx * n), ty = Math.floor(my * n);
      const t = this.tiles.get(tileKey(z, tx, ty));
      if (!t || !this.isReady(t)) continue;
      if (!t.heights) return 0;
      return Math.max(0, heightSampler(t.heights)(mx * n - tx, my * n - ty));
    }
    return 0;
  }
}

