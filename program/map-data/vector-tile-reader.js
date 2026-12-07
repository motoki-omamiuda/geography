// Mapbox Vector Tile(protobuf)の最小限の読み取り。必要なレイヤだけを読む。
// 仕様: https://github.com/mapbox/vector-tile-spec

const WIRE = { VARINT: 0, FIXED64: 1, BYTES: 2, FIXED32: 5 };
const TILE_LAYER = 3;
const LAYER = { NAME: 1, FEATURE: 2, KEY: 3, VALUE: 4, EXTENT: 5 };
const FEATURE = { ID: 1, TAGS: 2, TYPE: 3, GEOMETRY: 4 };
const VALUE = { STRING: 1, FLOAT: 2, DOUBLE: 3, INT: 4, UINT: 5, SINT: 6, BOOL: 7 };
const COMMAND = { MOVE_TO: 1, LINE_TO: 2, CLOSE_PATH: 7 };
export const GEOM_TYPE = { POINT: 1, LINE: 2, POLYGON: 3 };
const DEFAULT_EXTENT = 4096;
const VARINT_PAYLOAD = 0x7f, VARINT_MORE = 0x80, VARINT_BITS = 7;
const TAG_TYPE_BITS = 3, TAG_TYPE_MASK = 0x7;
const COMMAND_BITS = 3, COMMAND_MASK = 0x7;
const FIXED32_BYTES = 4, FIXED64_BYTES = 8;

const textDecoder = new TextDecoder();

class Reader {
  constructor(bytes) { this.b = bytes; this.pos = 0; this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength); }
  varint() {
    let r = 0, scale = 1, byte;
    do { byte = this.b[this.pos++]; r += (byte & VARINT_PAYLOAD) * scale; scale *= 2 ** VARINT_BITS; } while (byte & VARINT_MORE);
    return r;
  }
  zigzag() { const v = this.varint(); return v % 2 === 0 ? v / 2 : -(v + 1) / 2; }
  bytes() { const len = this.varint(), s = this.pos; this.pos += len; return this.b.subarray(s, this.pos); }
  skip(wire) {
    if (wire === WIRE.VARINT) this.varint();
    else if (wire === WIRE.FIXED64) this.pos += FIXED64_BYTES;
    else if (wire === WIRE.BYTES) this.pos += this.varint();
    else if (wire === WIRE.FIXED32) this.pos += FIXED32_BYTES;
    else throw new Error(`MVT: 未知の wire type ${wire}`);
  }
  /** メッセージ末尾までのフィールドを順に cb(番号, wire) へ渡す */
  fields(cb) {
    while (this.pos < this.b.length) {
      const tag = this.varint();
      cb(Math.floor(tag / 2 ** TAG_TYPE_BITS), tag & TAG_TYPE_MASK);
    }
  }
  packed() { const r = new Reader(this.bytes()), out = []; while (r.pos < r.b.length) out.push(r.varint()); return out; }
}

function readValue(bytes) {
  const r = new Reader(bytes);
  let v = null;
  r.fields((field, wire) => {
    if (field === VALUE.STRING) v = textDecoder.decode(r.bytes());
    else if (field === VALUE.FLOAT) { v = r.view.getFloat32(r.pos, true); r.pos += FIXED32_BYTES; }
    else if (field === VALUE.DOUBLE) { v = r.view.getFloat64(r.pos, true); r.pos += FIXED64_BYTES; }
    else if (field === VALUE.INT || field === VALUE.UINT) v = r.varint();
    else if (field === VALUE.SINT) v = r.zigzag();
    else if (field === VALUE.BOOL) v = r.varint() !== 0;
    else r.skip(wire);
  });
  return v;
}

/** 図形の命令列を、輪(線)の配列 [[x, y, x, y, ...], ...] にする */
function decodeGeometry(cmds) {
  const rings = [];
  let x = 0, y = 0, ring = null;
  for (let i = 0; i < cmds.length;) {
    const id = cmds[i] & COMMAND_MASK, count = Math.floor(cmds[i] / 2 ** COMMAND_BITS);
    i++;
    if (id === COMMAND.CLOSE_PATH) continue;
    for (let k = 0; k < count; k++) {
      x += zig(cmds[i++]); y += zig(cmds[i++]);
      if (id === COMMAND.MOVE_TO) { ring = []; rings.push(ring); }
      ring.push(x, y);
    }
  }
  return rings;
}
const zig = (v) => (v % 2 === 0 ? v / 2 : -(v + 1) / 2);

function readFeature(bytes, keys, values) {
  const r = new Reader(bytes);
  let tags = [], type = 0, geom = [];
  r.fields((field, wire) => {
    if (field === FEATURE.TAGS) tags = r.packed();
    else if (field === FEATURE.TYPE) type = r.varint();
    else if (field === FEATURE.GEOMETRY) geom = r.packed();
    else r.skip(wire);
  });
  const props = {};
  for (let i = 0; i + 1 < tags.length; i += 2) props[keys[tags[i]]] = values[tags[i + 1]];
  return { type, props, rings: decodeGeometry(geom) };
}

function readLayer(bytes) {
  const r = new Reader(bytes);
  const layer = { name: '', extent: DEFAULT_EXTENT, keys: [], values: [], raw: [] };
  r.fields((field, wire) => {
    if (field === LAYER.NAME) layer.name = textDecoder.decode(r.bytes());
    else if (field === LAYER.FEATURE) layer.raw.push(r.bytes());
    else if (field === LAYER.KEY) layer.keys.push(textDecoder.decode(r.bytes()));
    else if (field === LAYER.VALUE) layer.values.push(readValue(r.bytes()));
    else if (field === LAYER.EXTENT) layer.extent = r.varint();
    else r.skip(wire);
  });
  return layer;
}

/**
 * MVT を読み、指定したレイヤだけを返す。
 * @returns {Object<string, {extent:number, features:{type, props, rings}[]}>}
 */
export function decodeMvt(arrayBuffer, wantedLayers) {
  const r = new Reader(new Uint8Array(arrayBuffer));
  const wanted = new Set(wantedLayers);
  const out = {};
  r.fields((field, wire) => {
    if (field !== TILE_LAYER) { r.skip(wire); return; }
    const layer = readLayer(r.bytes());
    if (!wanted.has(layer.name)) return;
    out[layer.name] = {
      extent: layer.extent,
      features: layer.raw.map((b) => readFeature(b, layer.keys, layer.values)),
    };
  });
  return out;
}
