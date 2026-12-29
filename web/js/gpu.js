// Small WebGL 2 helpers: programs, the camera picture as background, and grey pixels for the tracker.

export const program = (gl, vs, fs, names) => {
  const p = gl.createProgram();
  [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]].forEach(([type, src]) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, '#version 300 es\nprecision highp float;\n' + src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('Drawing: ' + gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  });
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('Drawing: ' + gl.getProgramInfoLog(p));
  const u = {};
  names.forEach(n => { u[n] = gl.getUniformLocation(p, n); });
  return { p, u };
};

// One mesh with its program, and numbers for each instance when `room` is given. cam: {proj, view, strength}.
export class Mesh {
  // names: uniforms besides the camera's. sizes: of the attributes in `mesh`; each: of those of an instance, `room` numbers in all.
  constructor(gl, vs, fs, names, mesh, sizes, room = 0, each = []) {
    const { p, u } = program(gl, vs, fs, ['proj', 'view', 'strength', ...names]), vao = gl.createVertexArray();
    Object.assign(this, { gl, p, u, vao, n: 0 });
    let loc = 0;
    const attributes = (list, step) => {
      const stride = list.reduce((a, b) => a + b, 0) * 4;
      let at = 0;
      for (const n of list) { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, n, gl.FLOAT, false, stride, at); gl.vertexAttribDivisor(loc, step); at += n * 4; loc++; }
      return stride / 4;
    };
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, mesh, gl.STATIC_DRAW);
    this.count = mesh.length / attributes(sizes, 0);
    if (room) {
      this.data = new Float32Array(room);
      this.buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
      gl.bufferData(gl.ARRAY_BUFFER, this.data.byteLength, gl.DYNAMIC_DRAW);
      this.stride = attributes(each, 1);
    }
    gl.bindVertexArray(null);
  }

  upload() {
    const { gl } = this;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    gl.bufferData(gl.ARRAY_BUFFER, this.data.byteLength, gl.DYNAMIC_DRAW); // a new store: the chip may still read the old one
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.data, 0, this.n * this.stride);
  }

  use(cam) {
    const { gl, u } = this;
    gl.useProgram(this.p);
    gl.uniformMatrix4fv(u.proj, false, cam.proj);
    gl.uniformMatrix4fv(u.view, false, cam.view);
    gl.uniform1f(u.strength, cam.strength);
  }

  draw() {
    const { gl } = this;
    if (this.data && !this.n) return;
    gl.bindVertexArray(this.vao);
    if (this.data) gl.drawArraysInstanced(gl.TRIANGLES, 0, this.count, this.n); else gl.drawArrays(gl.TRIANGLES, 0, this.count);
    Mesh.calls++;
    Mesh.triangles += this.count / 3 * (this.data ? this.n : 1);
  }
}
Mesh.calls = Mesh.triangles = 0; // counted for the tests

// One triangle that covers the target; no buffers needed.
const COVER = `void main() { gl_Position = vec4(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1., 0., 1.); }`;

const flat = gl => { gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE); gl.bindVertexArray(null); };

// Longest side at most `max`; the width is a multiple of 4, because 4 grey pixels are packed in one RGBA pixel.
export const greySize = (w, h, max) => {
  const s = Math.min(1, max / Math.max(w, h));
  return { w: Math.max(4, Math.round(w * s / 4) * 4), h: Math.max(4, Math.round(h * s)) };
};

// Reads a texture as grey bytes, first row = top of the picture. The graphics chip does the conversion and the
// scaling (4 samples per pixel when scaling down).
export class GreyReader {
  constructor(gl) {
    this.gl = gl;
    this.prog = program(gl, COVER, `uniform sampler2D tex; uniform vec2 size, spread; uniform bool flip; out vec4 o;
      float at(vec2 p) { if (flip) p.y = 1. - p.y; return dot(texture(tex, p).rgb, vec3(.299, .587, .114)); }
      float grey(float x) {
        vec2 p = vec2(x, gl_FragCoord.y) / size;
        if (spread.x == 0.) return at(p);
        return .25 * (at(p + spread) + at(p - spread) + at(p + spread * vec2(1, -1)) + at(p + spread * vec2(-1, 1)));
      }
      void main() { float x = floor(gl_FragCoord.x) * 4. + .5; o = vec4(grey(x), grey(x + 1.), grey(x + 2.), grey(x + 3.)); }`,
    ['tex', 'size', 'spread', 'flip']);
    this.fbo = gl.createFramebuffer();
    this.target = gl.createTexture();
  }

  read(tex, srcW, w, h, flip, into) {
    const gl = this.gl, u = this.prog.u;
    flat(gl);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.activeTexture(gl.TEXTURE0);
    if (this.w !== w || this.h !== h) {
      gl.bindTexture(gl.TEXTURE_2D, this.target);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w / 4, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.target, 0);
      this.w = w; this.h = h;
    }
    gl.viewport(0, 0, w / 4, h);
    gl.useProgram(this.prog.p);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    const s = srcW / w > 1.4 ? 0.25 : 0;
    gl.uniform2f(u.size, w, h);
    gl.uniform2f(u.spread, s / w, s / h);
    gl.uniform1i(u.flip, flip ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.readPixels(0, 0, w / 4, h, gl.RGBA, gl.UNSIGNED_BYTE, into);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
}

// The camera picture: upload once per video frame, draw the visible window of it.
export class Background {
  constructor(gl) {
    this.gl = gl;
    this.prog = program(gl, COVER, `uniform sampler2D tex; uniform vec4 win; uniform vec2 screen; out vec4 o;
      void main() { vec2 p = gl_FragCoord.xy / screen; p.y = 1. - p.y; o = vec4(texture(tex, win.xy + p * win.zw).rgb, 1.); }`,
    ['tex', 'win', 'screen']);
    this.tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  }

  upload(video) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);
  }

  draw(win, w, h, sw, sh) {
    const gl = this.gl, u = this.prog.u;
    flat(gl);
    gl.useProgram(this.prog.p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.uniform4f(u.win, win.x / w, win.y / h, win.w / w, win.h / h);
    gl.uniform2f(u.screen, sw, sh);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
