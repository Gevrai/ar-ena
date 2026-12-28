# Plan

1. **Tracking demo** (now): a phone shows a neon arena fixed on the tracker; live metrics reach this server.
2. **Game**: rules and physics in Blood, one phone, joystick, dash, bots, lives.
3. **Multiplayer**: the same Blood game on the dedicated server and inside a host phone (P2P), lobby, QR.
4. GitHub Pages and PWA.

## Tracking demo: parts and contracts

| Part | Folder | Content |
|---|---|---|
| track | `track/` | Blood, to WebAssembly: detector, pose, gyroscope fusion |
| server | `server/` | Blood, native: HTTPS, static files, metrics, live dashboard data |
| web | `web/` | plain JavaScript modules, no build step, no framework: camera, sensors, WebXR, drawing, pages |

### Coordinates
Metres, right-handed. Table frame: origin at the tracker's centre, +Y up from the table, +X to the tracker's right,
+Z to its bottom edge. Camera frame: OpenGL (+X right, +Y up, looking along -Z). `view` is table to camera, 4x4,
column-major `f32`. Pixels: origin at the top left of the image, y down. Times are milliseconds (`f64`,
`performance.now()` clock).

### The tracker
Square, 6x6 modules: a border of one black module around 4x4 data modules, with a white margin of at least one
module. `tag size` is the outer edge of the black border. A few ids, far apart in all four rotations. The web page
draws it from `trk_tag_bits`.

### `web/wasm/track.wasm` (built by `track/build.sh`, no imports, no SIMD, handles are `u64`, so BigInt in JS)
- `trk_open() -> u64` (0 on failure), `trk_close(h: u64)`
- `trk_tag_bits(id: u32) -> u32`: 16 bits, row by row from the top left, highest bit (bit 15) first, 1 = white.
- `trk_imu(h, t_ms: f64, gx, gy, gz: f32, ax, ay, az: f32)`: rotation rate in rad/s and acceleration including
  gravity in m/s² (pointing up when at rest), both already in camera axes.
- `trk_frame(h, gray: [u8], w: u32, height: u32, fx, fy, cx, cy, tag_m: f32, t_ms: f64, mut out: [f32]) -> u32`:
  returns 1 when the tracker is found. `out` has 32 values: 0 id, 1-8 corners x,y (tracker's top left, top right,
  bottom right, bottom left), 9 reprojection error px, 10 mean brightness 0-255, 11 share of pixels at 250 or more,
  12 contrast between black and white modules 0-255, 13 candidate squares looked at, 14 estimated fx (0 if unknown),
  15 reserved, 16-31 raw `view`.
- `trk_pose(h, t_ms: f64, mut out: [f32]) -> u32`: the smoothed `view` (16 values) for drawing at that time.
  Returns 0 none, 1 tracker seen recently, 2 predicted from the sensors.
- `trk_place(h, view: [f32], t_ms: f64)`: the player placed the arena by hand; valid until the tracker is seen.

### Server (HTTPS on port 20030, address 0.0.0.0, folder `web/` at `/`)
- `POST /api/telemetry`: JSON, one batch a second from each phone:
  `{"device": "random id", "name": "label", "t": epoch_ms, "mode": "camera|webxr|tracker", "m": {"metric": number}}`.
  The names in `m` are free. Appended to `.data/telemetry-<date>.jsonl`.
- `GET /api/live`: server-sent events; each batch as it arrives, after the last batch of every device.
- `POST /api/recording?device=..&name=..`: binary body up to 64 MB, stored under `.data/recordings/`. Never served back.
- `.data/` is not in git: it holds pictures of the user's home.

### Metric names used by the web page
`fps`, `detect_ms_p50`, `detect_ms_p95`, `found_ratio`, `reproj_px`, `jitter_mm`, `jitter_deg`, `lost_ms_max`,
`brightness`, `saturated`, `contrast`, `imu_hz`, `frame_w`, `frame_h`, `distance_m`, `pose_state`.

### Recording format
`ARR1`, then `u32` little-endian length and a UTF-8 JSON header (camera size, fx, tag size, user agent), then records:
`u8` kind (1 grey frame, 2 motion), `f64` t_ms, `u32` length, payload. Frame payload: `u16` w, `u16` h, w*h bytes.
Motion payload: 6 `f32` as in `trk_imu`. All little-endian.
