// A pretend ARCore for the tests: session, frames, camera picture, anchors and hit test, with known poses.
// Needs renderTag, and window.__xr = {tagBits, tag, table, views, projection, image: {w, h}, shift, hit}. Views and table
// stand in the true world; X.space turns that into XR space. Changed by the tests while running:
// rowsDown (the camera texture's first row is its top), noise (error in the camera's pose: so many mm, and a fifth of it in degrees),
// noAnchors, noCamera, emulated, frozen (no frames), and the functions newSpace and show.
(() => {
  const X = window.__xr, pictures = {};
  X.phase = 0; X.features = null; X.showTag = true; X.anchorMoved = false; X.ends = 0; X.anchors = []; X.spaces = []; X.space = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const mul = (a, b) => { const o = []; for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o.push([0, 1, 2, 3].reduce((s, i) => s + a[i * 4 + r] * b[c * 4 + i], 0)); return new Float32Array(o); };
  const inv = m => { const o = [m[0], m[4], m[8], 0, m[1], m[5], m[9], 0, m[2], m[6], m[10], 0]; for (let c = 0; c < 3; c++) o.push(-(m[c * 4] * m[12] + m[c * 4 + 1] * m[13] + m[c * 4 + 2] * m[14])); return new Float32Array([...o, 1]); };
  window.XRRigidTransform = class { constructor(p, q) {
    const { x, y, z, w } = q;
    this.matrix = new Float32Array([1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 0, 2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 0, 2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y), 0, p.x, p.y, p.z, 1]);
  } };
  window.XRWebGLLayer = class { constructor(s, gl) { this.gl = gl; gl.canvas.width = innerWidth * devicePixelRatio; gl.canvas.height = innerHeight * devicePixelRatio; this.framebuffer = null; }
    getViewport() { return { x: 0, y: 0, width: this.gl.canvas.width, height: this.gl.canvas.height }; } };
  window.XRWebGLBinding = class { constructor(s, gl) { this.gl = gl; this.tex = gl.createTexture(); }
    getCameraImage() { // first row at the bottom, as textures are in WebGL
      const gl = this.gl, { w, h } = X.image, P = X.projection;
      const k = { fx: P[0] * w / 2, fy: P[5] * h / 2, cx: (1 - P[8]) * w / 2, cy: (1 + P[9]) * h / 2 };
      const key = X.phase + '-' + X.showTag + X.table;
      const g = pictures[key] = pictures[key] || (X.showTag ? renderTag(mul(X.views[X.phase], X.table), k, w, h, X.tagBits, X.tag) : new Uint8Array(w * h).fill(110));
      const rgba = new Uint8Array(w * h * 4);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) rgba.fill(g[(X.rowsDown ? y : h - 1 - y) * w + x], (y * w + x) * 4, (y * w + x) * 4 + 4);
      gl.bindTexture(gl.TEXTURE_2D, this.tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      return this.tex;
    } };
  // ARCore starts anew somewhere else: what was known in the old space is lost.
  X.newSpace = (space, announced) => {
    X.space = space;
    X.anchors.forEach(a => { a.anchorSpace.dead = true; });
    if (announced) X.spaces.forEach(s => s.dispatchEvent(new Event('reset')));
  };
  X.show = state => { X.session.visibilityState = state; X.session.dispatchEvent(new Event('visibilitychange')); };
  let seed = 5;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return 2 * seed / 2147483647 - 1; };
  const wrong = () => { // up to X.noise mm and a fifth of it in degrees
    const n = X.noise || 0, a = rnd() * n / 5 * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
    return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, ...[rnd(), rnd(), rnd()].map(v => v * n / 1000), 1];
  };
  const frame = {
    getViewerPose: () => ({ emulatedPosition: !!X.emulated, views: [{ transform: { matrix: mul(X.space, mul(inv(X.views[X.phase]), wrong())) }, projectionMatrix: new Float32Array(X.projection), camera: X.noCamera ? undefined : { width: X.image.w, height: X.image.h } }] }),
    getHitTestResults: () => (X.hit ? [{ getPose: () => ({ transform: { matrix: mul(X.space, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, ...X.hit, 1]) } }) }] : []),
    createAnchor: async at => {
      if (X.noAnchors) throw new Error('no anchors');
      const a = { anchorSpace: { at: mul(inv(X.space), at.matrix) }, delete() { this.anchorSpace.dead = true; } };
      X.anchors.push(a);
      return a;
    },
    getPose: s => { if (s.dead) return null; const m = s.at.slice(); if (X.anchorMoved) m[12] += X.shift; return { transform: { matrix: mul(X.space, m) } }; },
  };
  const session = () => Object.assign(new EventTarget(), {
    updateRenderState() {}, visibilityState: 'visible',
    requestReferenceSpace: async kind => { const s = Object.assign(new EventTarget(), { kind }); X.spaces.push(s); return s; }, requestHitTestSource: async () => ({}),
    requestAnimationFrame: f => { const go = t => (X.frozen ? requestAnimationFrame(go) : f(t, frame)); requestAnimationFrame(go); },
    async end() { X.ends++; this.dispatchEvent(new Event('end')); },
  });
  Object.defineProperty(navigator, 'xr', { value: { isSessionSupported: async () => true, requestSession: async (m, o) => { X.features = o; X.session = session(); return X.session; } } });
  WebGL2RenderingContext.prototype.makeXRCompatible = async () => {};
})();
