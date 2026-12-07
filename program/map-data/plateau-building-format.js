// PLATEAU の建物を地形3D用に変換したタイル(.bin)の形式。変換の道具とアプリ本体の両方で使う。
//
// 形式(リトルエンディアン):
//   Uint32  建物の数
//   建物ごとに:
//     Uint16  高さ(0.1m 単位。地面から屋根まで)
//     Uint8   輪の数
//     輪ごとに: Uint16 点の数、続いて Int16 の (x, y) を点の数だけ(タイル内の座標 0〜EXTENT。外側もはみ出して持てる)
// 外周の輪は面積が正(ベクトルタイルと同じ向き)、穴は負。
import { PLATEAU } from '../settings.js';

const DM_PER_M = 10;
const BYTES = { U8: 1, U16: 2, U32: 4, I16: 2 };
const LITTLE = true;
const MAX_U16 = 0xffff;

/** @param buildings [{ heightM, rings: [[x, y, x, y, ...], ...] }]  座標はタイル内(0〜EXTENT) */
export function encodeBuildings(buildings) {
  let size = BYTES.U32;
  for (const b of buildings) {
    size += BYTES.U16 + BYTES.U8;
    for (const r of b.rings) size += BYTES.U16 + r.length * BYTES.I16;
  }
  const buf = new ArrayBuffer(size), v = new DataView(buf);
  let o = 0;
  v.setUint32(o, buildings.length, LITTLE); o += BYTES.U32;
  for (const b of buildings) {
    v.setUint16(o, Math.min(Math.round(b.heightM * DM_PER_M), MAX_U16), LITTLE); o += BYTES.U16;
    v.setUint8(o, b.rings.length); o += BYTES.U8;
    for (const r of b.rings) {
      v.setUint16(o, r.length / 2, LITTLE); o += BYTES.U16;
      for (const c of r) { v.setInt16(o, Math.round(c), LITTLE); o += BYTES.I16; }
    }
  }
  return new Uint8Array(buf);
}

/**
 * ベクトルタイルの建物レイヤと同じ形({ extent, features })にして返す。
 * 建物の立体・影・形を描く処理を、OpenStreetMap と同じものでそのまま使えるようにするため。
 */
export function decodeBuildingsAsLayer(arrayBuffer, polygonType) {
  const v = new DataView(arrayBuffer);
  let o = 0;
  const count = v.getUint32(o, LITTLE); o += BYTES.U32;
  const features = [];
  for (let i = 0; i < count; i++) {
    const heightM = v.getUint16(o, LITTLE) / DM_PER_M; o += BYTES.U16;
    const ringCount = v.getUint8(o); o += BYTES.U8;
    const rings = [];
    for (let k = 0; k < ringCount; k++) {
      const n = v.getUint16(o, LITTLE); o += BYTES.U16;
      const r = new Array(n * 2);
      for (let j = 0; j < r.length; j++) { r[j] = v.getInt16(o, LITTLE); o += BYTES.I16; }
      rings.push(r);
    }
    features.push({ type: polygonType, props: { render_height: heightM, render_min_height: 0 }, rings });
  }
  return { extent: PLATEAU.EXTENT, features };
}

/** タイルのファイルの置き場所(DATA_DIR からの相対パス) */
export const buildingTilePath = (x, y) => `${PLATEAU.ZOOM}/${x}/${y}.bin`;
