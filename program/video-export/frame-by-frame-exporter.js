// 1コマずつ描いて動画にする。各コマは地図の読み込みが終わるのを待ってから描くので、
// GPU が無く描画が遅いパソコンでも、なめらかで欠けのない動画になる(そのぶん時間はかかる)。
// 圧縮したコマは一定の間隔で書き出し先(sink)に渡して進み具合を記録するので、
// 長い動画でもメモリが増え続けず、止まっても記録した所から再開できる。
import { EXPORT } from '../settings.js';
import { rgbaToI420, i420Size, I420_COLOR_SPACE } from './rgba-to-i420.js';

const US_PER_S = 1e6;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * @param width, height 動画の大きさ(描画の大きさと同じ)
 * @param frames 1コマごとのカメラの状態(全部。sink.startIndex のコマから描く)
 * @param fps フレームレート
 * @param sink 書き出し先(video-sinks.js)
 * @param drawFrame (state) => boolean  そのコマを描き、まだ読み込み中なら true を返す
 * @param requestFrame (state) => boolean  そのコマで要るタイルの読み込みを頼むだけ(描かない)。読み込み中なら true
 * @param readRgba () => Uint8Array  描いた画面の画素(WebGL の readPixels の結果)
 * @param onProgress (done, total) => void
 * @param isCancelled () => boolean
 * @returns {Promise<string|null>} 保存した場所の説明。中止したら null
 */
export async function exportFrames({ width, height, frames, fps, sink, drawFrame, requestFrame, readRgba, onProgress, isCancelled }) {
  let pending = [], avcConfig = null, failure = null;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => {
      if (meta?.decoderConfig?.description) avcConfig = meta.decoderConfig.description;
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      pending.push({ data, key: chunk.type === 'key' });
    },
    error: (e) => { failure = e; },
  });
  const config = await chooseConfig(width, height, fps, sink.hardwareAcceleration);
  sink.hardwareAcceleration = config.hardwareAcceleration;   // 再開のときも同じ仕組みで圧縮する
  encoder.configure(config);

  const keyEvery = Math.max(1, Math.round(fps * EXPORT.KEYFRAME_INTERVAL_SEC));
  // 記録する間隔はキーフレームの間隔の倍数にする(再開したコマがキーフレームになるように)
  const checkpointEvery = keyEvery * Math.max(1, Math.round(EXPORT.CHECKPOINT_SEC / EXPORT.KEYFRAME_INTERVAL_SEC));
  const i420 = new Uint8ClampedArray(i420Size(width, height));   // 0〜255 に丸めて収める
  const frameDuration = Math.round(US_PER_S / fps);
  const start = sink.startIndex;

  /** ここまでの圧縮を終わらせて書き出し先に渡し、進み具合を記録する */
  const checkpoint = async (done) => {
    await encoder.flush();
    if (failure) throw failure;
    const batch = pending; pending = [];
    await sink.append(batch);
    await sink.checkpoint(done, avcConfig);
  };

  // 先読みするコマ: i の少し先から LOOKAHEAD_SEC 先まで、LOOKAHEAD_STEP_SEC おき(遠い方から頼み、近い方を優先させる)
  const step = Math.max(1, Math.round(fps * EXPORT.LOOKAHEAD_STEP_SEC));
  const ahead = Math.round(fps * EXPORT.LOOKAHEAD_SEC);
  const lookahead = (i) => {
    let loading = false;
    for (let k = Math.min(i + ahead, frames.length - 1); k > i; k -= step) loading = requestFrame(frames[k]) || loading;
    return loading;
  };

  try {
    // 書き出しの前に、最初の数秒分を読み込んでおく
    const warmUntil = performance.now() + EXPORT.MAX_WAIT_PER_FRAME_MS;
    while ((lookahead(start) || requestFrame(frames[start])) && performance.now() < warmUntil) {
      if (isCancelled()) return null;
      await sleep(EXPORT.POLL_MS);
    }
    for (let i = start; i < frames.length; i++) {
      if (isCancelled()) return null;
      if (failure) throw failure;
      if (i % step === 0) lookahead(i);   // 描いている間に、先のコマのタイルを読み込ませておく
      await drawUntilLoaded(drawFrame, frames[i]);
      // 画面のコマをそのまま渡すと環境によって形式の違いで失敗するので、I420 に変換してから渡す
      rgbaToI420(readRgba(), width, height, i420);
      const frame = new VideoFrame(i420, {
        format: 'I420', codedWidth: width, codedHeight: height, colorSpace: I420_COLOR_SPACE,
        timestamp: Math.round((i * US_PER_S) / fps), duration: frameDuration,
      });
      encoder.encode(frame, { keyFrame: i === start || i % keyEvery === 0 });
      frame.close();
      while (encoder.encodeQueueSize > EXPORT.MAX_ENCODE_QUEUE) await sleep(EXPORT.POLL_MS);
      if ((i + 1) % checkpointEvery === 0) await checkpoint(i + 1);
      onProgress(i + 1, frames.length);
    }
    await checkpoint(frames.length);
  } finally {
    if (encoder.state !== 'closed') encoder.close();
  }
  return sink.finish();
}

/** 圧縮の設定。前回と同じ仕組みがあればそれを、無ければソフトウェア圧縮を優先して選ぶ */
async function chooseConfig(width, height, fps, previous) {
  const base = { codec: EXPORT.CODEC, width, height, bitrate: EXPORT.BITS_PER_SECOND, framerate: fps, avc: { format: 'avc' } };
  const order = previous ? [previous] : EXPORT.HARDWARE_ACCELERATION_ORDER;
  for (const hardwareAcceleration of order) {
    const config = { ...base, hardwareAcceleration };
    if ((await VideoEncoder.isConfigSupported(config)).supported) return config;
  }
  throw new Error(`このブラウザは ${EXPORT.CODEC} の書き出しに対応していません`);
}

/** 地図が読み込み終わるまで描き直す。待ちすぎたら、そのまま進める */
async function drawUntilLoaded(drawFrame, state) {
  const deadline = performance.now() + EXPORT.MAX_WAIT_PER_FRAME_MS;
  while (drawFrame(state) && performance.now() < deadline) await sleep(EXPORT.POLL_MS);
}
