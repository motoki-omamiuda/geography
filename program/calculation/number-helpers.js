// 数値の小さな共通処理。

export const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
