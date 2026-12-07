// GLSL のソース。色や係数は settings.js から埋め込み、シェーダー内に数値を直接書かない。
import { STYLE, FOG, DEM } from '../settings.js';

const GLSL_DIGITS = 6;
const f = (n) => Number(n).toFixed(GLSL_DIGITS);
const vec3 = (c) => `vec3(${c.map(f).join(', ')})`;

const HEADER_HIGH = '#version 300 es\nprecision highp float;\n';

/** 霧と水の色(地形・海・建物で共通) */
const COMMON = `
const vec3 WATER = ${vec3(STYLE.WATER)};
uniform vec3 uEye;
uniform vec2 uFogRange;
const vec3 FOG_COLOR = ${vec3(FOG.COLOR)};
vec3 applyFog(vec3 c, vec3 p) { return mix(c, FOG_COLOR, smoothstep(uFogRange.x, uFogRange.y, distance(p, uEye))); }
`;

/**
 * タイル上の点を描画座標に置く(地形と建物で共通)。
 * 描画座標は「注視点を原点、注視点までの距離を 1」とした相対座標で、精度を保つ。
 */
const PLACE = `
uniform mat4 uMVP;
uniform vec2 uOrigin;   // タイルの左上(描画座標)
uniform float uSize;    // タイルの大きさ(描画座標)
uniform float uY0;      // タイルの上端(メルカトル 0-1)
uniform float uSizeAbs; // タイルの大きさ(メルカトル 0-1)
uniform float uHK;      // 標高(m) → 描画座標(強調込み、メルカトル拡大率は別)
uniform float uHOff;    // 注視点の高さ(描画座標)
const float PI = ${f(Math.PI)};
vec3 placeOnTile(vec2 uv, float heightM, float drop) {
  float sec = cosh(PI * (1.0 - 2.0 * (uY0 + uv.y * uSizeAbs)));
  return vec3(uOrigin.x + uv.x * uSize, heightM * uHK * sec - uHOff - drop, uOrigin.y + uv.y * uSize);
}
`;

export const TERRAIN_VS = `${HEADER_HIGH}
in vec2 aUV; in float aSkirt; in vec3 aHG;
uniform float uSkirt;
out float vH; out vec2 vG; out vec3 vP; out vec2 vUV;
${PLACE}
void main() {
  vec3 p = placeOnTile(aUV, aHG.x, aSkirt * uSkirt);
  vH = aHG.x; vG = aHG.yz; vP = p; vUV = aUV;
  gl_Position = uMVP * vec4(p, 1.0);
}`;

export const TERRAIN_FS = `${HEADER_HIGH}
in float vH; in vec2 vG; in vec3 vP; in vec2 vUV;
uniform sampler2D uRamp;
uniform sampler2D uSurface;   // 表面の地図(緑・道路・線路・水など)。透明な所は段彩が見える
uniform float uSurfaceOn, uExag, uShade, uInterval, uRampMax;
uniform vec3 uLight;
out vec4 outColor;
${COMMON}
const float SEA_LEVEL = ${f(DEM.SEA_LEVEL_M)};
const vec3 CONTOUR_INK = ${vec3(STYLE.CONTOUR_INK)};
const float MIN_DERIVATIVE = ${f(1e-5)};   // 0 で割らないための下限
const float FADE_START = ${f(STYLE.CONTOUR_FADE.START)}, FADE_LEN = ${f(STYLE.CONTOUR_FADE.LENGTH)};
const float HS_GAIN = ${f(STYLE.HILLSHADE.GAIN)}, HS_MIN = ${f(STYLE.HILLSHADE.MIN)}, HS_MAX = ${f(STYLE.HILLSHADE.MAX)};

float contourLine(float v, float widthPx) {
  float fw = max(fwidth(v), MIN_DERIVATIVE);
  float d = abs(fract(v + 0.5) - 0.5) / fw;
  float fade = clamp(1.0 - (fw - FADE_START) / FADE_LEN, 0.0, 1.0);
  return (1.0 - smoothstep(widthPx * 0.5, widthPx * 0.5 + 1.0, d)) * fade;
}

void main() {
  vec3 c;
  if (vH <= SEA_LEVEL) {
    c = WATER;
  } else {
    vec3 n = normalize(vec3(-vG.x * uExag, 1.0, -vG.y * uExag));
    float lam = max(dot(n, uLight), 0.0);
    float hs = clamp(1.0 + HS_GAIN * (lam - uLight.y), HS_MIN, HS_MAX);   // 平らな所が 1.0
    c = texture(uRamp, vec2(clamp(vH / uRampMax, 0.0, 1.0), 0.5)).rgb;
    vec4 surface = texture(uSurface, vUV);
    c = mix(c, surface.rgb, surface.a * uSurfaceOn) * mix(1.0, hs, uShade);   // 地図を重ねてから陰影を付ける
    if (uInterval > 0.0) {
      float minor = contourLine(vH / uInterval, ${f(STYLE.CONTOUR_MINOR.WIDTH_PX)});
      float major = contourLine(vH / (uInterval * ${f(STYLE.CONTOUR_MAJOR.EVERY)}), ${f(STYLE.CONTOUR_MAJOR.WIDTH_PX)});
      c = mix(c, CONTOUR_INK, max(minor * ${f(STYLE.CONTOUR_MINOR.ALPHA)}, major * ${f(STYLE.CONTOUR_MAJOR.ALPHA)}));
    }
  }
  outColor = vec4(applyFog(c, vP), 1.0);
}`;

export const BUILDING_VS = `${HEADER_HIGH}
in vec2 aUV; in float aGround; in float aHeight; in vec3 aN;
uniform float uHeightScale;   // 建物の高さに掛ける倍率(強調を打ち消すときは 1/強調)
out vec3 vP; out vec3 vN; out float vHeight;
${PLACE}
void main() {
  vec3 p = placeOnTile(aUV, aGround + aHeight * uHeightScale, 0.0);
  vP = p; vN = aN; vHeight = aHeight;
  gl_Position = uMVP * vec4(p, 1.0);
}`;

export const BUILDING_FS = `${HEADER_HIGH}
in vec3 vP; in vec3 vN; in float vHeight;
uniform vec3 uLight;
out vec4 outColor;
${COMMON}
const vec3 WALL = ${vec3(STYLE.BUILDING)};
const vec3 ROOF = ${vec3(STYLE.BUILDING_ROOF)};
const float AMBIENT = ${f(STYLE.BUILDING_AMBIENT)};
const float BASE_SHADE = ${f(STYLE.BUILDING_BASE_SHADE)};
const float BASE_SHADE_HEIGHT = ${f(STYLE.BUILDING_BASE_SHADE_HEIGHT_M)};
const float ROOF_NORMAL_Y = 0.5;   // 法線がこれより上向きなら屋根
void main() {
  vec3 n = normalize(vN);
  float lam = max(dot(n, uLight), 0.0);
  vec3 base = n.y > ROOF_NORMAL_Y ? ROOF : WALL;
  // 根元ほど暗くして、地面に接している感じを出す(屋根には効かせない)
  float contact = n.y > ROOF_NORMAL_Y ? 1.0 : mix(BASE_SHADE, 1.0, smoothstep(0.0, BASE_SHADE_HEIGHT, vHeight));
  outColor = vec4(applyFog(base * (AMBIENT + (1.0 - AMBIENT) * lam) * contact, vP), 1.0);
}`;

export const SEA_VS = `${HEADER_HIGH}
in vec2 aP;
uniform mat4 uMVP; uniform float uY;
out vec3 vP;
void main() { vec3 p = vec3(aP.x, uY, aP.y); vP = p; gl_Position = uMVP * vec4(p, 1.0); }`;

export const SEA_FS = `${HEADER_HIGH}
in vec3 vP; out vec4 outColor;
${COMMON}
void main() { outColor = vec4(applyFog(WATER, vP), 1.0); }`;

/** 画面全体を覆う三角形(頂点データ不要) */
export const FULLSCREEN_VS = `${HEADER_HIGH}
out vec2 vUV;
void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); vUV = p; gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;

/** 空: 地平線の近くは霧と同じ色、上へ行くほど青く */
export const SKY_FS = `${HEADER_HIGH}
in vec2 vUV; out vec4 outColor;
void main() { outColor = vec4(mix(${vec3(STYLE.SKY_HORIZON)}, ${vec3(STYLE.SKY_TOP)}, vUV.y), 1.0); }`;
