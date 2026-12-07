// 操作パネル(動画の書き出しだけ): 画面要素の取得と、設定値の読み取り。
import { EXPORT } from './settings.js';
import { clamp } from './calculation/number-helpers.js';

/** id 付きの要素をまとめて取る */
export function getElements() {
  const ui = {};
  for (const el of document.querySelectorAll('[id]')) ui[el.id] = el;
  return ui;
}

export const readFps = (ui) => Number(ui.fps.value);

export function readOrbitSeconds(ui) {
  const { MIN, MAX, DEFAULT } = EXPORT.ORBIT_SEC;
  return clamp(Number(ui.orbitSec.value) || DEFAULT, MIN, MAX);
}
