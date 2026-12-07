// 4x4 行列(列優先、WebGL と同じ並び)。

const N = 4;

export function perspective(fovy, aspect, near, far) {
  const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
  return [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0];
}

export function lookAt(eye, target, up) {
  let zx = eye[0] - target[0], zy = eye[1] - target[1], zz = eye[2] - target[2];
  let l = Math.hypot(zx, zy, zz); zx /= l; zy /= l; zz /= l;
  let xx = up[1] * zz - up[2] * zy, xy = up[2] * zx - up[0] * zz, xz = up[0] * zy - up[1] * zx;
  l = Math.hypot(xx, xy, xz); xx /= l; xy /= l; xz /= l;
  const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
  return [xx, yx, zx, 0, xy, yy, zy, 0, xz, yz, zz, 0,
    -(xx * eye[0] + xy * eye[1] + xz * eye[2]),
    -(yx * eye[0] + yy * eye[1] + yz * eye[2]),
    -(zx * eye[0] + zy * eye[1] + zz * eye[2]), 1];
}

export function multiply(a, b) {
  const o = new Array(N * N);
  for (let c = 0; c < N; c++) for (let r = 0; r < N; r++) {
    let s = 0;
    for (let k = 0; k < N; k++) s += a[k * N + r] * b[c * N + k];
    o[c * N + r] = s;
  }
  return o;
}

/** 点を変換し、クリップ座標の [x, y, w] を返す(添字は列優先の行列の要素番号) */
export function toClip(m, x, y, z) {
  return [
    m[0] * x + m[4] * y + m[8] * z + m[12],    // magic-ok: 行列の要素番号
    m[1] * x + m[5] * y + m[9] * z + m[13],    // magic-ok
    m[3] * x + m[7] * y + m[11] * z + m[15],   // magic-ok
  ];
}

/** 直方体(8頂点)が視錐台の外に完全に出ていれば true */
export function boxOutsideFrustum(m, x0, x1, y0, y1, z0, z1, near) {
  const pts = [];
  for (const x of [x0, x1]) for (const y of [y0, y1]) for (const z of [z0, z1]) pts.push(toClip(m, x, y, z));
  return pts.every((p) => p[0] < -p[2]) || pts.every((p) => p[0] > p[2])
    || pts.every((p) => p[1] < -p[2]) || pts.every((p) => p[1] > p[2])
    || pts.every((p) => p[2] < near);
}
