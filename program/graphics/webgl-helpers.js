// WebGL2 の定型処理(プログラム・テクスチャ・バッファ・頂点属性)。

/** シェーダーをコンパイル・リンクし、uniform の場所と属性の場所を引けるようにする */
export function createProgram(gl, vertexSrc, fragmentSrc) {
  const program = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vertexSrc], [gl.FRAGMENT_SHADER, fragmentSrc]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, src);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  const uniforms = {};
  const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < count; i++) {
    const { name } = gl.getActiveUniform(program, i);
    uniforms[name] = gl.getUniformLocation(program, name);
  }
  return { program, uniforms, attrib: (name) => gl.getAttribLocation(program, name) };
}

/** 2D テクスチャを作る。source は ImageBitmap などか、{ width, height, data } */
export function createTexture(gl, source, { internalFormat = gl.RGBA, format = gl.RGBA, filter = gl.LINEAR } = {}) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  if (source.data !== undefined) {
    gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, source.width, source.height, 0, format, gl.UNSIGNED_BYTE, source.data);
  } else {
    gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, format, gl.UNSIGNED_BYTE, source);
  }
  setTextureParams(gl, filter);
  return tex;
}

export function setTextureParams(gl, filter = gl.LINEAR) {
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
}

export function createBuffer(gl, target, data, usage = gl.STATIC_DRAW) {
  const buf = gl.createBuffer();
  gl.bindBuffer(target, buf);
  gl.bufferData(target, data, usage);
  return buf;
}

/**
 * 浮動小数の頂点属性を並べて設定する。
 * layout: [{ name, size }] を、1頂点のデータの先頭から順に置いたものとして扱う。
 */
export function bindFloatAttributes(gl, prog, buffer, layout) {
  const FLOAT_BYTES = 4;
  const stride = layout.reduce((s, a) => s + a.size, 0) * FLOAT_BYTES;
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  let offset = 0;
  for (const { name, size } of layout) {
    const loc = prog.attrib(name);
    if (loc >= 0) {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, stride, offset);
    }
    offset += size * FLOAT_BYTES;
  }
}

const VEC2 = 2, VEC3 = 3, MAT4 = 16;

/** 1つの数値か配列を、長さに合った uniform として送る */
export function setUniforms(gl, prog, values) {
  for (const [name, v] of Object.entries(values)) {
    const loc = prog.uniforms[name];
    if (loc === undefined || loc === null) continue;
    if (typeof v === 'number') gl.uniform1f(loc, v);
    else if (v.length === VEC2) gl.uniform2fv(loc, v);
    else if (v.length === VEC3) gl.uniform3fv(loc, v);
    else if (v.length === MAT4) gl.uniformMatrix4fv(loc, false, v);
    else throw new Error(`uniform ${name}: 未対応の長さ ${v.length}`);
  }
}

/** テクスチャを番号付きのユニットに結び付けて sampler に渡す */
export function bindTexture(gl, prog, name, texture, unit) {
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.uniform1i(prog.uniforms[name], unit);
}

/** 頂点配列と番号配列から VAO を作る。破棄用にバッファも返す */
export function createIndexedVao(gl, prog, vertices, indices, layout) {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const vbo = createBuffer(gl, gl.ARRAY_BUFFER, vertices);
  bindFloatAttributes(gl, prog, vbo, layout);
  const ibo = createBuffer(gl, gl.ELEMENT_ARRAY_BUFFER, indices);
  gl.bindVertexArray(null);
  const type = indices instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT;
  return { vao, buffers: [vbo, ibo], count: indices.length, type };
}

/** createIndexedVao などで作った VAO とバッファを破棄する */
export function deleteVao(gl, mesh) {
  if (!mesh) return;
  gl.deleteVertexArray(mesh.vao);
  for (const b of mesh.buffers) gl.deleteBuffer(b);
}
