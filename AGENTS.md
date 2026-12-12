# AGENTS.md — Architect@Work Experience

Instructions for AI coding agents (Claude Code reads this through `CLAUDE.md`) and for
anyone changing the code. Read [README.md](README.md) and [DESIGN.md](DESIGN.md) first.

## 1. What this is

The A@W Materiaalmuur particle wall (Three.js WebGPU, a port of the designer's TouchDesigner
project `Particle_Web_Final.toe`: a web of 400 000 particles, material reveals, innovation
words and bridges between hands) with a **Slamtec RPLIDAR C1** as its input: visitors touch a real
7 × 3 m wall. Phones can also steer zones through a QR code. It runs unattended at public
events, so reliability beats features.

**Three experiences, one launcher.** TouchWall (`index.html`) and the LED Portal (`portal.html`) are
finished installations: **do not rewrite, redesign or refactor them** for work on the hallway or the
launcher. TouchWall stays TouchWall, Portal stays Portal; the Hallway (`hallway.html`) and the
launcher (`electron/launcher.js`) are additions around them. A change those two need in shared code
(`src/wall/engine.js`, `src/shared/`) must keep the wall's and the portal's output identical, and is
checked on all three pages.

Built from two reference projects that must **not** be changed from here:
`~/Desktop/ThreeToTouchDesigner` (particle wall, phones, Worker) and
`~/Desktop/TouchLidarTest` (lidar driver, detection, calibration).

## 2. Architecture

```
RPLIDAR C1 ─USB─► bridge/lidar.js ─► bridge/server.js (inside the Vite server) ─SSE /lidar/scan─►
  src/lidar/lidar.js      connection, reconnect, stall watchdog, saved calibration
    src/lidar/pipeline.js   detect.js → tracker.js → calibrator → [{ id, x, y }] in 0..1
  src/wall/main.js        flow: setup → calibrate → verify → live; passes touches on
    src/wall/engine.js      builds the particle wall and runs one frame (shared with portal.html, hallway.html)
    src/wall/touch.js       setLidar(): 0..1 → wall metres → slots {x, y, s, r, vx, vy} (TD logic)
      src/wall/network.js     taps + phone products → materials.js (4 anchored slots) +
                              links.js + words.js → hand data texture (8 × 7)
      src/wall/particles.js   web          → shaders/particles.wgsl ┐ both: touchA/touchB uniforms,
      src/wall/reveal.js      materials    → shaders/reveal.wgsl    ┘ hand data, physics in sim.wgsl
      src/wall/compositor.js  grade → words (shaders/words.wgsl) → material over words → halo
                              → bloom; density image for the physics
  src/ops/ops.js          operator screens on a 2D canvas, reads lidar state only
ESP32 distance sensor ─USB─► bridge/distance.js ─► bridge/server.js ─SSE /lidar/distance─►
  src/lidar/presence.js   near: true / false → src/wall/invite.js → engine.js: the web opens
                          (`open` uniform, particles.wgsl) with the instruction as a word
Phones → AAW_QR_Site (online) or phone.html (local) → server/hub.js (local Vite plugin, or worker/index.js online) → zones.js
Kinect v2 ─► kinect-bridge/ (C#, Windows) ─WebSocket :8181─► src/hallway/ → engine.js (hallway.html only)
```

**The interface between the two systems is one list**: `lidar.touches`, confirmed touches on
the calibrated image as `{ id, x, y }`, x and y in 0..1 (left→right, top→bottom of the
particle canvas). `main.js` passes it to `touch.setLidar()` while the stage is `live`, and
`[]` otherwise. Keep it that way:

- `src/lidar/` never imports Three.js or anything from `src/wall/`.
- `src/wall/` never sees lidar millimetres, angles or calibration.
- `src/ops/` only reads `lidar` state and draws; it changes nothing.

## 3. Folder structure

| Path | Responsibility |
|---|---|
| `bridge/lidar.js` | RPLIDAR C1 serial protocol on `serialport` (loaded lazily). Port of TouchLidarTest's Python driver. |
| `bridge/server.js` | `GET /lidar/scan` and `/lidar/distance` (SSE), `GET/PUT /lidar/calibration` (`bridge/calibration.json`); `createBridge()` middleware, or standalone with `node bridge/server.js` |
| `bridge/distance.js` | The ESP32 distance sensor: one line per reading (cm) at 115200 baud, `serialport` loaded lazily. Found as the USB serial port that is not the lidar's CP2102N; `findPort()` skips it. |
| `bridge/fake.js` | The `--fake` wall: `fakeScene`, `fakeScan`, `roomRays`, `fakeDistance` |
| `server/lidarBridge.js` | Vite plugin: mounts the bridge, or proxies `/lidar` to a remote one (`LIDAR` env var) |
| `server/phoneServer.js`, `hub.js`, `zoneSessions.js` | Local phone server (shared with the Worker) |
| `src/lidar/detect.js` | Pure: geometry, background learning + healing, clustering, homography, calibrate, calibrator. Tuning in `DEFAULTS`. |
| `src/lidar/tracker.js` | Pure: confirmation, dropout hold, ids. Tuning in `TRACKER_DEFAULTS`. |
| `src/lidar/pipeline.js` | Pure: one revolution in, touches out |
| `src/lidar/lidar.js` | Browser: EventSource, reconnect, watchdog, settings load/save |
| `src/lidar/presence.js` | Browser: the distance sensor's stream → `near` (threshold `touch.inviteNear`) and `ok` |
| `src/ops/` | Operator screens and debug panel |
| `src/wall/` | Particle wall. `main.js` holds the application flow, keys and the frame order. |
| `src/wall/materials.js`, `links.js`, `words.js` | Pure (no Three.js): which material each hand shows, bridges, innovation words. Tested in `network.test.js`. |
| `src/wall/network.js` | Writes materials, links and words into the hand data texture, one column each (row layout in its header) |
| `src/wall/engine.js` | The particle wall without input or page: loads the library, builds zones, network, compositor and both particle systems; `frame()` renders into the current render target. Used by `main.js`, `src/portal/main.js` and `src/hallway/main.js`: change the system here, not in a page. The hallway passes its own hand-data writer (`network:`). |
| `src/portal/` | The LED portal page (`portal.html`): `model.js` the 3D tunnel (sizes `config.portal`, from aaw-virtual-demo), `main.js` the orbit view (mouse + touchpad wheel), the phones of its own room (`VITE_PORTAL_ROOM`) and the loop; it overrides a few config values before `createEngine()` (smaller materials, three places per LED wall, six materials at once: `config.portal`). Never touchable. |
| `src/hallway/`, `kinect-bridge/` | The hallway screen (`hallway.html`, [docs/hallway.md](docs/hallway.md)), a separate screen: people walking past (`tracking.js`: the Kinect v2 on Windows, the webcam + MediaPipe on macOS, the simulator) → `people.js` → `network.js` (its own hand data: a material where someone stands, a wake where someone walks) → `createEngine()`; `webgl.js` for GPUs without WebGPU; `sound.js`. `config.js` `applyHallway()` switches words and hidden names off for this page only. Only the hallway has a WebGL2 fallback (`webgl.js`); the wall and the portal stay WebGPU only. Nothing in `src/wall/` or `src/lidar/` imports it. |
| `src/wall/overlay.js` | HTML on top: phone zone tags and the call to touch's instruction (not in TD). The QR code is not on the wall: `scripts/qr-pdf.js` prints it. |
| `src/wall/compositor.js` | Render targets and the output chain; mirrors the TOP chain of `/project1/particle_field` |
| `src/shared/` | Config (also imported by Node), library CSV, phone API address, `watchdog.js` (watchdog layer 1: `frameDrawn()` every frame, `ready()` when the page shows what it should, `recover(reason)`) |
| `electron/launcher.js`, `electron/launcher/` | The launcher app (README §5b, DESIGN.md §8a): shows the three experiences and starts each as a **child process** running the unchanged `main.js --app=…`; one at a time; stop = `quit` on the child's stdin (forced after 6 s, `taskkill /t` on Windows); restarts after a crash (3 per minute), then an error. Its page: `launcher/index.html` + `launcher.js`, link `launcher/preload.cjs` (four requests, checked in the main process). `builder-launcher.cjs` builds it (`main: electron/launcher.js`). |
| `electron/` | Desktop apps (README §5a): `main.js` serves `dist/` + the bridge on 127.0.0.1, watchdog layers 2-3 (heartbeat, crash events, hidden replacement window swapped in on `ready`), `settings.json` + logs in the user folder; `preload.cjs` the page's only link; `builder-portal.cjs` / `builder-hallway.cjs` the other apps' build configs. One main process, three apps (`touchwallApp` in package.json, `--app=` in development); the hallway's extras (Kinect bridge, GPU fallbacks, camera, autoplay) only run with `MODE === 'hallway'`. |
| `worker/`, `wrangler.toml` | Cloudflare Worker for phones online (existing deployment) |
| `.github/workflows/` | `test.yml` (tests + build on every push), `pages.yml` (mouse-input demo on GitHub Pages from `main`), `release.yml` (desktop apps for macOS + Windows on a `v*` tag → GitHub Release) |
| `test/` | `node:test` tests |

## 4. Commands

```bash
npm install
npm start              # installation: build + preview on :4173, real lidar
npm run dev            # dev on :5173, real lidar
npm run dev:fake       # dev with the simulated wall (no hardware)
LIDAR=off npm run dev  # no bridge; open /?input=mouse
npm test               # node --test test/*.test.js
npm run build
node bridge/lidar.js               # hardware check
node bridge/distance.js            # ESP32 distance sensor check
node bridge/server.js --fake       # bridge alone on 127.0.0.1:8010
npm run app:wall -- --lidar=fake   # the desktop wall app (Electron), also app:portal, app:hallway
npm run dist:wall                  # its installer in release/, also dist:portal, dist:hallway
npm run app -- --lidar=fake --kinect=sim   # the launcher (all three), dev; dist:launcher its installer
```

"Done" means `npm test` and `npm run build` pass, the page runs with 0 console errors, and
with `npm run dev:fake` the flow reaches live (the fake hand calibrates itself on its corner
holds at 16–24 s of its loop) and the debug view (**D**) shows rings under the fake hands.
A change to `src/wall/` or `src/shared/` is also checked on `/hallway.html?kinect=sim` (a material
forms where a simulated person stands). If you could not do the browser or hardware check, say so.

## 5. Hard rules

1. **The particle shaders and simulation do not change for input work.** LiDAR touches enter
   through `touch.setLidar()` and the existing slot logic. The shaders follow the designer's
   `Particle_Web_Final.toe` (ported at the user's request; a newer TD file is ported the same
   way, not mixed by hand). Shader rules from ThreeToTouchDesigner still apply: WGSL is a
   line-by-line TD port, keep names, constants and hash salts (`hashU` in `materials.js`
   must give the same numbers as the shader); the main function stays first in each
   `.wgsl`; `MAX_TOUCHES` (8) and `MAX_ZONES` (6) must match the shader; keep the raw colour
   pipeline (no sRGB, no tone mapping). Where the port deliberately differs from TD, it is
   listed in DESIGN.md, *Differences from the TouchDesigner file*; add to that list when you
   add a difference.
2. **The bridge only reads the sensor** (and stores the calibration file). It is Node, inside
   the Vite process: it must never throw out of an event handler (unplug = an `error` event,
   always listened to), or it takes the page server down with it. Detection,
   tracking and calibration maths stay in `src/lidar/`, where they are testable.
3. **`detect.js`, `tracker.js`, `pipeline.js` stay pure**: no DOM, no `window`, no network,
   so the tests run in Node.
4. **Calibration lives in the raw lidar frame** (before rotate/mirror). Never store corners
   in rotated wall coordinates. `calibrate()` is also the validator for anything loaded:
   pass it the full `DEFAULTS` (`{ ...DEFAULTS, ...opts }`), because `minCornerGap` undefined
   silently disables the shape check.
5. **No touch may stay pressed.** Every loss path (bridge error, EventSource error, stall
   watchdog, leaving the live stage) must give the wall an empty list.
6. **Must work without hardware**: `--fake` stays functional and keeps its scripted phases
   (empty wall first, corner holds, multi-touch, lean, swipe). `test/pipeline.test.js`
   depends on their timing.
7. **Unattended restart**: with a saved calibration, setup → live needs no key press.
8. **Visitors see no technical information.** Operator UI lives in `src/ops/` and is hidden in
   live mode, except the discreet offline dot.
9. **Everything a phone sends is untrusted** (validated in `hub.js`, `worker/index.js`,
   `zoneSessions.js`). The bridge accepts only a JSON object ≤ 4 kB on `PUT /lidar/calibration`.
   Inside Vite it is reachable wherever Vite is (the venue network, as before through the
   proxy); standalone it listens on 127.0.0.1 unless `--host` says otherwise.
10. **Do not deploy the Worker or change Cloudflare** without explicit permission. It is
    shared with ThreeToTouchDesigner. No secrets in the repo.
11. **Ask before adding a dependency.** The bridge uses Node's standard library plus
    `serialport`, nothing else. Import `serialport` only inside `openLidar()`, so the fake
    wall, the tests and the Pages build never load the native add-on. The hallway's MediaPipe is
    not an npm dependency: its files are in `public/hallway/mediapipe/`, loaded only by the
    hallway page's webcam provider.
12. **The launcher wraps, it does not reach in.** `electron/launcher.js` starts `main.js` as
    it is; it never imports experience code into its own process. A launcher feature that needs
    a change in `main.js` is a change to the separate apps too: keep it behind `MODE` or the
    launcher's environment variable (`TOUCHWALL_LAUNCHER`), and check the separate apps still run.

## 6. Changing calibration or detection logic

- Tuning values live in `DEFAULTS` (`detect.js`) and `TRACKER_DEFAULTS` (`tracker.js`), each
  with a comment saying what it is in millimetres or revolutions and why. No magic numbers
  elsewhere.
- Every change gets an assertion in `test/detect.test.js` or `test/tracker.test.js`, and
  `test/pipeline.test.js` must still pass. Its diagnostics (tracking share, worst error in mm)
  are the numbers to compare before and after.
- Real-world cases the code must keep handling: ray spacing grows with distance (58 mm at
  4.6 m), single stray reflections, a hand hidden for a revolution, a body leaning on the
  wall, a reload while someone touches the wall (background healing), an object left
  against the wall (absorbing), touches on the image edge.
- Homography maths: `homography()` solves 8 unknowns with Gauss-Jordan; `project()` returns
  null past the horizon (`w <= 0`). Do not replace it with a library.

## 7. Coding conventions

- Tabs, single quotes, semicolons, lines under ~110 characters (as in ThreeToTouchDesigner).
- Modules export a factory `createX()` returning a small object; no classes, no globals;
  `main.js` wires everything.
- Comments explain **why**, in plain English. Section headers in `src/lidar`, `src/ops` and `bridge/`
  use `// ─── Name ───`.
- Units: millimetres and degrees in `src/lidar` and `bridge/`; metres in `src/wall`; 0..1
  between them.
- Per-frame code creates no GPU objects; the ops canvas is not drawn in live mode unless
  debug is on.
- Deliberate shortcuts are marked `ponytail:` with their limit and upgrade path.

## 8. Git

- Small commits, one logical change each, conventional messages (`feat(lidar):`, `fix(ops):`,
  `docs:` …) with a body that says why.
- Run `npm test` and `npm run build` before committing.
- No AI co-author or attribution lines.
- Never amend, rebase or force-push pushed commits. Never commit `node_modules/`, `dist/`,
  `.env.local`, `bridge/calibration.json`, `.claude/settings.local.json`, `release/`. Room codes
  are never built into a release (public): the desktop apps read them from `settings.json`. The committed `.env`
  holds only public addresses (phones online by default); secrets never go there.

## 9. Pitfalls

| Symptom | Cause |
|---|---|
| Calibration never captures a corner | The calibrator got raw detections instead of tracked ones, or two hands / a stray are on the wall. |
| Infinite recursion on stage change | `setStage()` must set `stage` before calling lidar methods: they call `onFrame()` → `advance()` synchronously. |
| EventSource stops reconnecting | An HTTP error (404 with `LIDAR=off`, 502 from a remote bridge's proxy) closes it for good; `lidar.js` reconnects when `readyState === CLOSED`. Keep that. |
| *Cannot lock port* in the setup screen | `serialport` opens the lidar exclusively: a second server or a serial monitor has it. During a Vite config restart this shows for up to 2 s, then the new bridge gets the port. |
| Pipeline test fails after touching `bridge/fake.js` | The jitter and stray pattern come from `hash()`; other patterns expose the known ghost-touch edge case (README §11). Fix the tracker, not the pattern. |
| Page reloads during an event | `npm run dev` watches files. Use `npm start`. |
| Touches offset after changing `?fit=` | Normalised touches are relative to the **canvas**; the calibration targets are drawn on the canvas too. Recalibrate if the image area changed. |
| Particles do not react but the debug view shows touches | Touch panel: **Use LiDAR** is off, or the stage is not `live`. |
| Phones steer the wrong product or category | `public/photos/photos.csv` changed but AAW_QR_Site's `src/data/wall-ids.json` was not regenerated (`npm run import-wall-ids` there, then push it). |
| A compute pipeline is "invalid" with no useful message | Compile the generated WGSL yourself: `device.createShaderModule({ code })` + `getCompilationInfo()`. Typical: a WGSL reserved word as a name (`from`, `target`, …), or `textureSample` after a branch (sample everything first). |
| Material, name or word upside down | Cut-outs and text arrays are stored bottom row first (v up); render targets have v = 0 at the top: `wallTex()` / `densityAt()` in `sim.wgsl` flip it. |
| Materials or words do nothing, web does | *Material Reveal* / *Innovation* off in the panel (the reveal's compute is skipped entirely). |
| A touch on a colour gives a material of another colour | `matchPid()` compares `colors.csv` with `webColour()`, which mirrors `makeForm()`, `formPid()` and `photoCol()` of `particles.wgsl` on 64 px thumbnails: change those shader functions and the mirror together. `words.js` uses `webForm()` too (ambient words timed to the clouds). |
| WGSL / colour / phone pitfalls | See the table in ThreeToTouchDesigner's AGENTS.md §10; all still apply. |

Debug handles on `window.wall`: `stage`, `lidar` (`status`, `frame`, `touches`, `corners`),
`stats`, `renderer`, `particles`, `reveal`, `zones`, `compositor` (its
`renderPipeline`), `time`.
