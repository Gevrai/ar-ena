// Listens to the calls between the page and the real track.wasm, under the names the stand-in uses.
(() => {
  const log = window.__fake = { imu: [], frames: 0, places: 0, last: null, poses: [] }, start = WebAssembly.instantiate;
  let view = null;
  log.view = () => view;
  WebAssembly.instantiate = async (...a) => {
    const { instance } = await start.apply(WebAssembly, a), x = { ...instance.exports };
    x.trk_imu = (h, t, ...s) => { log.imu.push([t, ...s]); if (log.imu.length > 200) log.imu.shift(); return instance.exports.trk_imu(h, t, ...s); };
    x.trk_frame = (h, p, len, w, hh, fx, fy, cx, cy, tag, t, ...r) => { log.frames++; log.last = { w, h: hh, fx, fy, cx, cy, tag, t }; return instance.exports.trk_frame(h, p, len, w, hh, fx, fy, cx, cy, tag, t, ...r); };
    x.trk_place = (...r) => { log.places++; return instance.exports.trk_place(...r); };
    x.trk_pose = (h, t, out, n) => {
      const s = instance.exports.trk_pose(h, t, out, n);
      if (s) { view = Array.from(new Float32Array(x.memory.buffer, out, 16)); log.poses.push({ w: log.last && log.last.w, view }); if (log.poses.length > 500) log.poses.shift(); }
      return s;
    };
    return { instance: { exports: x } };
  };
})();
