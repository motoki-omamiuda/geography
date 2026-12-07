// 圧縮したコマの書き出し先。
// - ServerVideoSink: serve.py に少しずつ書き込み、進み具合を記録する(長い動画・途中からの再開に対応)
// - MemoryVideoSink: 全部メモリにためて最後にダウンロードする(serve.py で開いていないときの代わり)
import { mp4Head, mp4MdatHeader, mp4Moov, writeMp4, MDAT_HEADER_OFFSET } from './mp4-file-writer.js';
import { writeAt, saveJob, finishVideo } from './video-file-server.js';
import { downloadBlob } from './save-file.js';

const JOB_VERSION = 1;

const toBase64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const fromBase64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)).buffer;

/** コマの列を1つのバイト列にまとめる */
function joinSamples(samples) {
  const out = new Uint8Array(samples.reduce((n, s) => n + s.data.length, 0));
  let o = 0;
  for (const s of samples) { out.set(s.data, o); o += s.data.length; }
  return out;
}

export class ServerVideoSink {
  /** @param job 書き出しの記録(serve.py の video/名前.mp4.job.json と同じ中身) */
  constructor(job) {
    this.job = job;
    this.truncateOnNextWrite = true;   // 再開のときは、記録より後ろの書きかけを捨ててから書く
  }

  /** 新しく書き出しを始める */
  static async create({ name, width, height, fps, frames }) {
    const head = mp4Head();
    await writeAt(name, 0, head, true);
    const job = {
      version: JOB_VERSION, name, width, height, fps, frames,
      done: 0, headBytes: head.length, bytesWritten: head.length,
      sampleSizes: [], keyFrames: [], avcConfig: null, hardwareAcceleration: null,
    };
    await saveJob(name, job);
    return new ServerVideoSink(job);
  }

  /** 途中で止まった書き出しを続きから始める */
  static resume(job) { return new ServerVideoSink(job); }

  get startIndex() { return this.job.done; }
  get hardwareAcceleration() { return this.job.hardwareAcceleration; }
  set hardwareAcceleration(v) { this.job.hardwareAcceleration = v; }
  get resumable() { return true; }

  async append(samples) {
    if (!samples.length) return;
    const j = this.job;
    await writeAt(j.name, j.bytesWritten, joinSamples(samples), this.truncateOnNextWrite);
    this.truncateOnNextWrite = false;
    for (const s of samples) {
      if (s.key) j.keyFrames.push(j.sampleSizes.length);
      j.sampleSizes.push(s.data.length);
      j.bytesWritten += s.data.length;
    }
  }

  /** ここまで書いたことを記録する(止まっても、ここから再開できる) */
  async checkpoint(done, avcConfig) {
    const j = this.job;
    j.done = done;
    if (!j.avcConfig && avcConfig) j.avcConfig = toBase64(avcConfig);
    await saveJob(j.name, j);
  }

  /** 中身の大きさを書き直し、目次を付けて完成させる。保存した場所を返す */
  async finish() {
    const j = this.job;
    await writeAt(j.name, MDAT_HEADER_OFFSET, mp4MdatHeader(j.bytesWritten - j.headBytes));
    const moov = mp4Moov({
      width: j.width, height: j.height, fps: j.fps, sampleSizes: j.sampleSizes, keyFrames: j.keyFrames,
      avcConfig: fromBase64(j.avcConfig), firstSampleOffset: j.headBytes,
    });
    await writeAt(j.name, j.bytesWritten, moov);
    return finishVideo(j.name);
  }
}

export class MemoryVideoSink {
  constructor({ name, width, height, fps }) {
    Object.assign(this, { name, width, height, fps });
    this.samples = [];
    this.avcConfig = null;
    this.hardwareAcceleration = null;
  }

  get startIndex() { return 0; }
  get resumable() { return false; }
  async append(samples) { this.samples.push(...samples); }
  async checkpoint(done, avcConfig) { this.avcConfig ??= avcConfig; }

  async finish() {
    const { name, width, height, fps, samples, avcConfig } = this;
    downloadBlob(writeMp4({ width, height, fps, samples, avcConfig }), name);
    return `ブラウザのダウンロード先の ${name}(serve.py で開くと video フォルダに少しずつ保存され、途中から再開もできます)`;
  }
}
