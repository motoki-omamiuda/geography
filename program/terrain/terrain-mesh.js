// タイルの格子メッシュ(分割数ごとに全タイルで共有)と、タイルごとの頂点データ(標高と勾配)。
// 頂点: 格子 (分割数+1)^2 個 + 縁のスカート 4*(分割数+1) 個。スカートは LOD の境目の隙間を隠す。
// データより細かいズームのタイルは、地形を親から補うだけなので、分割数を減らして描く量を抑える。
import { MESH, DEM } from '../settings.js';
import { createBuffer, bindFloatAttributes } from '../graphics/webgl-helpers.js';
import { gridSampler } from '../map-data/elevation-tiles.js';
import { metersPerUnit, tileCount } from '../map-coordinates.js';

const SIDES = 4;
const HG_SIZE = 3;     // 頂点ごとの [標高, 東向き勾配, 南向き勾配]
const UV_SIZE = 3;     // 共有の頂点ごとの [u, v, スカートなら1]
const PIXEL_CENTER = 0.5;

/** 分割数ごとの格子の形(頂点の数・縁の頂点の並び) */
const layouts = new Map();
function layoutFor(seg) {
  if (layouts.has(seg)) return layouts.get(seg);
  const side = seg + 1, gridN = side * side;
  const edge = [];   // スカート頂点ごとに対応する格子頂点(北→東→南→西の順に一周)
  for (let k = 0; k <= seg; k++) edge.push(k);
  for (let k = 0; k <= seg; k++) edge.push(k * side + seg);
  for (let k = 0; k <= seg; k++) edge.push(seg * side + (seg - k));
  for (let k = 0; k <= seg; k++) edge.push((seg - k) * side);
  const layout = { seg, side, gridN, vertN: gridN + SIDES * side, edge };
  layouts.set(seg, layout);
  return layout;
}

/**
 * タイルの分割数。データのあるズームは MESH.SEGMENTS、それより細かいズームは親の格子の細かさに合わせて減らす
 * (ズームが1つ細かくなるごとに半分。地形の情報は親と同じなので、見た目は変わらない)。
 */
export function segmentsFor(z) {
  const up = Math.max(0, z - DEM.MAX_ZOOM);
  return Math.max(MESH.SEGMENTS >> up, MESH.MIN_SEGMENTS);
}

export class TileGrid {
  constructor(gl, terrainProgram, seg) {
    this.gl = gl;
    this.program = terrainProgram;
    const { side, gridN, vertN, edge } = layoutFor(seg);
    const uv = new Float32Array(vertN * UV_SIZE);
    for (let j = 0; j <= seg; j++) for (let i = 0; i <= seg; i++) uv.set([i / seg, j / seg, 0], (j * side + i) * UV_SIZE);
    edge.forEach((g, n) => uv.set([uv[g * UV_SIZE], uv[g * UV_SIZE + 1], 1], (gridN + n) * UV_SIZE));
    this.uvBuffer = createBuffer(gl, gl.ARRAY_BUFFER, uv);

    const idx = [];
    for (let j = 0; j < seg; j++) for (let i = 0; i < seg; i++) {
      const a = j * side + i, b = a + 1, c = a + side, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    for (let s = 0; s < SIDES; s++) for (let k = 0; k < seg; k++) {
      const n = s * side + k, b0 = gridN + n;
      idx.push(edge[n], edge[n + 1], b0, b0, edge[n + 1], b0 + 1);
    }
    this.indexBuffer = createBuffer(gl, gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx));
    this.indexCount = idx.length;
  }

  /** タイルの頂点データから VAO を作る。count は描く番号の数 */
  createVao(vertexData) {
    const { gl, program } = this;
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    bindFloatAttributes(gl, program, this.uvBuffer, [{ name: 'aUV', size: 2 }, { name: 'aSkirt', size: 1 }]);
    const vbo = createBuffer(gl, gl.ARRAY_BUFFER, vertexData);
    bindFloatAttributes(gl, program, vbo, [{ name: 'aHG', size: HG_SIZE }]);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.indexBuffer);
    gl.bindVertexArray(null);
    return { vao, buffers: [vbo], count: this.indexCount };
  }
}

/**
 * 標高タイル(256x256 画素)から、格子の頂点データを作る。
 * @param seg 分割数(segmentsFor(z))
 * @returns {{ data: Float32Array, heights: Float32Array, minH: number, maxH: number }}
 */
export function buildTerrainVertices(pixelHeights, z, y, seg) {
  const { side, gridN, vertN, edge } = layoutFor(seg);
  const px = DEM.TILE_PX, step = px / seg, last = px - 1;
  const at = gridSampler(pixelHeights, px);
  const n = tileCount(z);
  const mpp = metersPerUnit((y + PIXEL_CENTER) / n) / (px * n);   // 1画素の長さ(m)
  const data = new Float32Array(vertN * HG_SIZE);
  const heights = new Float32Array(gridN);
  let minH = Infinity, maxH = -Infinity;
  for (let j = 0; j <= seg; j++) for (let i = 0; i <= seg; i++) {
    const fx = i * step - PIXEL_CENTER, fy = j * step - PIXEL_CENTER;
    const h = at(fx, fy);
    const gx = (at(fx + step, fy) - at(fx - step, fy)) / ((Math.min(fx + step, last) - Math.max(fx - step, 0)) * mpp);
    const gz = (at(fx, fy + step) - at(fx, fy - step)) / ((Math.min(fy + step, last) - Math.max(fy - step, 0)) * mpp);
    const g = j * side + i;
    data.set([h, gx, gz], g * HG_SIZE);
    heights[g] = h;
    minH = Math.min(minH, h); maxH = Math.max(maxH, h);
  }
  edge.forEach((g, k) => data.set(data.subarray(g * HG_SIZE, (g + 1) * HG_SIZE), (gridN + k) * HG_SIZE));
  return { data, heights, minH, maxH };
}

/**
 * 親のタイルの格子の標高から、子のタイル(親の4分の1。qx, qy は 0 か 1)の標高画像(256x256 画素)を作る。
 * データより細かいズームのタイルに使う(起伏の細かさは親と同じで、表面の地図だけを細かくする)。
 */
export function childPixelHeights(parentHeights, qx, qy) {
  const px = DEM.TILE_PX, at = heightSampler(parentHeights), out = new Float32Array(px * px);
  for (let j = 0; j < px; j++) for (let i = 0; i < px; i++) {
    out[j * px + i] = at((qx + (i + PIXEL_CENTER) / px) / 2, (qy + (j + PIXEL_CENTER) / px) / 2);
  }
  return out;
}

/** タイル内の位置(u, v は 0〜1)の標高を格子から引く関数。格子の大きさは標高の数から求める */
export function heightSampler(heights) {
  const side = Math.round(Math.sqrt(heights.length)), seg = side - 1;
  const at = gridSampler(heights, side);
  return (u, v) => at(u * seg, v * seg);
}
