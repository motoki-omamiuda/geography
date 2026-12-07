// 描いた画面の画素(RGBA)を、H.264 の圧縮が必ず受け付ける I420(明るさ+4分の1の大きさの色差2枚)にする。
// 画面のコマをそのまま渡すと、環境によっては「Unexpected frame format」で失敗するため、自分で変換して渡す。
// 変換式: HD 映像の標準 BT.709(リミテッドレンジ: 明るさ 16〜235、色差 16〜240)

/** BT.709 リミテッドレンジの係数(標準の値) */
const BT709 = {
  Y: [0.1826, 0.6142, 0.0620], Y_OFFSET: 16,
  U: [-0.1006, -0.3386, 0.4392], V: [0.4392, -0.3989, -0.0403], UV_OFFSET: 128,
};
/** VideoFrame に伝える色の決まり(上の変換式と合わせる) */
export const I420_COLOR_SPACE = { primaries: 'bt709', transfer: 'bt709', matrix: 'bt709', fullRange: false };

const RGBA = 4;
const SUBSAMPLE = 2;   // 色差は縦横とも2画素ごと
const BLOCK = SUBSAMPLE * SUBSAMPLE;

/**
 * @param rgba WebGL の readPixels の結果(下の行から順に並ぶ)
 * @param out 書き込み先(width*height*1.5 バイト)。毎コマ作り直さないよう使い回す
 * @returns out
 */
export function rgbaToI420(rgba, width, height, out) {
  const ySize = width * height, cw = width / SUBSAMPLE, ch = height / SUBSAMPLE;
  const Y = out.subarray(0, ySize), U = out.subarray(ySize, ySize + cw * ch), V = out.subarray(ySize + cw * ch);
  const [yr, yg, yb] = BT709.Y, [ur, ug, ub] = BT709.U, [vr, vg, vb] = BT709.V;
  for (let row = 0; row < height; row++) {
    const src = (height - 1 - row) * width * RGBA;   // 上下を反転(readPixels は下の行から)
    const dst = row * width;
    for (let x = 0; x < width; x++) {
      const p = src + x * RGBA;
      Y[dst + x] = BT709.Y_OFFSET + yr * rgba[p] + yg * rgba[p + 1] + yb * rgba[p + 2];
    }
  }
  for (let cy = 0; cy < ch; cy++) {
    for (let cx = 0; cx < cw; cx++) {
      let r = 0, g = 0, b = 0;
      for (let dy = 0; dy < SUBSAMPLE; dy++) {
        const src = (height - 1 - (cy * SUBSAMPLE + dy)) * width * RGBA;
        for (let dx = 0; dx < SUBSAMPLE; dx++) {
          const p = src + (cx * SUBSAMPLE + dx) * RGBA;
          r += rgba[p]; g += rgba[p + 1]; b += rgba[p + 2];
        }
      }
      r /= BLOCK; g /= BLOCK; b /= BLOCK;
      U[cy * cw + cx] = BT709.UV_OFFSET + ur * r + ug * g + ub * b;
      V[cy * cw + cx] = BT709.UV_OFFSET + vr * r + vg * g + vb * b;
    }
  }
  return out;
}

/** I420 のバイト数 */
export const i420Size = (width, height) => width * height + 2 * (width / SUBSAMPLE) * (height / SUBSAMPLE);
