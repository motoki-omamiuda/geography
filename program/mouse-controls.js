// マウス操作をカメラに伝える(Google Earth に近い操作)。
// 左ドラッグ: 移動 / 右ドラッグ・Shift+ドラッグ・Ctrl+ドラッグ: 回転と傾き /
// ホイール: カーソルの位置へ拡大縮小 / ダブルクリック: カーソルの位置へ拡大
import { VIEW, CAMERA } from './settings.js';

const MOUSE_RIGHT = 2;

/** マウスの位置を、画面の中心が 0・端が ±1 の座標(上が +)にする */
function toNdc(canvas, e) {
  const r = canvas.getBoundingClientRect();
  return [((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2];
}

/**
 * @param canvas 操作を受けるキャンバス
 * @param camera Camera
 * @param handlers { onChange(), canMove(): boolean }
 */
export function attachMouseControls(canvas, camera, { onChange, canMove }) {
  let drag = null;
  canvas.addEventListener('pointerdown', (e) => {
    drag = { x: e.clientX, y: e.clientY, rotate: e.shiftKey || e.ctrlKey || e.button === MOUSE_RIGHT };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag || !canMove()) return;
    const toCanvasPx = VIEW.HEIGHT / canvas.clientHeight;   // 表示の拡大縮小を補正して描画の画素に直す
    const dx = (e.clientX - drag.x) * toCanvasPx, dy = (e.clientY - drag.y) * toCanvasPx;
    drag.x = e.clientX; drag.y = e.clientY;
    if (drag.rotate) camera.rotate(dx, dy);
    else camera.pan(dx, dy);
    onChange();
  });
  canvas.addEventListener('pointerup', () => { drag = null; });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (!canMove()) return;
    camera.zoomWheel(e.deltaY, ...toNdc(canvas, e));
    onChange();
  }, { passive: false });
  canvas.addEventListener('dblclick', (e) => {
    if (!canMove()) return;
    camera.zoomAt(CAMERA.DOUBLE_CLICK_ZOOM, ...toNdc(canvas, e));
    onChange();
  });
}
