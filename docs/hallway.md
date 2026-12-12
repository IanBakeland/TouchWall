# The hallway screen

A third screen next to the touch wall and the LED portal, for a hallway: the same particle wall,
steered by **people walking past** instead of hands on the wall. From WindowsKinectProjects'
*WallDemoKinect* (Dec 2026); its C# test tools (`experiments/`) stayed there. The touch wall and the
portal do not use anything on this page.

- **Walk past**: the particles around you move with you (a wake, 0.9 m wide).
- **Stand still** (0.5 s): a material forms in front of you, in colours that match the web there, and
  flows back when you walk on. Two people with a material grow a bridge between them.
- **Nobody there**: an invisible visitor stands still at a random spot now and then, so the wall forms
  a material by itself and shows what it is about.
- No text for visitors: no floating words, no hidden names, no instruction. Soft sound (Web Audio).

## What it shares with the touch wall

`src/hallway/main.js` builds the wall's own field with `createEngine()` (`src/wall/engine.js`): the
photos in `public/photos/`, the shaders, the materials (`materials.js`) and bridges (`links.js`), the
image chain, `src/shared/config.js` for every image value and `src/shared/watchdog.js`. Its own parts:

| File | What |
|---|---|
| `src/hallway/webgpu.js` | the WebGPU field: `createEngine()` with the hallway's hand data; loaded only when the GPU has WebGPU |
| `src/hallway/network.js` | people → the hand data (same rows as `src/wall/network.js`): a standing person is a hand with a material, a walker only a wake (row 2: wind, `CFG.wakeRadius`) |
| `src/hallway/people.js` | Kinect bodies → per slot: position on the wall, `wind` (walking) and `gather` (standing) 0..1, the ambient visitor |
| `src/hallway/tracking.js` | where the people are, whatever sees them: one interface, a provider per source (below) |
| `src/hallway/tracking/` | the providers: `kinect.js` (the bridge's WebSocket), `camera.js` + `detector.worker.js` (webcam, MediaPipe in `public/hallway/mediapipe/`), `sim.js` (`?kinect=sim`, Shift+K) |
| `src/hallway/webgl.js` + `shaders/gl/` | a simpler field for GPUs without WebGPU (wind and a gathered shape, no materials, bridges or bloom). Only the hallway has this fallback: the touch wall and the portal need WebGPU. Each path loads only its own three.js build |
| `src/hallway/sound.js` | the sound, settings in `public/hallway/sound.json` (an export of the Data Web sound tool) |
| `src/hallway/overlay.js` | the debug view (**D**): infrared image, movement arrows, gather rings |
| `src/hallway/config.js` | the hallway's own values: people, Kinect placement, wake radius, the WebGL2 field |
| `kinect-bridge/` | `KinectBridge.exe` (C#, Windows): Kinect v2 → people over a WebSocket on port 8181 |

`applyHallway()` (config.js) switches off the words and the hidden names for this page only, and keeps
the material particles at 1.2 × the web (`?points=`), as WallDemoKinect did. After its first frames
the page drops the photo, cut-out and depth pixels from the JS heap (~670 MB, already on the GPU), as
WallDemoKinect did; the wall and the portal keep theirs.

## Run

```bash
npm start      # prints the link …/hallway.html: the Kinect on Windows, the webcam on macOS
npm run dev    # the same at :5173, reloads on changes
npm run app:hallway -- --kinect=sim   # the desktop app with simulated people
```

| URL parameter | |
|---|---|
| (none) | Windows: the Kinect bridge on `ws://127.0.0.1:8181`; macOS and others: the webcam (no Kinect SDK is ever loaded there) |
| `?kinect=camera` | people from the webcam (MediaPipe, ~8 per second, no depth); the browser asks for the camera once |
| `?kinect=sim` | simulated people walking past and stopping (also **Shift+K**) |
| `?kinect=ws://127.0.0.1:8181` | the Kinect bridge (`kinect-bridge\start-bridge.bat`), or another PC's (`start-bridge-for-other-computer.bat` shows its address) |
| `?points=150000` | fewer particles for a slower GPU |
| `?gl=webgl` | the WebGL2 field even where WebGPU works |
| `?kinect=off` | no people input: the mouse and the ambient visitor only |
| `?camera=<name>` | which webcam, when several are connected: part of its name (`?camera=logitech`) or its device id; the default camera otherwise |
| `?debug` | start with the debug view |

Keys: **D** debug view · **S** sound on/off (a browser plays sound only after a click or key) · **H** hide
the panel · **F** full screen · **Shift+K** simulator · **Shift+W** freeze the loop (tests the watchdog).
Mouse: drag on the wall to be one more person (moving is wind, holding still is gather).
After a watchdog restart the page continues where it stopped: the moment in the flow, the debug view,
the panel and the simulator (localStorage `touchwall_hallway_state`, saved every second). In a browser
**Shift+W** reloads the page after 3.5 s (the panel then shows `watchdog active (1× recovered)`).

## Desktop app (`--app=hallway`)

`npm run app:hallway`, installer `npm run dist:hallway` (`electron/builder-hallway.cjs`). Settings in
`TouchWall Hallway/settings.json` in the user folder (also as `--name=value`):

| Setting | |
|---|---|
| `kinect` | `""` (default): by platform, as the page. Windows: the app starts `KinectBridge.exe`, restarts it when it stops, and uses one that already listens on 8181 instead of starting a second; macOS: the webcam (macOS asks for the camera once). `"camera"`, `"sim"`, `"off"`, or `ws://<ip>:8181` for a bridge on another PC |
| `points` | particles, 0 = 400 000 |
| `webgl` | `true` = the WebGL2 field |
| `fullscreen` | start full screen |

On top of the wall's watchdog the hallway app falls back on its own: after a failed WebGPU start to
the WebGL2 field, after two GPU failures in a row to 150 000 particles. Sound starts without a click.

**Windows installer with the Kinect:** build the bridge first, on the Windows PC: double-click
`kinect-bridge\build.bat` (needs the [Kinect for Windows SDK 2.0](https://www.microsoft.com/en-us/download/details.aspx?id=44561),
no Visual Studio), then `npm run dist:hallway`. The bridge goes into the installer
(`resources\kinect-bridge\`). The release workflow does not build this separate app; it builds the launcher, which contains the
hallway and the bridge (README §5b).

## Tracking: the Kinect on Windows, the webcam on macOS

`tracking.js` is the one thing the page reads: `bodies` (`{ slot, id, p: [x, y, z], uv }`, the Kinect
bridge's format), `t`, `fresh(now)`, the debug image `ir` and a `status`. Each provider turns its sensor
into the bridge's messages, so nothing after `tracking.js` knows which one runs:

| Provider | Where | What it does |
|---|---|---|
| `tracking/kinect.js` | Windows (default) | connects to `KinectBridge.exe` on `ws://127.0.0.1:8181`, reconnects every 2 s while it is gone (not started yet, crashed, unplugged) |
| `tracking/camera.js` | macOS and others (default), `?kinect=camera` | webcam → MediaPipe in a worker → people; reopens the camera every 3 s after it is unplugged or when none is there; says when access is denied |
| `tracking/sim.js` | `?kinect=sim`, Shift+K | three scripted people; while it runs, the real provider is stopped (no camera or detector working for nothing) |

`pickSource()` chooses from `?kinect=` and the platform (tested in `test/hallway.test.js`). Only the chosen
provider is loaded: MediaPipe (~22 MB of WebAssembly and model) is never fetched on Windows, and the
Kinect client never on macOS. Nothing of MediaPipe is an npm dependency: its files are in
`public/hallway/mediapipe/` and only the hallway page and its worker load them. Closing the page
(`pagehide`) stops the provider: the camera light goes off and the worker ends.

**Why MediaPipe's person detector** (ObjectDetector, EfficientDet-Lite0, category *person*) and not the
Pose or Hand Landmarker: the hallway needs one point per person on the floor, as the Kinect's SpineMid,
for up to six people at two to five metres, also seen from the side or half out of the picture. Hands
are never used (the hallway is not touched); a pose would be averaged back into that one point, costs
more per frame and finds fewer people at a distance. A box's centre is that point. Detections below
score 0.4 are dropped (`detector.worker.js`); a person keeps their slot while the next box is within
20 % of the image width, and stays 0.5 s after the detector misses them, which hides its flicker.

**What differs between the two:**

| | Kinect v2 (Windows) | Webcam (macOS) |
|---|---|---|
| Depth | yes: walking toward the wall is movement | none: everyone at 2.5 m, only sideways movement counts |
| Rate | 30 per second | ~8 per second (people.js smooths over it) |
| Position | metres on the floor | share of the image × `CFG.kinect.width` |
| People | 6, skeleton + depth | up to 6 detections, less reliable when people overlap |
| Debug image | infrared | the camera image in grey |
| Light | works in the dark (own infrared) | needs a lit hallway |
| Needs | Kinect SDK 2.0 runtime, USB 3, the bridge | camera permission (macOS asks once per app) |

## Kinect

- **Hardware:** Windows 10/11 on Intel or AMD, USB 3.0 (no hub), Kinect v2 with the *Kinect Adapter
  for Windows*. Not on a Mac, in a virtual machine or on Windows on ARM.
- **Check:** SDK Browser v2.0 → *Kinect Configuration Verifier*; then **D** shows the infrared image with
  a circle on every person. Without a Kinect: `kinect-bridge\bin\KinectBridge.exe --selftest`.
- **Calibrate on site** with **D** on: walk from one edge of the view to the other; your marker must cross
  the whole wall (else `CFG.kinect.width`, metres of floor across the wall). Wrong direction:
  `CFG.kinect.mirror = true`. A material too high or low: `CFG.people.gatherY`. Live in DevTools:
  `hallway.CFG.kinect.width = 4`.
- Unplugged sensor, missing runtime or a crashed bridge: the panel says so, the particles keep moving,
  the mouse keeps working, and replugging needs no restart.

### Bridge messages

JSON text over the WebSocket (`ws://127.0.0.1:8181`, all network cards with `--remote`). **The
simulator (`tracking/sim.js`) and the webcam (`tracking/camera.js`) send the same messages: change all three.**

```jsonc
// on connect and when the sensor appears or disappears
{ "type": "hello", "version": 2, "available": true, "error": null, "id": "<sensor id>" }
// every Kinect frame (30 per second)
{ "type": "frame", "t": 12.3456, "available": true,      // t: the sensor's clock (s), speeds come from it
  "bodies": [{ "slot": 0, "id": "<track id>",           // slot 0-5 stays while the bridge follows someone
               "p": [x, y, z],                          // camera space (m): x to the sensor's left, y up, z out
               "uv": [u, v] | null }] }                 // the same point in the infrared image (0..1)
// only while a client asked for it (the debug view), at most 10 per second
{ "type": "ir", "w": 256, "h": 212, "data": "<base64: infrared brightness per pixel>" }
```

The page sends one command: `{"cmd":"preview","on":true|false}`. A person is in `bodies` from their
first frames in view: the bridge finds them in the depth image (`DepthPeople.cs`), and once the Kinect's
skeleton tracking locks on (about a second) its SpineMid takes over the same slot, eased over 0.4 s.

## Design notes

- **Speed over the floor, not sideways only:** someone walking straight at the wall is moving, not
  standing. Standing = slower than `stillSpeed` 0.15 m/s (body sway is ~0.05, Kinect noise ~1 cm,
  smoothed over `velocitySmooth`) for `stillDelay` 0.5 s, so passers-by who slow down stay a wake.
- **Only the floor position counts:** children, tall people and wheelchair users get the same response.
- **The wake's own radius:** the wall's follows a hand (0.45 m); a walking body is bigger (0.9 m).
- **Sound follows the image:** slow and soft, never a signal. A breathing drone; a walker brings a
  rush of air that moves with them across stereo speakers; standing a quiet note; a bell where a
  material starts. Muted, nothing is lost.
- No `prefers-reduced-motion`: it is an ambient installation, not a page people have to read.

## Not tested without the hardware

A real Kinect v2 on Windows, the bridge spawned by the app, the Windows installer, and the webcam
finding a real person (only Chromium's fake camera stream was used). Tested in software: the
simulator, the mouse, the ambient visitor, the webcam pipeline (MediaPipe loads and runs, choosing a
camera, stopping it for the simulator), the Kinect provider against a stand-in bridge that speaks the
same messages (people arrive, a late bridge is reconnected to), the WebGL2 field, Shift+W recovery with
the saved state, in Chromium on macOS.
