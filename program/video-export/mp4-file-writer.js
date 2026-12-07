// H.264 の映像を MP4 ファイルにまとめる(音声なし・一定のフレームレート・B フレームなし)。
// 仕様: ISO/IEC 14496-12(ISO Base Media File Format)、14496-15(AVC の格納)

const BOX_HEADER_BYTES = 8;
const U32_BYTES = 4;
const MDAT_HEADER_BYTES = 16;       // 大きさ 4 + 種類 4 + 8バイトの大きさ 8
const LARGESIZE_MARKER = 1;         // 大きさの欄が 1 なら、8バイトの大きさが続く
const TWO_POW_32 = 2 ** 32;
const FIXED_1_0 = 0x00010000;        // 16.16 固定小数の 1.0
const FIXED_2_30_1_0 = 0x40000000;   // 2.30 固定小数の 1.0(行列の右下)
const VOLUME_1_0 = 0x0100;           // 8.8 固定小数の 1.0
const DPI_72 = 0x00480000;           // 72 dpi(16.16)
const LANGUAGE_UND = 0x55c4;         // 「未定義(und)」を 5bit×3 で詰めた値
const DEPTH_24BIT = 0x0018;
const PRE_DEFINED_MINUS_1 = 0xffff;
const TRACK_ENABLED_IN_MOVIE = 0x3;  // tkhd の flags
const VMHD_FLAGS = 0x1;
const URL_SELF_CONTAINED = 0x1;
const COMPRESSOR_NAME_BYTES = 32;
const TRACK_ID = 1;
/** 仕様で 0 埋めと決まっている領域のバイト数 */
const RESERVED = {
  SAMPLE_ENTRY: 6, VISUAL_ENTRY: 12, VMHD_OPCOLOR: 6, HDLR: 12, TKHD: 8, MVHD: 10, MVHD_PRE_DEFINED: 24,
};
const IDENTITY_MATRIX = [FIXED_1_0, 0, 0, 0, FIXED_1_0, 0, 0, 0, FIXED_2_30_1_0];

const ascii = (s) => [...s].map((c) => c.charCodeAt(0));

/** 数値をビッグエンディアンのバイト列にする */
const u8 = (v) => [v & 0xff];                                                    // magic-ok: 1バイトのマスク
const u16 = (v) => [(v >>> 8) & 0xff, v & 0xff];                                 // magic-ok: バイトの切り出し
const u32 = (v) => [(v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff];   // magic-ok: バイトの切り出し
const zeros = (n) => new Array(n).fill(0);

function concat(parts) {
  const arrays = parts.map((p) => (p instanceof Uint8Array ? p : Uint8Array.from(p)));
  const out = new Uint8Array(arrays.reduce((s, a) => s + a.length, 0));
  let o = 0;
  for (const a of arrays) { out.set(a, o); o += a.length; }
  return out;
}

/** 箱(box): [大きさ 4バイト][種類 4文字][中身] */
function box(type, ...payload) {
  const body = concat(payload);
  return concat([u32(body.length + BOX_HEADER_BYTES), ascii(type), body]);
}
/** 版と flags を持つ箱 */
const fullBox = (type, version, flags, ...payload) => box(type, u8(version), u32(flags).slice(1), ...payload);

/** 数値の配列を、4バイトずつのビッグエンディアンで並べる(何万コマでも引数の数の上限に当たらないように) */
function u32Array(values) {
  const out = new Uint8Array(values.length * U32_BYTES), v = new DataView(out.buffer);
  values.forEach((x, i) => v.setUint32(i * U32_BYTES, x));
  return out;
}

const FTYP = box('ftyp', ascii('isom'), u32(0), ascii('isom'), ascii('iso2'), ascii('avc1'), ascii('mp41'));

/** 中身(mdat)の頭: 大きさを 8 バイトで持つ形(4GB を超えても扱える) */
function mdatHeader(payloadBytes) {
  const total = payloadBytes + MDAT_HEADER_BYTES;
  return concat([u32(LARGESIZE_MARKER), ascii('mdat'), u32(Math.floor(total / TWO_POW_32)), u32(total % TWO_POW_32)]);
}

/** ファイルの先頭(ftyp と、大きさが未定の mdat の頭)。少しずつ書くときは最初にこれを書く */
export const mp4Head = () => concat([FTYP, mdatHeader(0)]);
/** mdat の頭がファイルのどこにあるか(書き終えたら大きさを書き直すため) */
export const MDAT_HEADER_OFFSET = FTYP.length;
/** 書き終えたあとで、MDAT_HEADER_OFFSET の位置に書き直す mdat の頭 */
export const mp4MdatHeader = (payloadBytes) => mdatHeader(payloadBytes);

/**
 * ファイルの最後に付ける目次(moov)。
 * @param sampleSizes 1コマごとのバイト数
 * @param keyFrames キーフレームのコマ番号(0 から)
 * @param avcConfig VideoEncoder が返す decoderConfig.description(avcC の中身)
 * @param firstSampleOffset 1コマ目がファイルの先頭から何バイト目にあるか
 */
export function mp4Moov({ width, height, fps, sampleSizes, keyFrames, avcConfig, firstSampleOffset }) {
  const timescale = fps;               // 1コマ = 1 単位
  const count = sampleSizes.length, duration = count;

  const avc1 = box('avc1',
    zeros(RESERVED.SAMPLE_ENTRY), u16(1),            // 予約・データ参照の番号
    u16(0), u16(0), zeros(RESERVED.VISUAL_ENTRY),    // 予約
    u16(width), u16(height), u32(DPI_72), u32(DPI_72), u32(0), u16(1),
    zeros(COMPRESSOR_NAME_BYTES), u16(DEPTH_24BIT), u16(PRE_DEFINED_MINUS_1),
    box('avcC', new Uint8Array(avcConfig)));

  const stbl = box('stbl',
    fullBox('stsd', 0, 0, u32(1), avc1),
    fullBox('stts', 0, 0, u32(1), u32(count), u32(1)),
    fullBox('stss', 0, 0, u32(keyFrames.length), u32Array(keyFrames.map((i) => i + 1))),
    fullBox('stsz', 0, 0, u32(0), u32(count), u32Array(sampleSizes)),
    fullBox('stsc', 0, 0, u32(1), u32(1), u32(count), u32(1)),   // 全コマを1つのまとまりに
    fullBox('stco', 0, 0, u32(1), u32(firstSampleOffset)));

  const minf = box('minf',
    fullBox('vmhd', 0, VMHD_FLAGS, u16(0), zeros(RESERVED.VMHD_OPCOLOR)),
    box('dinf', fullBox('dref', 0, 0, u32(1), fullBox('url ', 0, URL_SELF_CONTAINED))),
    stbl);
  const mdia = box('mdia',
    fullBox('mdhd', 0, 0, u32(0), u32(0), u32(timescale), u32(duration), u16(LANGUAGE_UND), u16(0)),
    fullBox('hdlr', 0, 0, u32(0), ascii('vide'), zeros(RESERVED.HDLR), ascii('VideoHandler'), [0]),
    minf);
  const tkhd = fullBox('tkhd', 0, TRACK_ENABLED_IN_MOVIE,
    u32(0), u32(0), u32(TRACK_ID), u32(0), u32(duration), zeros(RESERVED.TKHD),
    u16(0), u16(0), u16(0), u16(0), ...IDENTITY_MATRIX.map(u32), u32(width * FIXED_1_0), u32(height * FIXED_1_0));
  const mvhd = fullBox('mvhd', 0, 0,
    u32(0), u32(0), u32(timescale), u32(duration), u32(FIXED_1_0), u16(VOLUME_1_0), zeros(RESERVED.MVHD),
    ...IDENTITY_MATRIX.map(u32), zeros(RESERVED.MVHD_PRE_DEFINED), u32(TRACK_ID + 1));
  return box('moov', mvhd, box('trak', tkhd, mdia));
}

/**
 * 全部のコマがメモリにあるときに、1つの MP4 にまとめる(サーバーに少しずつ書けないときの代わり)。
 * @param samples [{ data: Uint8Array, key: boolean }]
 * @returns {Blob}
 */
export function writeMp4({ width, height, fps, samples, avcConfig }) {
  const head = mp4Head();
  const sampleSizes = samples.map((s) => s.data.length);
  const payload = sampleSizes.reduce((a, b) => a + b, 0);
  const keyFrames = samples.flatMap((s, i) => (s.key ? [i] : []));
  head.set(mp4MdatHeader(payload), MDAT_HEADER_OFFSET);
  const moov = mp4Moov({ width, height, fps, sampleSizes, keyFrames, avcConfig, firstSampleOffset: head.length });
  return new Blob([head, ...samples.map((s) => s.data), moov], { type: 'video/mp4' });
}
