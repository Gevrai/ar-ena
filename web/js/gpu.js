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

// A picture that the graphics chip paints in pieces, some in each frame, so that nobody has to wait for it. The one that was
// finished last stays in use meanwhile. mips: it is seen from far, too; most: how much is done for a view at a slant, 1 to 16.
export const PIECE = 128;
export class Sheet {
  constructor(gl, mips, most) { Object.assign(this, { gl, mips, most, seen: null, at: 0, back: null, open: false }); }

  // Begins another one, unless it is the same as the last one. values: whatever belongs to it.
  want(key, w, h, values) {
    if (this.open || key === this.key) return;
    const { gl } = this;
    this.key = key; this.open = true; this.at = 0;
    let b = this.back;
    if (!b || b.w !== w || b.h !== h) {
      this.dropOne(b);
      b = this.back = { w, h, t: gl.createTexture(), f: gl.createFramebuffer() };
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, b.t);
      gl.texStorage2D(gl.TEXTURE_2D, this.mips ? 1 + Math.floor(Math.log2(Math.max(w, h))) : 1, gl.RGBA8, w, h);
      for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_MIN_FILTER, this.mips ? (this.most > 1 ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR_MIPMAP_NEAREST) : gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      const e = this.mips && gl.getExtension('EXT_texture_filter_anisotropic');
      if (e && this.most > 1) gl.texParameterf(gl.TEXTURE_2D, e.TEXTURE_MAX_ANISOTROPY_EXT, this.most);
      gl.bindFramebuffer(gl.FRAMEBUFFER, b.f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, b.t, 0);
    }
    b.values = values;
  }

  // Paints some pieces; draw() covers the target. Leaves its own framebuffer and viewport bound.
  paint(pieces, draw) {
    const { gl, back: b } = this, wide = Math.ceil(b.w / PIECE), all = wide * Math.ceil(b.h / PIECE);
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE); gl.bindVertexArray(null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, b.f); gl.viewport(0, 0, b.w, b.h); gl.enable(gl.SCISSOR_TEST);
    for (; pieces > 0 && this.at < all; pieces--, this.at++) { gl.scissor(this.at % wide * PIECE, Math.floor(this.at / wide) * PIECE, PIECE, PIECE); draw(); }
    gl.disable(gl.SCISSOR_TEST);
    if (this.at < all) return;
    if (this.mips) { gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, b.t); gl.generateMipmap(gl.TEXTURE_2D); }
    this.open = false; this.back = this.seen; this.seen = b;
  }

  dropOne(b) { if (b) { this.gl.deleteTexture(b.t); this.gl.deleteFramebuffer(b.f); } }
  drop() { this.dropOne(this.back); this.dropOne(this.seen); this.back = this.seen = null; this.open = false; }
}
