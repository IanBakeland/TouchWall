# Architect@Work Experience

Three interactive experiences for ARCHITECT@WORK, built on one particle wall of building-material
photos (the A@W Materiaalmuur), together in one desktop app for macOS and Windows (§5b): the
**TouchWall**, the **LED portal** and the **hallway screen**. This repository was called *TouchWall*
until the portal and the hallway joined it; the touch wall keeps that name.

**The TouchWall** (`index.html`): a wall you can touch. **400 000 particles** form drifting clouds of building-material photos
(the A@W Materiaalmuur). A **LiDAR** at the top of the wall feels where visitors put their
hands, and the material under each hand gathers into a sharp product shape, then dissolves
again when they let go. Visitors can also pick a category on their **phone** via a QR code.
When someone walks up to the wall, an **ESP32 distance sensor** notices them and the wall asks
to touch it: the web tears open and **"TOUCH & EXPLORE"** appears inside (§1,
*The prompt for visitors*).

**The LED portal** (`portal.html`, §8a): the same particle wall on the two LED walls of the
walk-through portal, as a 3D model you can explore with the mouse or a touchpad. The portal is
shown virtually, because we do not have the means to build the real one. It is not
touchable; its own printed QR code lets phones choose its materials.

**The hallway screen** (`hallway.html`, [docs/hallway.md](docs/hallway.md)): the same particle
wall for a hallway, steered by people walking past (a Kinect v2, or a webcam to test): walking
leaves a wake, standing still forms a material. From WindowsKinectProjects' WallDemoKinect.

**Online demo:** https://ianbakeland.com/ArchitectAtWork-Experience/ (WebGPU browser needed). A web page cannot
reach a LiDAR, so the demo uses the mouse or a finger on the screen instead; the real
installation runs locally (§5), or as the **desktop app Architect@Work Experience** for macOS and Windows (§5b).

This project combines two earlier prototypes into one installation:

| Source | What came from it |
|---|---|
| [ThreeToTouchDesigner](https://github.com/IanBakeland/ThreeToTouchDesigner) | The WebGPU particle wall (a port of a TouchDesigner project), photo library, phone zones, QR code, Cloudflare Worker |
| [TouchLidarTest](https://github.com/IanBakeland/TouchLidarTest) | The RPLIDAR C1 driver and bridge (Python there, ported to Node here), touch detection, four-corner calibration |

![The live wall](docs/live.jpg)

---

## 1. How it works

```
RPLIDAR C1 ──USB──► bridge/server.js ──SSE /lidar/scan──► src/lidar/   ──{x,y} 0..1──► src/wall/touch.js ──► GPU particles
(10 turns/s)        Node, reads only       (served by the    detect → track          normalised touches     slots, fades       web + materials
                    (inside Vite)          Vite server)      → calibrate                                                        + words (TD)  
Phones ──► visitor site (or phone.html) ──► phone server (local Vite plugin, or the Cloudflare Worker) ──SSE──► src/wall/zones.js ──► same shader
```

1. **Read the laser.** The lidar spins 10 times a second and measures ~500 distances per turn.
   `bridge/lidar.js` reads them over USB. `bridge/server.js`, running inside the Vite server,
   streams each turn to the page.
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
   1.2 s, follows the hand with a 0.25 s delay and fades out over 2.5 s.
6. **Answer the hand** (the particle system of `Particle_Web_Final.toe`, see *The particle
   system* below). Each touch gets a material in the colour it touched: its particles leave
   the web and form the cut-out product; its name fades in above it and related innovation
   words glide in from the edges; two hands close together are joined by a bright bridge of particles. One tap
   is enough: the material stays 7 s after the hand lifts (*Stay After Touch*), then
   everything flows back into the web. A touch right next to someone else's material forms no
   second one on top of it (*Min Gap*) until that one has 2 s left (*Take Over Last*).

The LiDAR side only ever hands over `[{ id, x, y }]` in 0..1. It never touches Three.js, and
the particle wall never sees lidar millimetres. Either side can be tested or replaced on
its own.

### The particle system

A port of `/project1/particle_field` in the designer's TouchDesigner file
`Particle_Web_Final.toe`. Two particle systems share one physics model (spring to a target,
curl-noise flow, repulsion from dense areas, a wake behind moving hands):

| System | Particles | What it shows | Files |
|---|---|---|---|
| **Web** | 400 000 | The calm field of product photos, folds and filaments; filaments flow out of every hand and form the bridges between hands | `particles.js`, `shaders/particles.wgsl` |
| **Material reveal** | 480 000 | Per held hand: the cut-out of one product streaming in from the web, shaded with volume from its depth map, anchored where it formed; now and then part of it spells the product's name | `reveal.js`, `shaders/reveal.wgsl` |
| **Innovation words** | (text on the GPU) | Lowercase names gliding along slow curves from edge to edge: a held material's own name fades in above it, its related innovations enter one by one; with nobody at the wall up to three names drift through, each timed to the web cloud that is about to show it | `words.js`, `shaders/words.wgsl` |

Which material, which words and which bridges is decided on the CPU each frame
(`materials.js`, `words.js`, `links.js`) and sent to the GPU as one small float texture
(`network.js`). `compositor.js` draws the words, lays the material layer over the words and
the web with a dark backing behind each material, then the name halo and bloom. A touch
gets the product whose own colour (`colors.csv`) is closest to the colour you see where it
lands (see DESIGN.md §12). A hand
that lands on a floating word gets a material of that innovation. A product picked on a phone forms exactly that product
at the phone's zone, as if a hand touched there, with its name above it (no zone tag). It stays as long as the visitor keeps that product's
page open on the phone; going back, to the map or anywhere else clears it, and it flows back
like a hand letting go (*Product Hold* in the panel's *Phone Zones* can set a time limit
instead; 0 = no limit). When all six zones are taken, a new product pick gets the zone that
has been taken the longest (that phone sees its place expire): the newest visitor goes first. It forms as calmly as a touch: the energy wave of a phone pick only
stays for a subcategory (*Product Energy*). Touches and phones share 4 material slots; a hand that moves on leaves its material
behind and forms a new one. While the product is open, **tilting the phone turns it a little on the wall**, in 3D around
its own centre: measured from how the phone was held when the product opened, 30° on the phone is the full
*Phone Tilt* (panel, *Material Reveal*, default 20°). The phone sends its tilt (`api/tilt`, -100..100) only when it
changed and at most 4 times a second, because every message is a request to the Worker; the wall smooths it.
iPhones ask the visitor for permission on their first tap.

The panel (**H**) has the TD controls under *Physics*, *Material Reveal*, *Connect*,
*Innovation* and *Colour → Bloom*. Where this port differs from the TouchDesigner file,
see DESIGN.md, *Differences from the TouchDesigner file*.

### Application flow

| Stage | What happens | Moves on when |
|---|---|---|
| **Setup** | Connects to the bridge, checks the sensor (port, Hz, points), learns the empty wall, loads the photos. A checklist shows each step. | Sensor OK and wall learnt. With a saved calibration it goes **straight to Live**; otherwise to Calibrate. |
| **Calibrate** | Four targets on the image. Hold a flat hand on the blue one until its ring fills, lift, next one, clockwise from top left. | All four corners captured and they form a usable shape. |
| **Verify** | The calibrated image with a grid. A ring with coordinates appears under every hand; touches outside the image are counted in red. | The operator presses **Enter**. |
| **Live** | The particle wall. Operator screens fade out; nothing technical is shown to visitors. | — |

A restart (power cut, crash, reboot) needs no operator: the calibration is saved, so the wall
learns the empty room for 2 s and goes live.

### The prompt for visitors: the web opens

People walking past do not know the wall reacts to touch, so the wall asks them. An **ESP32
with an ultrasonic distance sensor** stands by the wall, facing the room, plugged into the wall
computer by USB. When someone **arrives** (closer than 150 cm, or the ESP32's own
`PRESENCE:1`), the web in front of the sensor **tears open** into a ragged hole for **5 s**, and
**"TOUCH & EXPLORE"** appears inside it in Helvetica capitals, set apart from the innovation
words (it breathes slowly where they only drift, and they fade while they pass through the
hole). A material shown there moves aside with the particles and comes back afterwards. Then
the hole closes again at the particles' own speed. It comes once per arrival; a real touch
closes it at once. Without a sensor (unplugged, or the mouse demo) there is no prompt.

The ESP32 sketch (`esp32/touchwall_distance/`, open it in the Arduino IDE) prints one line per
reading over USB at 115 200 baud: the distance in cm
(`0` = no echo), and `BUTTON` when its button is pressed (ignored). Indi's presence firmware
works too: it prints `PRESENCE:1` / `PRESENCE:0` and decides itself who is near, so then
*Invite Near* does not apply. `bridge/distance.js` reads it
and finds it by itself: the USB serial port that is not the lidar's CP2102N. An ESP32 board with a
CP210x chip looks the same as the lidar; name its port then (`SENSOR=/dev/cu.…`, §5, or `sensor`
in the app's `settings.json`, §5a). Hardware check: `node bridge/distance.js`.

`src/lidar/presence.js` → `src/wall/invite.js` (when, where, how open) → `engine.js`: the hole
is the `open` uniform of `particles.wgsl`, which pushes the particles' targets out of it (so the
springs open and close it), and the instruction is HTML on top (`overlay.js`): Helvetica capitals.
In the **H** panel under Touch: *Invite Near (cm)* with the live *Sensor* reading next to it to
set it on site, *Invite Open (s)*, *Invite Position (sensor)* (one
ultrasonic sensor cannot tell where along the wall someone stands, so the hole opens where the
sensor hangs: 0 = left edge, 1 = right) and *Invite Radius (m)*; defaults in `shared/config.js`
(`touch.invite*`), where `inviteText` holds the instruction (read at start).

---

## 2. Technology stack

| Layer | Technology | Why |
|---|---|---|
| LiDAR | Slamtec **RPLIDAR C1** (Waveshare kit, CP2102N USB–serial) | 360° 2D laser, ~10 Hz, ~500 points per turn, 0.05–12 m. One sensor covers a 7 × 3 m wall from the top centre. |
| Bridge | **Node.js** + **serialport 13** | Reads the sensor in the same Node process that already serves the page, so the whole installation is one language and one process. Chosen on the advice of our teacher; see *Why the bridge is Node.js* below. |
| Transport | **Server-Sent Events** from the Vite server itself (`/lidar/*`) | One-way, 10 Hz, ~6 kB per message; works over plain HTTP, the browser has it built in, same origin so no CORS. |
| Touch processing | Plain **JavaScript** modules (`src/lidar/`) | Pure functions, so the full pipeline is unit-tested in Node and replayed against a simulated wall. Costs ~0.01 ms per revolution, so it runs on the main thread. |
| Rendering | **Three.js 0.187 WebGPU** (`WebGPURenderer`, TSL, WGSL compute) | 400 000 particles simulated on the GPU in one compute pass, ported line by line from TouchDesigner. |
| App / server | **Vite 8** | Serves the page, hosts the local phone server and runs the LiDAR bridge, all from one command. |
| Desktop apps | **Electron 45** + **electron-builder 26** | The wall and the portal as installable apps for macOS and Windows, with a three-layer watchdog that restarts a frozen or crashed page without a blank screen (§5a). Electron 45 is a current Chromium, so WebGPU is on. |
| UI | lil-gui (parameter panel), 2D canvas (operator screens), uqr (QR code) | Small, already used by the particle wall. |
| Phones online | **Cloudflare Worker** + Durable Object (existing deployment) | One shared state per wall, free plan; see §8. |
| Tests | `node:test` | Built into Node: no test framework to install. |

The particle wall's dependencies (`three`, `lil-gui`, `uqr`, `vite`, `wrangler`) are the same
versions as in ThreeToTouchDesigner. Added: `serialport` for the bridge, and `electron` +
`electron-builder` for the desktop apps (§5a). `serialport` is the only run-time dependency of the
apps: everything the page needs is bundled by Vite into `dist/`.

### Why the bridge is Node.js

A web page cannot open a USB serial port on its own, so something has to sit between the
lidar and the page. The first version (from TouchLidarTest) was a small **Python** script:
Python's standard library can talk to a serial port with no installs, and Node cannot do that
without a package.

We moved the bridge to **Node.js on the advice of Pieter-Jan, our teacher**. The rest of the
project already runs on Node (Vite, the phone server, the tests), so:

- the wall computer needs **one runtime** instead of two (no Python install to check),
- the bridge runs **inside the Vite server** instead of as a second process, which removed
  the child process, port 8010, the proxy, the restart loop and the "orphan bridge holding
  the port" problem,
- everything is **one language**, and the fake wall and driver are tested with the same
  `node:test` as the rest.

Alternatives we looked at:

| Option | Why not |
|---|---|
| Keep Python | Worked and was tested on the sensor, but meant two runtimes and two processes. |
| **Web Serial** in the browser (Chrome/Edge) | No bridge at all, but Chromium only, the port must be picked by hand once, and a page reload or crash drops the sensor. |
| **Node + serialport** (chosen) | One native dependency (`serialport`, with prebuilt binaries for macOS, Linux and Windows), loaded only when a real lidar is used. |

The cost: `serialport` contains native code. If it ever fails to load, the bridge reports the
error on the setup screen and the fake wall (`npm run dev:fake`) still works, because it never
loads `serialport`.

One day after the switch the wall stopped seeing the bottom of the image and we went back to
Python for a while. The cause turned out to be the lidar, tilted about 1° by its cable (§11),
not Node: comparing the scan with the previous day's calibration showed the laser now hit the
wall before the place where it had seen a hand the day before. Lesson: compare with a
known-good measurement before blaming the code.

The Python version is still in the Git history (last at commit `ecd5d2c`) as the reference the
Node driver was ported from, line by line.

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
- **Computer:** macOS or Linux with Node 20.19+ / 22.12+, and a browser with
  WebGPU (Chrome or Edge; Safari 26). The projector or LED wall shows the browser full screen.
- **Check the sensor on its own:** `node bridge/lidar.js` prints port, model, firmware,
  health and the scan rate of 20 turns.

---

## 4. Install

```bash
git clone https://github.com/IanBakeland/ArchitectAtWork-Experience.git
cd TouchWall
npm install
```

`npm install` also installs `serialport` with a prebuilt binary for your computer; nothing
else to install. Phones join over the internet out of the box (§8).

---

## 5. Run

```bash
npm start            # the installation: builds, then serves on http://localhost:4173
npm run dev          # development with hot reload on http://localhost:5173
npm run dev:fake     # development without hardware: a simulated wall with visitors
```

Each command also runs the LiDAR bridge (`bridge/server.js`) inside the same server; it keeps
looking for the lidar every 2 s, so plugging it in later or replugging it just works. Open the address in Chrome on the wall computer and press **F** for full screen.

**Use `npm start` at the event.** The dev server reloads the page whenever a file in the
folder changes (even Finder touching it). The built version does not.

The `LIDAR` environment variable picks the source:

| `LIDAR=` | |
|---|---|
| *(unset)* | real lidar, serial port found automatically |
| `fake` | simulated 7 × 3 m wall with a scripted 48 s visitor loop (§9) |
| `/dev/cu.usbserial-110` | real lidar on this port |
| `http://192.168.1.20:8010` | a bridge already running on another computer (`node bridge/server.js --host 0.0.0.0`): proxy only |
| `off` | no bridge, e.g. with `?input=mouse` |

`SENSOR=` does the same for the ESP32 distance sensor (§1): unset = found automatically, a port
(`/dev/cu.usbmodem101`), or `off`. With `LIDAR=fake` a fake visitor walks up to it.

The LED portal page is at `/portal.html` on the same server (§8a), the hallway screen at
`/hallway.html` (the Kinect on Windows, the webcam on macOS; [docs/hallway.md](docs/hallway.md)). `npm start`
prints all three links.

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
| **F** / **U** / **T** | Full screen / hide zone tags / test touch |

---

## 5a. Desktop apps (Electron, with watchdogs)

The project comes as a **desktop app for macOS and Windows**, **Architect@Work Experience** (§5b): one
app with all three experiences, the touch wall (with the LiDAR bridge built in), the LED portal
(§8a) and the hallway. Download it from **[Releases](https://github.com/IanBakeland/ArchitectAtWork-Experience/releases)**:
`Architect-at-Work-Experience-<version>-mac-arm64.dmg` or `Architect-at-Work-Experience-Setup-<version>-win-x64.exe`.
Each experience inside it runs as the app described in this section; they can also be built as
separate apps (**TouchWall**, **TouchWall LED Portal**, **TouchWall Hallway**, below). They are
**Electron apps with watchdogs for stability**: an installation runs for days, so the app
notices a frozen page, a GPU reset or a crash by itself and starts again, without a blank screen.

No Node.js, browser or terminal is needed: the app serves its own pages and runs the LiDAR bridge
inside itself, on `127.0.0.1` only (no firewall prompt). It starts full screen and keeps the screen
awake. **F11** toggles full screen (the page's own **F** works too); quitting the window quits the app.
Only one copy runs at a time. The Mac build is for Apple Silicon (M1 and newer).

**The watchdogs** (three layers, the same design as the Kinect wall in
[WindowsKinectProjects](https://github.com/IanBakeland/WindowsKinectProjects)):

1. **In the page** (`src/shared/watchdog.js`): the WebGPU device is lost or the page could not
   start, the render loop drew nothing for 3.5 s, under 3 fps for 8 s, or the memory is almost full.
   Then it asks the app for a fresh start. In a plain browser (`npm start`) only a lost graphics
   device reloads the page: a browser pauses drawing in a covered window, which is not a freeze.
2. **In the app** (`electron/main.js`): the page sends a heartbeat every second; 6.5 s without one
   (a frozen page), no heartbeat within 60 s of starting, or Chromium reporting a crashed page, an
   unresponsive window or a crashed GPU process, all lead to a restart.
3. **The seamless swap**: the new window loads hidden behind the old one and is only shown once it
   has drawn (the wall: live or waiting for the operator), then the old window is removed. The wall
   keeps its calibration, so it goes straight back to live.

Every start, restart and its reason is written to `logs/watchdog.log` in the app's user folder.

**Settings.** On its first start the app writes `settings.json` in its user folder: on a Mac
`~/Library/Application Support/TouchWall/` (or `TouchWall LED Portal/`), on Windows
`%APPDATA%\TouchWall\` (or `TouchWall LED Portal\`). Edit it and restart the app:

| Key | | |
|---|---|---|
| `room` | `""` | the fixed room code of a printed QR code (§8). Empty: the app makes a code and keeps it. Codes are never built into the app, because the release is public. |
| `lidar` | `""` | wall only: `""` find the lidar, `"fake"` the simulated wall, `"off"`, or a port (`/dev/cu.usbserial-110`, `COM3`) |
| `sensor` | `""` | wall only, the ESP32 distance sensor (§1): `""` find it, `"off"`, or a port |
| `input` | `"lidar"` | wall only: `"mouse"` uses the mouse instead (no setup screens) |
| `fullscreen` | `true` | start full screen |

Each can also be given as an argument, e.g. `TouchWall.exe --lidar=fake --fullscreen=false`. The
wall's calibration is saved in the same folder (`calibration.json`).

**First start: the apps are not code signed** (signing needs a paid Apple Developer or Windows
certificate). On a **Mac**, open the dmg, drag the app to Applications, then right-click the app,
choose **Open** and confirm (or System Settings → Privacy & Security → **Open Anyway**). On
**Windows**, SmartScreen shows *Windows protected your PC*: click **More info** → **Run anyway**.
Both only ask once.

**Building them yourself:**

```bash
npm run app:wall       # build the pages and run the wall app (development; add -- --lidar=fake)
npm run app:portal     # the same for the portal app
npm run app:hallway    # and for the hallway app (docs/hallway.md; add -- --kinect=sim)
npm run dist:wall      # installer for this computer in release/ (dmg on a Mac, exe on Windows)
npm run dist:portal
npm run dist:hallway   # Windows with the Kinect: kinect-bridge\build.bat first (docs/hallway.md)
```

A build on your own computer takes the room codes from `.env.local` (§8); keep such a build to
yourself. The release on GitHub is built without them.

On a Mac whose Desktop syncs with iCloud, signing fails inside the synced folder (iCloud adds
Finder attributes that `codesign` refuses): build with `-- -c.directories.output=/tmp/touchwall-release`.
**A release** is built by GitHub Actions (`.github/workflows/release.yml`) on macOS and Windows when
a version tag is pushed: set the version in `package.json`, commit, then
`git tag v1.0.0 && git push origin v1.0.0`. The launcher's two installers (macOS and Windows) appear
under Releases; the separate apps are built locally only.

---

## 5b. Architect@Work Experience: one app for all three

**Architect@Work Experience** is one desktop app with a selection screen for the three experiences:
**TouchWall** (the touch wall and its LiDAR), **Portal** (the LED portal) and **Hallway** (people
walking past: the Kinect v2 on Windows, the webcam on macOS; [docs/hallway.md](docs/hallway.md)).
Choose one (click, or **1**, **2**, **3**); it starts full screen and the launcher steps aside.
**⌘ ⇧ L** (Mac) or **Ctrl + Shift + L** (Windows), or closing the experience, brings the launcher back.

It is a layer around the separate apps of §5a, not a replacement: each experience runs exactly as
its own app does (the same `electron/main.js`, watchdogs, `settings.json`, calibration and logs in
the same user folders), as a separate process of the launcher. So:

- **One experience at a time.** The wall and the hallway need a sensor and the screen; while one runs
  the others cannot be started. If the separate app (or a second launcher) already runs the same
  experience, the launcher says so instead of starting a second copy.
- **Clean stops.** Stopping ends the experience the way closing its window does: the LiDAR's serial
  port, the camera or the Kinect bridge are released. A frozen experience is ended by force after 6 s
  (on Windows together with the Kinect bridge it started). Closing the launcher stops the experience
  too, and if the launcher itself is killed, the experience quits by itself.
- **Crashes.** An experience that stops unexpectedly is started again, up to 3 times within a minute;
  then the launcher shows the error, the last lines of its log and a button to its settings and logs.
  Page freezes and GPU resets are handled inside the experience by its own watchdog (§5a).
- **Unattended start.** `settings.json` in the launcher's user folder (`Architect@Work Experience/`):
  `{"start": "wall"}` starts that experience by itself after a reboot; `""` (default) waits for a choice.
  The launcher's own log is `logs/launcher.log` there.

Arguments for the experiences can be given to the launcher, e.g.
`npm run app -- --lidar=fake --kinect=sim --fullscreen=false` to try all three without hardware.

```bash
npm run app             # build the pages and run the launcher (development)
npm run dist:launcher   # its installer in release/ (Architect-at-Work-Experience-<version>-mac-arm64.dmg, or -Setup-…exe)
npm run launcher-icon   # re-render the icon (electron/launcher/icon.svg) to png, icns and ico, on a Mac
```

**Windows with the Kinect:** run `kinect-bridge\build.bat` on the build PC first (Kinect for Windows
SDK 2.0), as for the hallway app; the bridge goes into the installer. Without it the installer still
builds, and the hallway reports that the bridge is missing. **macOS:** the first time the hallway runs,
macOS asks whether *Architect@Work Experience* may use the camera.

**Signing and notarisation are not done**, as for the other apps (§5a, first start). What a signed
release would need, none of which is in this repository:

- **macOS:** an Apple Developer ID Application certificate (paid Apple Developer Program) in the build
  keychain or as `CSC_LINK` / `CSC_KEY_PASSWORD`; `hardenedRuntime: true` with entitlements for the
  camera (`com.apple.security.device.camera`) and Electron's JIT (`com.apple.security.cs.allow-jit`);
  then notarisation with an app-specific
  password or API key (`APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID`) and `mac.notarize`.
- **Windows:** an Authenticode code signing certificate (OV, or EV to avoid SmartScreen warnings at
  once) via `CSC_LINK` / `WIN_CSC_LINK`, or a cloud signing service; `KinectBridge.exe` should be signed
  with it too.

The release workflow (`.github/workflows/release.yml`) builds only the launcher, for macOS and Windows:
it contains all three experiences. The separate apps of §5a are no longer released (v1.0.x had them);
build them with `npm run dist:wall` / `dist:portal` / `dist:hallway` if one is needed. On Windows it first builds `KinectBridge.exe` with `kinect-bridge\build.bat`,
against `Microsoft.Kinect.dll` from Microsoft's NuGet package *Microsoft.Kinect* 2.0.1410.19000 (pinned
by hash; the Kinect for Windows SDK 2.0 licence applies) instead of an installed SDK. The PC that runs
the hallway still needs the Kinect for Windows runtime 2.0 (README of `kinect-bridge/`, docs/hallway.md).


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
  `aw-materiaalmuur-phones` (`VITE_PHONE_SERVER`), and the QR code opens the **A@W visitor
  site** (`VITE_PHONE_PAGE`, `https://ianbakeland.com/AAW_QR_Site/?room=<code>`, repository
  [AAW_QR_Site](https://github.com/IanBakeland/AAW_QR_Site)), which talks to the same Worker:
  a subcategory tag or chip there forms that subcategory in the visitor's zone, opening an
  innovation forms that product, **All** leaves the wall. TouchWall's own `phone.html` stays
  online at `https://ianbakeland.com/ArchitectAtWork-Experience/phone.html` and works with the same rooms. Phones on any Wi-Fi or on 4G / 5G can join; the wall computer needs
  internet for this. The QR code is **not on the wall**: based on feedback from user
  testing it will be printed and placed next to the wall, so the projected image has nothing
  on top of it. The wall therefore needs a fixed room code (below). Without one, the wall gets a random room code (kept
  in the browser) that no print knows.
- **Local only (no internet at the venue):** create `.env.local` with empty
  `VITE_PHONE_SERVER=` and `VITE_PHONE_PAGE=` lines and restart `npm start`. The Vite server
  then runs the phone server itself; phones open the computer's Wi-Fi address, listed at
  `http://localhost:<port>/api/info` (make a QR code of it yourself, `npm run qr-pdf` only
  knows the online link). Phones must be on the same network. They get TouchWall's own `phone.html`: the visitor site
  is on HTTPS and browsers do not let it call a server on the local network.

### The printed QR code (fixed room code)

The QR code is printed, not shown on the wall. It holds the wall's room code. Without a
fixed code that code is random and kept in the browser, so it changes on another computer,
in another browser or after clearing the browser's data. A printed QR code needs a code
that never changes:

1. **Set the code** in `.env.local` in the TouchWall folder (create the file if it is not
   there):

   ```bash
   VITE_WALL_ROOM=your-own-code-here
   ```

   Pick 8 to 64 letters, digits, `-` or `_` (the Worker refuses anything else), for example
   with `openssl rand -hex 8`.
2. **Restart the wall** (`npm start`): the code is built into the page.
3. **Make the PDF**: `npm run qr-pdf` writes `~/Downloads/TouchWall-QR.pdf` (A4: the QR
   code, "Scan the code with your phone camera." and the link
   `https://ianbakeland.com/AAW_QR_Site/?room=<your code>`), read from `.env` and
   `.env.local` like the wall. `npm run qr-pdf -- other.pdf` writes it elsewhere.
4. **Print it** and scan it once with a phone to check the wall reacts.

Keep in mind:

- **Never commit the code.** `.env.local` is not committed on purpose: this repository is
  public, and anyone who knows the code can steer the wall from anywhere. For the same reason
  the code is not in this README.
- **Another wall computer** needs the same `.env.local`; copy it along, or the printed QR code
  steers nothing.
- **`?room=` in the wall's URL** still overrides the fixed code, for a one-off test.
- **A new code** (for instance when a photo of the QR code goes round online): change the
  value, restart, and print the new QR code. The old prints then stop working.
- The online demo on GitHub Pages has no `.env.local`, so it keeps its random code.

**Online demo (GitHub Pages):** `.github/workflows/pages.yml` builds the wall with
`VITE_INPUT=mouse` and the same Worker address on every push to `main` and publishes it at
https://ianbakeland.com/ArchitectAtWork-Experience/ (GitHub serves project pages under the account's custom
domain). Vite reads the committed `.env` for that build too, so the demo's QR code also opens
the visitor site, talking to the same Worker.

**Nothing was redeployed on Cloudflare** for TouchWall. `wrangler.toml` is kept so `npx wrangler deploy`
would update the same Worker, but only do that if `worker/`, `server/hub.js`,
`server/zoneSessions.js` or the photo CSV files change. Then it serves ThreeToTouchDesigner
too. There are no secrets in this repository; the two addresses in `.env` are public
(they are in the published JavaScript anyway). Anything private goes in `.env.local`, which
is not committed.

**`walls` in every phone answer** (`hub.js`): how many walls are listening to the room when the
answer leaves. The visitor site uses it to say "on the wall" only when a wall really has the
choice, and "sent" otherwise. It needs `npx wrangler deploy` to reach the online Worker
(not done yet; ask first, the Worker is shared); until then the site sees no `walls` field
and keeps its neutral wording. A wall that vanished without closing its stream still counts
until the Worker's next keep-alive write fails (at most 20 s). The local phone server also
sends the Worker's CORS header now, so the visitor site's dev server can talk to
`npm run dev:fake` directly.

Why `VITE_PHONE_PAGE` was needed: the old online mode assumed the wall itself was on
GitHub Pages and put `phone.html` next to it. TouchWall runs on the wall computer, so that
address would be `localhost`, which phones cannot open.

**How the visitor site knows the wall's products.** Both use the same Excel export, but the
phone API numbers products by their row in `public/photos/photos.csv` (subcategory 0–24,
photo 0–212). The visitor site keeps a generated map from its own ids to these numbers
(`npm run import-wall-ids` there, which reads this repository's `photos.csv` and fails on any
mismatch). **If the photo library changes here, rerun that script in AAW_QR_Site and
redeploy it**, or phones will steer the wrong products.

---

## 8a. The LED portal page

**The portal is shown virtually.** We do not have the means to build the real LED portal
(the frames, the LED walls and their controllers) for the event, so it is presented as this
3D page on a screen instead. Its QR code, phones and particle system work exactly as they would
on the real LED walls.

`portal.html` shows the A@W LED portal (the walk-through tunnel at the Hall 4 end of the
bridge) as a 3D model: a box tunnel of Matrix frames, 3 m wide, 2.5 m high and 3 m deep, two
LED walls inside, a black front with a white light line at each end. The model follows the
portal in [aaw-virtual-demo](https://github.com/IanBakeland/aaw-virtual-demo) (sizes in
`config.portal`). Its two LED walls show **the same particle system** as the touch wall: the
wall's own code (`src/wall/engine.js`) renders the 6 × 2.5 m wall image into a texture, its left
half on the left LED wall and its right half on the right one. The portal uses seed 11, so its
forms differ from the touch wall's, as in the virtual demo.

- **Three materials per LED wall.** On the portal each phone place sits on one LED wall, three
  per wall, never across the back corner where the two walls meet (`portal.slots`; the middle
  one high, the front and back ones low, so their names never collide). Materials are smaller
  (0.8 m, the wall's are 1.7 m), with smaller names, and all six can show at once
  (`portal.hands`; the touch wall forms at most four at a time, `reveal.hands`).

- **Looking around.** Mouse: drag to look around, scroll the wheel to zoom, right-drag or
  shift-drag to move. MacBook touchpad: swipe with two fingers to look around, pinch to zoom.
  Double-click starts the view over, **F** is full screen. Zoom in far enough to stand inside.
- **Not touchable.** Clicks and drags only move the view; the particles react to phones only.
- **Its own QR code, its own room.** The portal listens to `VITE_PORTAL_ROOM` (in `.env.local`,
  next to `VITE_WALL_ROOM`; `?room=` overrides it). `npm run qr-pdf -- --portal` writes
  `~/Downloads/TouchWall-Portal-QR.pdf` with the link
  `https://ianbakeland.com/AAW_QR_Site/?room=<portal code>&at=portal`. A phone that scans it
  steers only the portal, a phone that scans the wall's code only the wall. `&at=portal` tells
  the visitor site that the visitor stands at the portal: its map puts *You are here* there,
  routes start there and the texts speak of the portal and its left and right LED wall.
- **Local only mode** (no Worker, §8): the local phone server has one room for everything, so
  there the wall and the portal share their phones. Online, the Worker keeps them apart.

```bash
npm run dev          # then open http://localhost:5173/portal.html
```

It needs WebGPU like the wall, and it simulates the whole wall (400 000 + 480 000 particles)
on top of drawing the model, so use the event's computer or a recent Mac.

---

## 9. Tests

```bash
npm test             # all tests (node:test)
```

| Test | What it checks |
|---|---|
| `test/detect.test.js` | Polar → wall maths, rotate/mirror, background learning, clustering (distance-aware join, single far points, wide blobs ignored), self-healing background, homography, corner validation, the calibrator, inside/outside and edge tolerance |
| `test/tracker.test.js` | Confirmation, stray rejection, dropout hold, fast swipes, stable ids |
| `test/pipeline.test.js` | **The fake wall's whole visitor script**, 480 revolutions, through the real pipeline |
| `test/touch.test.js` | Touch slots: fades, matching, multi-touch, LiDAR coordinates → wall metres, release, hand velocity; the call to touch opens for someone who arrives, once, in front of the sensor, and a touch closes it |
| `test/zones.test.js` | With a *Product Hold* time a phone's product lets go after it and a new pick shows again; 0 keeps products; subcategories stay; a product has no energy wave |
| `test/network.test.js` | The TD hand logic on the CPU: the shader hash, `concepts.csv` / `colors.csv`, a material locked per hand, anchored when the hand moves on and freed after it flowed back, a phone product as a hand, the colour match against `colors.csv`, photo crossfades, bridges growing and fading, innovation words (own name above the material, related words from the edges, touching a word, at most 3 ambient words timed to the clouds), one tap keeping its material 7 s, no material too close to another until its last 2 s, a material moving aside for the call to touch, the photo contrast stretch |
| `test/bridge.test.js` | Lidar packet decoding; the driver on serialport's mock port (info, whole revolutions, resync after a stray byte, unplug mid-scan); the ESP32 lines (distance, button, boot log) and its driver (split lines, unplug); fake ray casting, scenes and visitor |
| `test/hub.test.js`, `zoneSessions.test.js`, `csv.test.js` | Phone server (from ThreeToTouchDesigner); a 7th phone's product pick takes the zone held longest, never one that is only fading out; only a phone showing a product can tilt it, clamped to -100..100 |

**Measured** (MacBook, Apple silicon):

- Pipeline replay: no stray reflection ever became a touch; one hand is tracked 95 % and
  three hands 100 % of the time (one hand is lost for 0.2 s at 6.3 s, where a stray during
  the learning phase made a 3° dead spot until it healed: the price of the edge check in
  §11); calibration on the fake corners succeeds; worst position
  error **46 mm (0.8 % of the image)**; the leaning visitor never became a touch; the 7 m/s
  swipe stayed one touch 94 % of the time.
- LiDAR processing per revolution: median **0.012 ms**, worst 0.3 ms. That is nothing next
  to a 16.7 ms frame.
- GPU per frame at 1920 × 1080 with 400 000 particles: **3.7 ms** (measured before the v28
  port, web only).
- After the v28 port, in the Claude desktop app's browser pane (canvas 1818 × 1802 px,
  pixel ratio 2, Apple silicon): **36 fps** with all layers on and no touch, **34 fps** with
  two hands and a bridge, **45 fps** with *Material Reveal* and *Innovation* off. Not
  measured: the same on the old code, and on the event's 1920 × 1080 projector output.
- With the innovation words as HTML text instead of particles, same pane (canvas
  909 × 821 CSS px): **58 fps** with all layers on and a touch (37 fps before).
- Particle_Web_Final port (480 000 material particles, words as text on the GPU), browser
  pane at 909 × 901 CSS px, pixel ratio 2: **~31 fps** with a touch and a phone product,
  **35 fps** with the same at 240 000 material particles. The pane itself ran no faster
  than ~35 fps here, so these numbers say little about the real machine: measure on the
  event's output (debug view, **D**).
- 3-minute soak test on `npm start` with live fake touches: JS heap flat at ~250 MB, no
  reloads, no console errors.
- Browser checks with the fake LiDAR (done with the earlier Python bridge): the full flow
  setup → calibrate → verify → live; restart with a saved calibration goes straight to live;
  killing the bridge releases all touches at once and it is back within ~3 s; a frozen sensor is detected after 1 s, the offline dot
  appears after 5 s, and everything recovers; a phone choice forms its zone with a tag.
- Node bridge, after the move from Python: same answers on every route; a missing lidar is
  reported and retried; 9.9 Hz through the Vite server with the fake wall; a live 43 s stream
  through the pipeline calibrated itself and tracked three hands; a Vite restart hands the
  bridge over without a double stream.

**Not yet tested:** the **Node driver on the real RPLIDAR C1** (no sensor was attached when it
was written; it is a line-by-line port of the Python driver that was verified on hardware, and
is tested on a mock port), the page in a browser after the move to Node, and the real sensor
on a real 7 × 3 m wall with a projector. Run `node bridge/lidar.js` first when the sensor is
back. Detection thresholds may need tuning on site (§11).

---

## 10. Project structure

```
electron/          the desktop apps (§5a): main.js (server, windows, watchdog layers 2-3),
                   preload.cjs (the page's only link to the app), builder-portal.cjs,
                   builder-hallway.cjs
                   launcher.js + launcher/: the launcher app (§5b), builder-launcher.cjs
bridge/            LiDAR bridge (Node, runs inside the Vite server or the desktop app)
  lidar.js           RPLIDAR C1 serial protocol (serialport)
  distance.js        the ESP32 distance sensor's lines (serialport)
  server.js          /lidar/scan and /lidar/distance SSE, /lidar/calibration; also runs on its own
  fake.js            the simulated wall, its 48 s visitor script and fake distance
src/
  lidar/             LiDAR input: pure processing + browser connection
    detect.js          background, clusters, wall geometry, homography, calibrator
    tracker.js         confirmation, dropout hold, ids
    pipeline.js        detect → track → calibrate → normalised touches
    lidar.js           bridge connection, reconnects, watchdog, saved calibration
    presence.js        the distance sensor: is someone near the wall?
  ops/               operator screens (setup, calibrate, verify, debug)
  wall/              the particle wall (Particle_Web_Final) + LiDAR flow in main.js
    engine.js          builds and runs the particle wall each frame (wall, portal, hallway)
    touch.js           touch slots: fades, follow delay, hand velocity
    invite.js          the call to touch: the web opens for someone who arrives (presence.js)
    particles.js       the web (400 000 particles)
    reveal.js          the material reveal particles
    pointCloud.js      compute + sprite plumbing shared by the particle systems
    materials.js       which material each hand shows
    links.js           bridges between hands
    words.js           which innovation words float where
    network.js         the three above → the hand data texture for the shaders
    overlay.js         HTML on top: phone zone tags, the call to touch's instruction
    compositor.js      grade, words, material layer, halo, bloom, density image
    photos.js          photo, cut-out, depth and text textures
    shaders/           WGSL: sim (shared physics), particles, reveal, words, composite,
                       density, folds, grade, glow, sprite, noise
  shared/            config, photo library, phone API address (wall, phone page, servers),
                     watchdog.js (watchdog layer 1, every page)
  phone/             the phone page
  portal/            the LED portal page: main.js (view, phones, loop), model.js (3D model)
  hallway/           the hallway screen (docs/hallway.md): people, tracking (Kinect/webcam/simulator), sound, WebGL2 field
kinect-bridge/     the hallway's Kinect v2 bridge (C#, Windows)
server/            Vite plugins: phone server (+ hub.js, zoneSessions.js), LiDAR bridge
esp32/             the distance sensor's Arduino sketch (touchwall_distance/)
scripts/qr-pdf.js  the printable phone QR codes (npm run qr-pdf, -- --portal for the portal)
scripts/launcher-icon.js  renders the launcher's icon (npm run launcher-icon)
worker/            Cloudflare Worker for phones online (existing deployment)
public/photos/     213 product photos + cutout/ (cut-outs) + depth/ (depth maps) + photos.csv,
                   groups.csv, concepts.csv (short wall names), colors.csv (product colours)
public/hallway/    the hallway's sound settings and MediaPipe (its webcam input, macOS)
test/              node:test tests
docs/              screenshots, mounting diagram, hallway.md
```

---

## 11. Troubleshooting and known limitations

| Symptom | Cause / fix |
|---|---|
| Setup says *no lidar found* | Not plugged in, or a USB-C to USB-C cable (no power). Use the USB-A cable. `node bridge/lidar.js` checks it on its own. |
| *Cannot lock port* / *Resource busy* | Another program has the lidar open (a second `npm start`, a serial monitor). Close it; the bridge retries every 2 s. |
| *No connection to the LiDAR bridge* | The server is not running, or `LIDAR=off`. With `LIDAR=http://…`, the bridge on the other computer is not reachable. |
| *The LiDAR stopped sending data* | USB hiccup or the motor stalled; the bridge retries every 2 s. Unplug and replug if it stays. |
| The bottom of the image does not react, or calibration grabs the wrong spot | The lidar is tilted towards the wall, so its scan plane runs into the wall part-way down. About 1° (1–2 mm at the lidar) is enough to end the plane at ~1.3 m. A hanging cable can pull it that far. Press the lidar flat against the wall, fix the cable just below it, and check with **D** by sliding a flat hand down the wall: the ring must follow it all the way. Then **B**, **C**, **V**. |
| Phantom touch in one spot | Something new stands against the wall. It becomes background by itself after 60 s, or press **B** with the wall clear. |
| A spot does not react | The background was learnt with a hand there. It heals by itself after 5 s of the spot being clear, or press **B**. |
| Touches land beside the hand | The projector or lidar moved: press **C** and calibrate again, then check with **V**. |
| Touches at the far bottom corners drop out | Rays are ~58 mm apart there. Lower `singleFrom` or raise `joinPerM` in `DEFAULTS` (`src/lidar/detect.js`) and watch the debug view. |
| Black page, "no WebGPU" | Use a recent Chrome or Edge. |
| Page reloads by itself | Running `npm run dev` while files change. Use `npm start` at the event. |
| `npm run qr-pdf` says to set the variables | `VITE_WALL_ROOM` is missing from `.env.local` (§8, *The printed QR code*). |
| Phones open the printed QR code but the wall does not react | The wall runs with another room code: `.env.local` is missing on this computer, `VITE_WALL_ROOM` differs from the print, the wall was not restarted after the change, or the wall's URL has `?room=` (§8, *A printed QR code*). |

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
  touches are ignored. Materials: at most 4 at once (touches and phone products together;
  a 5th takes the slot that flowed back furthest), bridges: at most 4, innovation words: at
  most 6.

**Edges in the scan plane** (the end of a wall panel, a door frame): the rays land a little
differently every revolution, so a ray can catch an edge from a degree that only saw the room
behind it while learning. That used to give a phantom touch on every edge. A point now also
has to be nearer than the background of the neighbouring degrees (`neighbours` in
`DEFAULTS`). The cost: a hand right next to such an edge, or next to a spot hit by a stray
while learning (until it heals after 5 s), can be missed.

**Known issue: short ghost touches from stray reflections.** While porting the fake wall,
other random stray patterns showed two cases the tracker does not catch: two stray
reflections at almost the same angle in two turns in a row are confirmed as a touch, and a
stray right next to a very fast swipe briefly splits it into two touches. Both last 0.2–0.3 s.
About 1 in 4 random patterns of the fake wall trigger one; how often it happens with the real
sensor is not measured yet. The test uses a fixed pattern (marked `ponytail:` in
`bridge/fake.js`).

**Deliberate simplifications** (marked `ponytail:` in the code): clustering is O(n²), fine
for a few dozen foreground points; the tracker matches greedily, fine for hands that are
not on top of each other; the pipeline test replays one fixed stray pattern.

**Particle system:** the port follows `Particle_Web_Final.toe`, with the differences listed in
DESIGN.md (*Differences from the TouchDesigner file*): among others the TD phone link, the
"caught" text and the invisible labels are left out, and the camera stays centred. With
several hands and all layers on, the frame rate on a weaker GPU is not measured yet: turn
off *Material Reveal* or *Innovation* in the panel (**H**) if it drops.

**Not in this project:** the integration brief mentioned sound / spatial audio and a
"collective memory" behaviour. **Neither exists in the source projects**, so they were not
invented here. Material names appear as text above every material (touch or phone),
now and then inside it, on the zone tags of a phone's subcategory and on the phone page.

**Phone products online:** a product stays while its page is open, and the newest visitor
takes the oldest zone when all six are busy. The clearing comes from the visitor site
(AAW_QR_Site) and works with any Worker; the priority for the newest visitor is in
`server/zoneSessions.js` and reaches phones online only once the Worker is redeployed
(`npx wrangler deploy`). Until then a 7th phone waits in line, as before. A phone that is
locked or closed on a product page stops pinging and loses its zone after 90 s (`timeout`).

---

## 12. More documentation

- [AGENTS.md](AGENTS.md): architecture rules and constraints for AI coding agents and developers.
- [DESIGN.md](DESIGN.md): visual identity, colours, operator and public interface, interaction design.
- [docs/hallway.md](docs/hallway.md): the hallway screen (Kinect v2), its bridge and desktop app.

## Credits

Particle wall: a port of the designer's TouchDesigner project `Particle_Web_Final.toe`
(earlier `Particle_Web_v28.toe` and `AW_materiaalmuur.9.toe`, via ThreeToTouchDesigner). Photos: Architect@Work exhibitors. LiDAR: Slamtec RPLIDAR C1.
