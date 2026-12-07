// 1フレームの描画: 空 → 海 → 地形(表面の地図を重ねる) → 建物。
import { STYLE, FOG, MESH, BUILDINGS } from '../settings.js';
import { createProgram, createTexture, createBuffer, bindFloatAttributes, setUniforms, bindTexture } from '../graphics/webgl-helpers.js';
import * as SRC from '../graphics/shader-programs.js';
import { TileGrid } from '../terrain/terrain-mesh.js';
import { clamp } from '../calculation/number-helpers.js';
import { directionFromAzEl, secAt, tileCount, toRadians } from '../map-coordinates.js';

const TILE_CENTER = 0.5;
const FULLSCREEN_TRIANGLE_VERTS = 3;
const SEA_VERTS = 4;          // 海の平面(四角形を三角形の帯で)
const SEA_HALF_SIZE = 60;      // 海の平面の半分の大きさ(描画座標。遠い面より十分大きく)
const SEA_POLYGON_OFFSET = 2;  // 海を地形の水面より奥に置き、ちらつきを防ぐ
const TEXTURE_UNIT = { RAMP: 0, SURFACE: 1 };
const HEX_CHANNELS = [1, 3, 5], HEX_LEN = 2, HEX_BASE = 16, RGBA = 4, OPAQUE = 255;

export class Renderer {
  constructor(gl) {
    this.gl = gl;
    this.terrain = createProgram(gl, SRC.TERRAIN_VS, SRC.TERRAIN_FS);
    this.building = createProgram(gl, SRC.BUILDING_VS, SRC.BUILDING_FS);
    this.sea = createProgram(gl, SRC.SEA_VS, SRC.SEA_FS);
    this.sky = createProgram(gl, SRC.FULLSCREEN_VS, SRC.SKY_FS);
    this.emptyVao = gl.createVertexArray();
    this.rampTex = createTexture(gl, rampImage());
    /** 表面の地図がまだ無いタイル用の透明な画像 */
    this.emptySurfaceTex = createTexture(gl, { width: 1, height: 1, data: new Uint8Array(RGBA) });
    this.seaVao = this.#createSeaVao();
    /** 分割数ごとに全タイルで共有する格子メッシュ */
    this.grids = new Map();
  }

  /** 分割数 seg の共有の格子メッシュ(初めて使うときに作る) */
  gridFor(seg) {
    if (!this.grids.has(seg)) this.grids.set(seg, new TileGrid(this.gl, this.terrain, seg));
    return this.grids.get(seg);
  }

  #createSeaVao() {
    const gl = this.gl, s = SEA_HALF_SIZE;
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    bindFloatAttributes(gl, this.sea, createBuffer(gl, gl.ARRAY_BUFFER, new Float32Array([-s, -s, s, -s, -s, s, s, s])),
      [{ name: 'aP', size: 2 }]);
    gl.bindVertexArray(null);
    return vao;
  }

  /**
   * @param view Camera.frameView()
   * @param draw selectTiles() の draw
   * @param look 見た目の設定(map-look.js の mapLook())
   * @param buildings 建物を描くタイル(selectTiles() の buildings)
   */
  render(view, draw, look, buildings) {
    const gl = this.gl;
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
    this.#fullscreen(this.sky);

    const common = {
      uMVP: view.mvp, uEye: view.eye,
      uFogRange: [FOG.START_BASE + FOG.START_PER_INV_SIN_EL / Math.sin(toRadians(view.el)), FOG.END],
    };
    gl.enable(gl.DEPTH_TEST);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    this.#drawSea(view, common);
    const light = directionFromAzEl(look.lightAz, look.lightEl);
    this.#drawTerrain(view, draw, look, { ...common, uLight: light });
    if (look.buildings) this.#drawBuildings(view, buildings, { ...common, uLight: light });
    gl.disable(gl.DEPTH_TEST);
  }

  #fullscreen(prog) {
    const gl = this.gl;
    gl.useProgram(prog.program);
    gl.bindVertexArray(this.emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, FULLSCREEN_TRIANGLE_VERTS);
  }

  #drawSea(view, common) {
    const gl = this.gl;
    gl.useProgram(this.sea.program);
    setUniforms(gl, this.sea, { ...common, uY: -view.targetY });
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(SEA_POLYGON_OFFSET, SEA_POLYGON_OFFSET);
    gl.bindVertexArray(this.seaVao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, SEA_VERTS);
    gl.disable(gl.POLYGON_OFFSET_FILL);
  }

  /** タイルを描画座標に置くための uniform(地形と建物で共通) */
  #tileUniforms(view, { t, x0, z0, size }) {
    const n = tileCount(t.z);
    return { uOrigin: [x0, z0], uSize: size, uY0: t.y / n, uSizeAbs: 1 / n, uHK: view.hk, uHOff: view.targetY };
  }

  #drawTerrain(view, draw, look, common) {
    const gl = this.gl, prog = this.terrain;
    gl.useProgram(prog.program);
    setUniforms(gl, prog, {
      ...common, uExag: view.exag, uShade: look.shade, uInterval: look.contourInterval,
      uRampMax: STYLE.RAMP_MAX_M, uSurfaceOn: look.surface ? 1 : 0,
    });
    bindTexture(gl, prog, 'uRamp', this.rampTex, TEXTURE_UNIT.RAMP);
    for (const item of draw) {
      const { t } = item;
      const skirt = item.size * MESH.SKIRT_TILE_RATIO
        + (t.maxH - t.minH) * view.hk * secAt((t.y + TILE_CENTER) / tileCount(t.z)) * MESH.SKIRT_RELIEF_RATIO;
      setUniforms(gl, prog, { ...this.#tileUniforms(view, item), uSkirt: skirt });
      bindTexture(gl, prog, 'uSurface', (look.surface && t.surfaceTex) || this.emptySurfaceTex, TEXTURE_UNIT.SURFACE);
      gl.bindVertexArray(t.terrain.vao);
      gl.drawElements(gl.TRIANGLES, t.terrain.count, gl.UNSIGNED_SHORT, 0);
    }
  }

  #drawBuildings(view, draw, common) {
    const gl = this.gl, prog = this.building;
    gl.useProgram(prog.program);
    setUniforms(gl, prog, { ...common, uHeightScale: BUILDINGS.TRUE_HEIGHT ? 1 / view.exag : 1 });
    for (const item of draw) {
      const b = item.t.buildings;
      if (!b) continue;
      setUniforms(gl, prog, this.#tileUniforms(view, item));
      gl.bindVertexArray(b.vao);
      gl.drawElements(gl.TRIANGLES, b.count, b.type, 0);
    }
  }
}

/** 段彩の1次元画像(標高 0〜RAMP_MAX_M を等間隔に) */
function rampImage() {
  const n = STYLE.RAMP_TEXELS, data = new Uint8Array(n * RGBA);
  const rgb = (hex) => HEX_CHANNELS.map((i) => parseInt(hex.substr(i, HEX_LEN), HEX_BASE));
  const stops = STYLE.RAMP;
  for (let i = 0; i < n; i++) {
    const h = i / (n - 1) * STYLE.RAMP_MAX_M;
    let k = 0;
    while (k < stops.length - 2 && h > stops[k + 1][0]) k++;
    const [h0, c0] = stops[k], [h1, c1] = stops[k + 1];
    const f = clamp((h - h0) / (h1 - h0), 0, 1);
    const a = rgb(c0), b = rgb(c1);
    for (let j = 0; j < a.length; j++) data[i * RGBA + j] = Math.round(a[j] + (b[j] - a[j]) * f);
    data[i * RGBA + a.length] = OPAQUE;
  }
  return { width: n, height: 1, data };
}
