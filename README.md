# TouchWall

A wall you can touch. **400 000 particles** form drifting clouds of building-material photos
(the A@W Materiaalmuur). A **LiDAR** at the top of the wall feels where visitors put their
hands, and the material under each hand gathers into a sharp product shape, then dissolves
again when they let go. Visitors can also pick a category on their **phone** via a QR code.

**Online demo:** https://ianbakeland.com/TouchWall/ (WebGPU browser needed). A web page cannot
reach a LiDAR, so the demo uses the mouse or a finger on the screen instead; the real
installation runs locally (§5).

This project combines two earlier prototypes into one installation:

| Source | What came from it |
|---|---|
| [ThreeToTouchDesigner](https://github.com/IanBakeland/ThreeToTouchDesigner) | The WebGPU particle wall (a port of a TouchDesigner project), photo library, phone zones, QR code, Cloudflare Worker |
| [TouchLidarTest](https://github.com/IanBakeland/TouchLidarTest) | The RPLIDAR C1 driver and bridge, touch detection, four-corner calibration |

![The live wall](docs/live.jpg)

---

## 1. How it works

```
RPLIDAR C1 ──USB──► bridge/server.py ──SSE /lidar/scan──► src/lidar/   ──{x,y} 0..1──► src/wall/touch.js ──► GPU particles
(10 turns/s)        Python, reads only     (via the Vite     detect → track          normalised touches     slots, fades       particles.wgsl
                                           proxy)            → calibrate                                                        (unchanged)
Phones ──► phone page ──► phone server (local Vite plugin, or the Cloudflare Worker) ──SSE──► src/wall/zones.js ──► same shader
```

1. **Read the laser.** The lidar spins 10 times a second and measures ~500 distances per turn.
   `bridge/lidar.py` reads them over USB. `bridge/server.py` streams each turn to the page.
2. **Find the hands** (`src/lidar/detect.js`). For 2 s after start the page remembers the empty
   wall, as the nearest distance per degree. After that, anything at least 6 cm nearer is
   new. Nearby points are grouped, and each group the size of a hand is a touch. Wider groups
   (someone leaning on the wall, a bag) are ignored.
3. **Keep them steady** (`src/lidar/tracker.js`). A touch only counts once it was seen on two
   turns in a row, so stray reflections never move particles. A touch that disappears for one
   or two turns is held, so it does not flicker.
4. **Map them onto the image** (four-corner calibration). The operator touches four targets
   on the projected image once. From those four lidar positions a *homography* (a 3 × 3
   perspective matrix) maps every later touch from lidar millimetres onto the image as
   0..1 across and down. It corrects position, scale, rotation and projector keystone in one
   step. Touches outside the image are dropped.
5. **Move the particles** (`src/wall/touch.js`). The normalised touches become wall metres and
   go through the original TouchDesigner touch logic: each one gets a slot that fades in over
   1.2 s, follows the hand with a 0.25 s delay and fades out over 2.5 s. The GPU shader pulls
   the material under each slot into a product shape. The shader did not change at all.

The LiDAR side only ever hands over `[{ id, x, y }]` in 0..1. It never touches Three.js, and
the particle wall never sees lidar millimetres. Either side can be tested or replaced on
its own.

### Application flow

| Stage | What happens | Moves on when |
|---|---|---|
| **Setup** | Connects to the bridge, checks the sensor (port, Hz, points), learns the empty wall, loads the photos. A checklist shows each step. | Sensor OK and wall learnt. With a saved calibration it goes **straight to Live**; otherwise to Calibrate. |
| **Calibrate** | Four targets on the image. Hold a flat hand on the blue one until its ring fills, lift, next one, clockwise from top left. | All four corners captured and they form a usable shape. |
| **Verify** | The calibrated image with a grid. A ring with coordinates appears under every hand; touches outside the image are counted in red. | The operator presses **Enter**. |
| **Live** | The particle wall. Operator screens fade out; nothing technical is shown to visitors. | — |

A restart (power cut, crash, reboot) needs no operator: the calibration is saved, so the wall
learns the empty room for 2 s and goes live.

---

## 2. Technology stack

| Layer | Technology | Why |
|---|---|---|
| LiDAR | Slamtec **RPLIDAR C1** (Waveshare kit, CP2102N USB–serial) | 360° 2D laser, ~10 Hz, ~500 points per turn, 0.05–12 m. One sensor covers a 7 × 3 m wall from the top centre. |
| Bridge | **Python 3 standard library** (`termios`, `select`, `http.server`, `threading`) | Browsers cannot open a serial port reliably, and Node needs a native add-on for it. Python's stdlib can, with zero installs. |
| Transport | **Server-Sent Events** through the Vite proxy (`/lidar/*`) | One-way, 10 Hz, ~6 kB per message; works over plain HTTP, the browser has it built in, same origin so no CORS. |
| Touch processing | Plain **JavaScript** modules (`src/lidar/`) | Pure functions, so the full pipeline is unit-tested in Node and replayed against a simulated wall. Costs ~0.01 ms per revolution, so it runs on the main thread. |
| Rendering | **Three.js 0.187 WebGPU** (`WebGPURenderer`, TSL, WGSL compute) | 400 000 particles simulated on the GPU in one compute pass, ported line by line from TouchDesigner. |
| App / server | **Vite 8** | Serves the page, hosts the local phone server and starts the LiDAR bridge, all from one command. |
| UI | lil-gui (parameter panel), 2D canvas (operator screens), uqr (QR code) | Small, already used by the particle wall. |
| Phones online | **Cloudflare Worker** + Durable Object (existing deployment) | One shared state per wall, free plan; see §8. |
| Tests | `node:test`, Python `assert` | No test framework to install. |

No new dependencies were added to the particle wall: `three`, `lil-gui`, `uqr`, `vite` and
`wrangler` are the same versions as in ThreeToTouchDesigner.

---

## 3. Hardware

- **RPLIDAR C1** with the **USB-A to USB-C cable** that came with it. A USB-C to USB-C
  cable gives the board no power on a Mac (no LED, no `/dev` device). Use a USB-A port or
  adapter. The driver (Silicon Labs CP210x) is built into macOS; the lidar appears as
  `/dev/cu.usbserial-*` (Linux: `/dev/ttyUSB*`).
- **Mounting:** top centre of the wall, base flat against the wall, top facing the room,
  triangle pointing down to the floor. The scan plane then lies a finger's width in front
  of the wall surface.

  ![How the lidar hangs on the wall](docs/mounting.svg)

- **Wall size:** designed for about **7 × 3 m**. The far bottom corners are then ~4.6 m
  from the lidar, where neighbouring rays are ~58 mm apart, so a palm catches only 1–2
  rays. The detector allows for that (see §11).
- **Computer:** macOS or Linux with Python 3.9+, Node 20.19+ / 22.12+, and a browser with
  WebGPU (Chrome or Edge; Safari 26). The projector or LED wall shows the browser full screen.
- **Check the sensor on its own:** `python3 bridge/lidar.py` prints port, model, firmware,
  health and the scan rate of 20 turns.

---

## 4. Install

```bash
git clone https://github.com/IanBakeland/TouchWall.git
cd TouchWall
npm install
```

Nothing to install for Python. Phones join over the internet out of the box (§8).

---

## 5. Run

```bash
npm start            # the installation: builds, then serves on http://localhost:4173
npm run dev          # development with hot reload on http://localhost:5173
npm run dev:fake     # development without hardware: a simulated wall with visitors
```

Each command also starts the LiDAR bridge (`bridge/server.py`) and restarts it if it ever
exits. Open the address in Chrome on the wall computer and press **F** for full screen.

**Use `npm start` at the event.** The dev server reloads the page whenever a file in the
folder changes (even Finder touching it). The built version does not.

The `LIDAR` environment variable picks the source:

| `LIDAR=` | |
|---|---|
| *(unset)* | real lidar, serial port found automatically |
| `fake` | simulated 7 × 3 m wall with a scripted 48 s visitor loop (§9) |
| `/dev/cu.usbserial-110` | real lidar on this port |
| `http://192.168.1.20:8010` | a bridge already running on another computer (proxy only) |
| `off` | no bridge, e.g. with `?input=mouse` |

URL options: `?input=mouse` (no LiDAR, mouse is the input, for development; the default in a
build with `VITE_INPUT=mouse`, like the online demo), `?input=lidar` (force LiDAR mode), `?debug`
(start with the debug view), plus the particle wall's own `?fit=wall`, `?points=`, `?t=`,
`?room=`.

### Operator keys

| Key | Action |
|---|---|
| **C** | Calibrate (again) |
| **V** | Verify the calibration |
| **Enter** | Verify → start the wall |
| **Esc** | Calibrate → back to the wall, keeping the previous calibration |
| **B** | Relearn the empty wall (keep the wall clear for 2 s) |
| **← / →** | Rotate the scan view by 1° (Shift: 10°) |
| **M** | Mirror left/right (lidar mounted the other way round) |
| **D** | Debug view: rings under touches, scan view and a stats panel, also over the live wall |
| **H** | Particle parameter panel |
| **F** / **U** / **T** | Full screen / hide QR panel and zone tags / test touch |

---

## 6. Calibrating the wall

1. Start the wall (`npm start`), full screen on the projector. Keep the wall clear for 2 s
   while the setup screen says *learning*.
2. Without a saved calibration the four targets appear by themselves; otherwise press **C**.
3. Put a **flat hand** on the blue target and hold still until its ring is full (~0.8 s).
   Take the hand off the wall. Repeat for the other three, clockwise from the top left.
   Only one hand may be on the wall; a moving hand is not captured.
4. If the four points do not form a usable shape (wrong order, the same spot twice), the
   screen says so and starts again at target 1.
5. The **Verify** screen follows: touch the wall in many places, especially the edges and
   corners. The blue ring must sit under your hand. A red "outside" count means a touch
   landed outside the calibrated image.
6. Press **Enter**. The setup fades into the particle wall.

![Calibration targets](docs/calibrate.png)
![Verification screen](docs/verify.png)

The calibration is saved in `bridge/calibration.json` (and in the browser), so restarts reuse
it. Calibrate again whenever the projector or the lidar moves. Rotate and mirror can be changed
afterwards without breaking it: the corners are stored in the lidar's own frame.

**Why calibrate by touch** instead of measuring: the lidar measures the corners itself,
including its own small offsets (the centre of a touch sits slightly inside the hand). Those
errors become part of the calibration instead of a shifted touch.

---

## 7. Testing the touch interaction

- **On the wall:** press **V** for the verification screen, or **D** for the debug view on
  top of the live particles. The panel lists every touch with its image coordinates,
  number of points, width and whether it is held or outside.
  ![Debug view](docs/debug.jpg)
- **Without hardware:** `npm run dev:fake`. The fake wall plays one 48 s loop: empty wall,
  one hand drawing a figure eight, the four calibration corners (it calibrates itself while
  the targets are shown), three hands with dropouts, someone leaning on the wall, and a
  fast swipe, plus one stray reflection every turn.
- **Automated:** `npm test` (§9).

---

## 8. QR code and Cloudflare

The phone part is the same code as in ThreeToTouchDesigner (`server/hub.js`, `zoneSessions.js`,
`worker/index.js`, `src/phone/`). It runs independently of the LiDAR: if the phone server is
gone, the wall keeps running without zones, and the other way round.

- **Online (default):** the committed `.env` points the wall at the **existing** Worker
  `aw-materiaalmuur-phones` (`VITE_PHONE_SERVER`), and the QR code opens TouchWall's online
  phone page (`VITE_PHONE_PAGE`, `https://ianbakeland.com/TouchWall/phone.html`), which talks
  to the same Worker. Phones on any Wi-Fi or on 4G / 5G can join; the wall computer needs
  internet for this. Each wall gets a random room code (kept in the browser) inside the QR
  code, so only people who see the wall can steer it.
- **Local only (no internet at the venue):** create `.env.local` with empty
  `VITE_PHONE_SERVER=` and `VITE_PHONE_PAGE=` lines and restart `npm start`. The Vite server
  then runs the phone server itself and the QR code holds the computer's Wi-Fi address;
  phones must be on the same network.

**Online demo (GitHub Pages):** `.github/workflows/pages.yml` builds the wall with
`VITE_INPUT=mouse` and the same Worker address on every push to `main` and publishes it at
https://ianbakeland.com/TouchWall/ (GitHub serves project pages under the account's custom
domain). There the wall is online itself, so the QR code opens the demo's own `phone.html`,
which talks to the same Worker.

**Nothing was redeployed on Cloudflare** for TouchWall. `wrangler.toml` is kept so `npx wrangler deploy`
would update the same Worker, but only do that if `worker/`, `server/hub.js`,
`server/zoneSessions.js` or the photo CSV files change. Then it serves ThreeToTouchDesigner
too. There are no secrets in this repository; the two addresses in `.env` are public
(they are in the published JavaScript anyway). Anything private goes in `.env.local`, which
is not committed.

Why `VITE_PHONE_PAGE` was needed: the old online mode assumed the wall itself was on
GitHub Pages and put `phone.html` next to it. TouchWall runs on the wall computer, so that
address would be `localhost`, which phones cannot open.

---

## 9. Tests

```bash
npm test             # all Node and Python tests
```

| Test | What it checks |
|---|---|
| `test/detect.test.js` | Polar → wall maths, rotate/mirror, background learning, clustering (distance-aware join, single far points, wide blobs ignored), self-healing background, homography, corner validation, the calibrator, inside/outside and edge tolerance |
| `test/tracker.test.js` | Confirmation, stray rejection, dropout hold, fast swipes, stable ids |
| `test/pipeline.test.js` | **The fake wall's whole visitor script**, 480 revolutions, through the real pipeline |
| `test/touch.test.js` | Touch slots: fades, matching, multi-touch, LiDAR coordinates → wall metres, release |
| `test/test_lidar.py`, `test/test_bridge.py` | Lidar packet decoding; fake ray casting and scenes |
| `test/hub.test.js`, `zoneSessions.test.js`, `csv.test.js` | Phone server (from ThreeToTouchDesigner) |

**Measured** (MacBook, Apple silicon):

- Pipeline replay: no stray reflection ever became a touch; one hand and three hands are
  tracked 100 % of the time; calibration on the fake corners succeeds; worst position
  error **46 mm (0.8 % of the image)**; the leaning visitor never became a touch; the 7 m/s
  swipe stayed one touch 94 % of the time.
- LiDAR processing per revolution: median **0.012 ms**, worst 0.3 ms. That is nothing next
  to a 16.7 ms frame.
- GPU per frame at 1920 × 1080 with 400 000 particles: **3.7 ms**.
- 3-minute soak test on `npm start` with live fake touches: JS heap flat at ~250 MB, no
  reloads, no console errors.
- Browser checks with the fake LiDAR: the full flow setup → calibrate → verify → live; restart
  with a saved calibration goes straight to live; killing the bridge releases all touches
  at once and it is back within ~3 s; a frozen sensor is detected after 1 s, the offline dot
  appears after 5 s, and everything recovers; a phone choice forms its zone with a tag.

**Not yet tested:** the real RPLIDAR C1 on a real 7 × 3 m wall with a projector. The
driver itself is unchanged and was verified on hardware in TouchLidarTest, but detection
thresholds may need tuning on site (§11).

---

## 10. Project structure

```
bridge/            Python LiDAR bridge (stdlib only)
  lidar.py           RPLIDAR C1 serial protocol
  server.py          /lidar/scan SSE, /lidar/calibration, --fake wall
src/
  lidar/             LiDAR input: pure processing + browser connection
    detect.js          background, clusters, wall geometry, homography, calibrator
    tracker.js         confirmation, dropout hold, ids
    pipeline.js        detect → track → calibrate → normalised touches
    lidar.js           bridge connection, reconnects, watchdog, saved calibration
  ops/               operator screens (setup, calibrate, verify, debug)
  wall/              the particle wall (from ThreeToTouchDesigner) + LiDAR flow in main.js
    shaders/           WGSL: particles, folds, sprites, grade, noise
  shared/            config, photo library, phone API address (wall, phone page, servers)
  phone/             the phone page
server/            Vite plugins: phone server (+ hub.js, zoneSessions.js), LiDAR bridge starter
worker/            Cloudflare Worker for phones online (existing deployment)
public/photos/     213 product photos + photos.csv + groups.csv
test/              Node and Python tests
docs/              screenshots, mounting diagram
```

---

## 11. Troubleshooting and known limitations

| Symptom | Cause / fix |
|---|---|
| Setup says *no lidar found* | Not plugged in, or a USB-C to USB-C cable (no power). Use the USB-A cable. `python3 bridge/lidar.py` checks it on its own. |
| *No connection to the LiDAR bridge* | `python3` missing, or port 8010 taken by another bridge (stop it, or use `LIDAR=http://…`). The terminal shows `[lidar]` messages. |
| *The LiDAR stopped sending data* | USB hiccup or the motor stalled; the bridge retries every 2 s. Unplug and replug if it stays. |
| Phantom touch in one spot | Something new stands against the wall. It becomes background by itself after 60 s, or press **B** with the wall clear. |
| A spot does not react | The background was learnt with a hand there. It heals by itself after 5 s of the spot being clear, or press **B**. |
| Touches land beside the hand | The projector or lidar moved: press **C** and calibrate again, then check with **V**. |
| Touches at the far bottom corners drop out | Rays are ~58 mm apart there. Lower `singleFrom` or raise `joinPerM` in `DEFAULTS` (`src/lidar/detect.js`) and watch the debug view. |
| Black page, "no WebGPU" | Use a recent Chrome or Edge. |
| Page reloads by itself | Running `npm run dev` while files change. Use `npm start` at the event. |
| QR code missing | No phone server reachable (see §8). The wall works without it. |

**Physical limits** (from the LiDAR's single scan plane):

- **Hovering** a few centimetres in front of the wall counts as a touch: the scan plane is
  about a finger's width from the wall.
- **Occlusion:** two hands on the same ray from the lidar hide each other. The tracker holds
  the hidden touch for 0.2 s, after that it is released.
- **Body near the wall:** a visitor leaning on the wall or brushing it with a coat is
  ignored when wider than 35 cm (`maxWidth`), but an arm or a bag of hand size counts as
  a touch.
- The calibration assumes the lidar and projector stay put.
- Up to **8 simultaneous touches** reach the particles (`MAX_TOUCHES` in the shader); extra
  touches are ignored.

**Deliberate simplifications** (marked `ponytail:` in the code): clustering is O(n²), fine
for a few dozen foreground points; the tracker matches greedily, fine for hands that are
not on top of each other.

**Not in this project:** the integration brief mentioned sound / spatial audio, material
information cards and a "collective memory" behaviour. **None of these exist in either
source project**, so they were not invented here. The material names appear on the zone
tags of phone zones and on the phone page.

---

## 12. More documentation

- [AGENTS.md](AGENTS.md): architecture rules and constraints for AI coding agents and developers.
- [DESIGN.md](DESIGN.md): visual identity, colours, operator and public interface, interaction design.

## Credits

Particle wall: a port of the TouchDesigner project `AW_materiaalmuur.9.toe` (see
ThreeToTouchDesigner). Photos: Architect@Work exhibitors. LiDAR: Slamtec RPLIDAR C1.
