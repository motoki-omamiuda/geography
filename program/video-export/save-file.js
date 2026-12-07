// 動画のファイル名と、ダウンロードでの保存(serve.py で開いていないときに使う)。
import { EXPORT } from '../settings.js';

const ISO_STAMP_LEN = 15;   // 20261207T123456

/** ファイル名: 名前_幅x高さ_日時.mp4 */
export function videoFileName(width, height) {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, ISO_STAMP_LEN);
  return `${EXPORT.FILE_BASE_NAME}_${width}x${height}_${stamp}.mp4`;
}

export function downloadBlob(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), EXPORT.URL_REVOKE_MS);
}
