// serve.py の動画の窓口(video/ フォルダへの書き込み・進み具合の記録・仕上げ)を呼ぶ。
import { EXPORT } from '../settings.js';

const url = (action, params = {}) => `${EXPORT.SERVER_API}${action}?${new URLSearchParams(params)}`;

async function post(action, params, body) {
  const res = await fetch(url(action, params), { method: 'POST', body });
  if (!res.ok) throw new Error(`動画の保存に失敗しました(${action}、HTTP ${res.status})`);
  return res.json();
}

/** serve.py で開いているか(python3 -m http.server などでは使えない) */
export async function serverAvailable() {
  try {
    const res = await fetch(url('jobs'));
    return res.ok && (res.headers.get('content-type') || '').includes('json');
  } catch {
    return false;
  }
}

/** 途中で止まった書き出しの一覧 */
export async function listJobs() {
  const res = await fetch(url('jobs'));
  return res.ok ? res.json() : [];
}

/** 作業中のファイルの offset の位置に書く。truncate なら、その位置より後ろを先に捨てる */
export const writeAt = (name, offset, data, truncate = false) =>
  post('write', { name, offset, truncate: truncate ? 1 : 0 }, data);
export const saveJob = (name, job) => post('job', { name }, JSON.stringify(job));
/** 作業中のファイルを完成した .mp4 にする。保存した場所(フルパス)を返す */
export const finishVideo = async (name) => (await post('finish', { name })).path;
export const discardVideo = (name) => post('discard', { name });
