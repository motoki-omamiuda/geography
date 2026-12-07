// 入口: 各部品を組み立て、毎フレームの更新と描画を回す。
// 操作中は軽さを優先して低い解像度で描き、動画は1コマずつ描いて書き出す(GPU が無い環境を前提にする)。
import { VIEW, CAMERA, LOD } from './settings.js';
import { Camera } from './camera.js';
import { Renderer } from './drawing/scene-renderer.js';
import { mapLook } from './drawing/map-look.js';
import { TileCache } from './terrain/tile-loader.js';
import { selectTiles } from './terrain/tile-selection.js';
import { attachMouseControls } from './mouse-controls.js';
import { CameraPathRecorder, orbitFrames } from './video-export/camera-path.js';
import { exportFrames } from './video-export/frame-by-frame-exporter.js';
import { videoFileName } from './video-export/save-file.js';
import { ServerVideoSink, MemoryVideoSink } from './video-export/video-sinks.js';
import { serverAvailable, listJobs, discardVideo } from './video-export/video-file-server.js';
import * as panel from './control-panel.js';
import { regionCenter } from './region/region-area.js';
import { prefetchRegion } from './region/region-prefetch.js';

const MS_PER_S = 1000;
const BYTES_PER_MB = 1e6;
const RGBA_BYTES = 4;
const SEC_PER_MIN = 60;
const SEC_PER_HOUR = 3600;
const PERCENT = 100;
const PREFETCH_START_POLL_MS = 500;
const ui = panel.getElements();
const canvas = ui.view;
// preserveDrawingBuffer: 書き出しで描いた画面を確実に取り込むため、描画結果を次に描くまで残す
const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, preserveDrawingBuffer: true });
if (!gl) {
  ui.status.textContent = 'このブラウザは WebGL2 に対応していません。';
  throw new Error('WebGL2 not supported');
}

const state = { dirty: true, loading: false, lastTime: performance.now(), exporting: false, cancel: false };
const requestRedraw = () => { state.dirty = true; };

const renderer = new Renderer(gl);
const cache = new TileCache(gl, (seg) => renderer.gridFor(seg), renderer.building, requestRedraw);
const camera = new Camera();
const pathRecorder = new CameraPathRecorder();

// ---------------------------------------------------------------- 解像度と表示サイズ
/** 描画の解像度を変える(操作中は低く、書き出し中は 1920×1080) */
function setResolution(scale) {
  canvas.width = Math.round(VIEW.WIDTH * scale);
  canvas.height = Math.round(VIEW.HEIGHT * scale);
  requestRedraw();
}

function fitCanvas() {
  const r = ui.stage.getBoundingClientRect(), pad = VIEW.CANVAS_MARGIN_PX;
  const k = Math.max(Math.min((r.width - pad) / VIEW.WIDTH, (r.height - pad) / VIEW.HEIGHT), VIEW.MIN_CSS_SCALE);
  canvas.style.width = `${Math.floor(VIEW.WIDTH * k)}px`;
  canvas.style.height = `${Math.floor(VIEW.HEIGHT * k)}px`;
}

// ---------------------------------------------------------------- 1フレーム
/** 今のカメラで見えるタイルを選び、足りないものの読み込みを頼む */
function prepareFrame() {
  cache.beginFrame();
  const look = mapLook(camera.viewMeters);
  const view = camera.frameView(look.exag);
  const selection = selectTiles(cache, view, LOD.SPLIT_PX, { surface: look.surface, buildings: look.buildings });
  cache.pump();
  return { look, view, ...selection, loading: selection.missing > 0 || cache.pending > 0 };
}

/** 今のカメラで1回描く。まだ地図を読み込み中なら true */
function renderFrame() {
  const { look, view, draw, buildings, loading } = prepareFrame();
  renderer.render(view, draw, look, buildings);
  cache.evict();
  return loading;
}

const LOADING_PREFIX = '地図を読み込み中';
/** 読み込み中の表示。ほかの知らせ(保存しました など)は消さない */
function showLoading(pending) {
  const isLoadingText = ui.status.textContent.startsWith(LOADING_PREFIX);
  if (pending) ui.status.textContent = `${LOADING_PREFIX}…(残り ${pending})`;
  else if (isLoadingText) ui.status.textContent = '';
}

function tick(now) {
  const dt = Math.min((now - state.lastTime) / MS_PER_S, VIEW.MAX_FRAME_DT_S);
  state.lastTime = now;
  if (!state.exporting) {
    const moved = camera.update(dt, { groundHeight: (x, y) => cache.groundHeight(x, y) });
    pathRecorder.sample(camera, now);
    if (moved || state.dirty || state.loading) {
      state.dirty = false;
      state.loading = renderFrame();
      if (!pathRecorder.active) showLoading(cache.pending);
    }
  }
  requestAnimationFrame(tick);
}

// ---------------------------------------------------------------- 動画の書き出し
function setBusy(busy) {
  ui.recordBtn.disabled = busy;
  ui.orbitBtn.disabled = busy;
  ui.resumeBtn.disabled = busy;
  ui.discardBtn.disabled = busy;
  ui.cancelBtn.hidden = !busy;
}

/** 書き出し先を用意する。serve.py で開いていれば video/ に少しずつ書き、そうでなければメモリにためる */
async function prepareSink(frames, fps, job) {
  if (job) return ServerVideoSink.resume(job);
  const info = { name: videoFileName(canvas.width, canvas.height), width: canvas.width, height: canvas.height, fps, frames };
  return (await serverAvailable()) ? ServerVideoSink.create(info) : new MemoryVideoSink(info);
}

/**
 * 1コマごとのカメラの状態の列を、1920×1080 の MP4 にして保存する。
 * @param job 途中で止まった書き出しの記録(続きから書き出すとき)
 */
async function exportVideo(frames, job = null) {
  const fps = job ? job.fps : panel.readFps(ui);
  const before = { ...camera };
  state.exporting = true; state.cancel = false;
  setBusy(true);
  setResolution(1);
  let sink = null;
  try {
    sink = await prepareSink(frames, fps, job);
    const pixels = new Uint8Array(canvas.width * canvas.height * RGBA_BYTES);
    const startedAt = performance.now(), startedFrom = sink.startIndex;
    const where = await exportFrames({
      width: canvas.width, height: canvas.height, frames, fps, sink,
      drawFrame: (s) => { camera.applyState(s); return renderFrame(); },
      requestFrame: (s) => { camera.applyState(s); return prepareFrame().loading; },
      readRgba: () => { gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels); return pixels; },
      onProgress: (done, total) => {
        const left = ((performance.now() - startedAt) / (done - startedFrom)) * (total - done) / MS_PER_S;
        ui.status.textContent = `書き出し中… ${done} / ${total} コマ(${Math.floor((done / total) * PERCENT)}%、残り約 ${formatDuration(left)})`;
      },
      isCancelled: () => state.cancel,
    });
    if (where) {
      ui.status.textContent = `動画を保存しました: ${where}(MP4、${canvas.width}×${canvas.height}、${frames.length} コマ)`;
    } else {
      ui.status.textContent = sink.resumable ? '書き出しを中止しました。「続きから書き出す」で再開できます。' : '書き出しを中止しました。';
    }
  } catch (err) {
    console.error(err);
    ui.status.textContent = `書き出しに失敗しました: ${err.message}` + (sink?.resumable ? '(「続きから書き出す」で再開できます)' : '');
  } finally {
    camera.applyState({ tx: before.tx, ty: before.ty, dist: before.dist, az: before.az, el: before.el, groundH: before.groundH });
    setResolution(VIEW.PREVIEW_SCALE);
    state.exporting = false;
    setBusy(false);
    refreshResumable();
  }
}

/** 秒数を「1時間2分」「3分4秒」のように */
function formatDuration(seconds) {
  const s = Math.ceil(seconds), h = Math.floor(s / SEC_PER_HOUR), m = Math.floor((s % SEC_PER_HOUR) / SEC_PER_MIN);
  if (h) return `${h}時間${m}分`;
  return m ? `${m}分${s % SEC_PER_MIN}秒` : `${s}秒`;
}

// ---------------------------------------------------------------- 途中で止まった書き出しの再開
let resumableJob = null;

/** 途中で止まった書き出しがあれば、続きから書き出すボタンを出す */
async function refreshResumable() {
  const jobs = (await serverAvailable()) ? await listJobs() : [];
  resumableJob = jobs[0] ?? null;
  ui.resumeBox.hidden = !resumableJob;
  if (resumableJob) {
    const { name, done, frames } = resumableJob;
    ui.resumeInfo.textContent = `途中で止まった書き出しがあります: ${name}(${done} / ${frames.length} コマ)`;
  }
}

function toggleRecording() {
  const now = performance.now();
  if (!pathRecorder.active) {
    pathRecorder.start(camera, now);
    ui.recordBtn.textContent = '記録を止めて書き出す';
    ui.recordBtn.classList.add('rec');
    ui.orbitBtn.disabled = true;
    ui.status.textContent = '動きを記録中… マウスで地図を動かしてください。';
    return;
  }
  const frames = pathRecorder.stop(camera, now, panel.readFps(ui));
  ui.recordBtn.textContent = '動きの記録を始める';
  ui.recordBtn.classList.remove('rec');
  exportVideo(frames);
}

function bindPanel() {
  ui.recordBtn.addEventListener('click', toggleRecording);
  ui.orbitBtn.addEventListener('click', () => exportVideo(orbitFrames(camera, panel.readOrbitSeconds(ui), panel.readFps(ui))));
  ui.cancelBtn.addEventListener('click', () => { state.cancel = true; });
  ui.resumeBtn.addEventListener('click', () => { if (resumableJob) exportVideo(resumableJob.frames, resumableJob); });
  ui.discardBtn.addEventListener('click', async () => {
    if (!resumableJob) return;
    await discardVideo(resumableJob.name);
    ui.status.textContent = `途中の書き出し ${resumableJob.name} を破棄しました。`;
    refreshResumable();
  });
  window.addEventListener('resize', fitCanvas);
}

// ---------------------------------------------------------------- 開始
setResolution(VIEW.PREVIEW_SCALE);
camera.jumpTo(regionCenter.lat, regionCenter.lon, CAMERA.START_RANGE_KM);
attachMouseControls(canvas, camera, { onChange: requestRedraw, canMove: () => !state.exporting });
bindPanel();
setBusy(false);
refreshResumable();
fitCanvas();
requestAnimationFrame(tick);
startPrefetchWhenShown();

/** 最初の画面が描き終わってから下ごしらえを始める(画面の読み込みを後回しにしないため) */
function startPrefetchWhenShown() {
  if (state.loading || state.dirty) { setTimeout(startPrefetchWhenShown, PREFETCH_START_POLL_MS); return; }
  // 下ごしらえの進み具合は、書き出しの知らせを消さないよう別の行に出す
  prefetchRegion((done, total) => { ui.prefetchStatus.textContent = `地域のデータを下ごしらえ中… ${done} / ${total}`; })
    .then(({ failed, stored }) => {
      if (!stored) ui.prefetchStatus.textContent = 'この開き方ではデータを保存できないため、下ごしらえをせずに毎回取得します(http://localhost で開くと保存できます)。';
      else ui.prefetchStatus.textContent = failed ? `下ごしらえが終わりました(取得できなかったもの ${failed} 件。次回の起動で取り直します)` : '下ごしらえが終わりました。';
      requestRedraw();
    })
    .catch((err) => { console.error(err); ui.prefetchStatus.textContent = `下ごしらえに失敗しました: ${err.message}`; });
}

// 試験・自動操作用
window.terrain3d = { camera, cache, renderer, exportVideo, orbitFrames, get loading() { return state.loading; } };
