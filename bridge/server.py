"""LiDAR bridge: reads the RPLIDAR C1 and streams every revolution to the wall page.

  python3 bridge/server.py              real lidar (auto-detects /dev/cu.usbserial-*)
  python3 bridge/server.py --fake       simulated 7 x 3 m wall with visitors, no hardware

`npm run dev` / `npm start` start this script for you (server/lidarBridge.js) and proxy
/lidar/* to it, so the page only ever talks to its own origin.

Routes:
  GET /lidar/scan          Server-Sent Events, one message per revolution (~10 Hz):
                           {"a": [deg, ...], "d": [mm, ...], "port": ..., "fw": ...}
                           or {"error": "..."} while the lidar is missing; it retries every 2 s
  GET /lidar/calibration   the saved wall calibration (JSON), {} if there is none
  PUT /lidar/calibration   save it to bridge/calibration.json

The bridge only reads the sensor. Background learning, touch detection and calibration
maths run in the page (src/lidar/), where they can be tuned live and unit-tested in Node.
"""
import argparse
import json
import math
import os
import threading
import time
from functools import partial
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from lidar import Lidar, find_port

CALIBRATION = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'calibration.json')
MAX_CALIBRATION_BYTES = 4096   # a calibration is ~300 bytes; anything bigger is not one

# Shared state between the single reader thread and all connected pages.
# Pages wait on `changed` until `seq` increases; `payload` is pre-encoded SSE bytes so
# JSON serialisation happens once per scan rather than once per connected page.
latest = {'seq': 0, 'payload': None}
changed = threading.Condition()


def publish(msg):
    payload = f'data: {json.dumps(msg, separators=(",", ":"))}\n\n'.encode()
    with changed:
        latest['seq'] += 1
        latest['payload'] = payload
        changed.notify_all()


def read_lidar(port):
    """Keep reading; on any error (unplugged, no answer) report it and retry, so replugging just works."""
    while True:
        p = port or find_port()
        if not p:
            publish({'error': 'no lidar found: plug it in with the USB-A cable'})
            time.sleep(2)
            continue
        try:
            with Lidar(p) as lid:
                info = lid.info()
                for rev in lid.scans():
                    # Two compact parallel arrays keep the 10 Hz JSON small (~6 kB per revolution).
                    publish({'a': [round(a, 2) for a, _ in rev], 'd': [round(d) for _, d in rev],
                             'port': p, 'fw': info['firmware']})
        except OSError as e:
            publish({'error': f'{p}: {e}'})
            time.sleep(2)


# ─── Fake lidar ──────────────────────────────────────────────────────────────
# A 7 m wide wall, the lidar at the top centre, the floor 3 m below it. The "projected
# image" the fake visitors aim at is 6 x 2.5 m (x -3000..3000, y 400..2900): the same
# shape as the particle wall, so calibrating on the fake corners gives a realistic zone.

RAYS = 500          # the C1 gives ~500 points per revolution: one every 0.72 deg
HAND = 50           # mm, radius of a flat hand in the scan plane
LOOP = 48           # s, length of one scripted loop
# Where the fake hand pauses, clockwise from top left: 10 % inside the image's corners,
# exactly where the calibration screen draws its targets.
FAKE_CORNERS = [(-2400, 650), (2400, 650), (2400, 2650), (-2400, 2650)]


def _room_rays():
    """Ray directions and empty-room distances, computed once (saves 1000 trig calls per scan)."""
    rays = []
    for i in range(RAYS):
        ang = i * 360 / RAYS
        th = math.radians(ang)
        s, c = math.sin(th), math.cos(th)                          # 0 deg points straight down (+y)
        hits = [3000 / c if c > 0.01 else 0,                         # floor
                4000 / s if s > 0.01 else 0,                         # right side wall
                -4000 / s if s < -0.01 else 0,                       # left side wall
                300 / -c if c < -0.01 else 0]                        # ceiling just above the lidar
        rays.append((ang, s, c, min([h for h in hits if h > 0] or [12000])))
    return rays


def fake_scene(t):
    """Everything touching the fake wall t seconds after start: a list of (x, y, radius) discs in mm.

    One 48 s loop covers the situations the installation must handle:
      0-4   nobody (time to learn the empty wall, also after a reload)
      4-16  one hand drawing a big figure eight over the whole image
      16-24 the four calibration corners, each held 1.4 s, lifted 0.6 s in between
      24-34 three hands at once; the third one drops out of one revolution in seven
      34-40 someone leaning on the wall: one wide blob that must NOT count as a touch
      40-48 a very fast swipe (up to ~7 m/s)
    """
    p = t % LOOP
    if p < 4:
        return []
    if p < 16:
        return [(2500 * math.sin(t * 0.7), 1650 + 900 * math.sin(t * 1.4), HAND)]
    if p < 24:
        corner, rest = divmod(p - 16, 2)
        return [(*FAKE_CORNERS[int(corner)], HAND)] if rest < 1.4 else []
    if p < 34:
        hands = [(-1800 + 600 * math.sin(t), 1200 + 400 * math.cos(t * 1.3), HAND),
                 (1500 + 500 * math.cos(t * 0.9), 1900 + 300 * math.sin(t * 1.7), HAND)]
        if int(t * 10) % 7:
            hands.append((300 * math.sin(t * 0.5), 2400, HAND))
        return hands
    if p < 40:
        return [(1200, 1500, 260)]
    return [(2800 * math.sin(t * 2.5), 1500, HAND)]


def _cast(s, c, wall, discs):
    """Distance along one ray to the nearest thing: the room, or the front of a disc."""
    r = wall
    for fx, fy, rad in discs:
        along = fx * s + fy * c                                      # distance to the disc centre along the ray
        off2 = fx * fx + fy * fy - along * along                     # squared distance of the centre from the ray
        if along > 0 and off2 < rad * rad:
            r = min(r, along - math.sqrt(rad * rad - off2))          # front edge, facing the lidar
    return r


def fake_scan(rays, t):
    """Distances of one fake revolution at t seconds (also used by test/pipeline.test.js)."""
    discs = fake_scene(t)
    tick = int(t * 10)
    d = [round(_cast(s, c, wall, discs) + hash((i, tick)) % 9 - 4)       # deterministic +/-4 mm jitter
         for i, (_, s, c, wall) in enumerate(rays)]
    # One stray reflection per revolution at a random angle: real sensors do this, and
    # the page must not turn it into a touch.
    stray = hash(('stray', tick)) % RAYS
    d[stray] = round(d[stray] * 0.7)
    return d


def read_fake():
    rays = _room_rays()
    angles = [round(a, 2) for a, _, _, _ in rays]
    t0 = time.monotonic()
    while True:
        publish({'a': angles, 'd': fake_scan(rays, time.monotonic() - t0), 'port': 'fake', 'fw': '-'})
        time.sleep(0.1)


def exit_with_parent():
    """Stop when the process that started us is gone (Vite killed, terminal closed), so no orphan
    bridge keeps the serial port and port 8010 busy for the next start."""
    parent = os.getppid()
    while os.getppid() == parent:
        time.sleep(1)
    os._exit(0)


# ─── HTTP ────────────────────────────────────────────────────────────────────

class BridgeServer(ThreadingHTTPServer):
    # daemon_threads lets Ctrl+C exit at once even with open /lidar/scan streams;
    # allow_reuse_address avoids "Address already in use" after a quick restart.
    daemon_threads = True
    allow_reuse_address = True


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):                                    # quiet: one line per request is noise
        pass

    def _send(self, status, body=b'', kind='application/json'):
        self.send_response(status)
        self.send_header('Content-Type', kind)
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        path = self.path.split('?', 1)[0]
        if path == '/lidar/calibration':
            try:
                with open(CALIBRATION, 'rb') as f:
                    return self._send(200, f.read())
            except FileNotFoundError:
                return self._send(200, b'{}')                       # nothing saved yet: not an error
        if path != '/lidar/scan':
            return self._send(404, b'{"error":"not found"}')
        self.send_response(200)
        self.send_header('Content-Type', 'text/event-stream')
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        seen = 0
        try:
            while True:
                # Wait for a new scan; after 5 s without one send an SSE comment, which keeps
                # the connection (and the proxy in front of it) open without faking a scan.
                with changed:
                    updated = changed.wait_for(lambda: latest['seq'] != seen, timeout=5)
                    seen, payload = latest['seq'], latest['payload']
                self.wfile.write(payload if updated and payload else b': keepalive\n\n')
                self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError):
            pass                                                     # page closed

    def do_PUT(self):
        if self.path.split('?', 1)[0] != '/lidar/calibration':
            return self._send(404, b'{"error":"not found"}')
        n = int(self.headers.get('Content-Length') or 0)
        if not 0 < n <= MAX_CALIBRATION_BYTES:
            return self._send(413, b'{"error":"calibration too large or empty"}')
        body = self.rfile.read(n)
        try:
            ok = isinstance(json.loads(body), dict)                  # the page checks the contents itself
        except ValueError:
            ok = False
        if not ok:
            return self._send(400, b'{"error":"not a JSON object"}')
        # Write to a temporary file and rename: a crash mid-write never leaves half a file.
        tmp = CALIBRATION + '.tmp'
        with open(tmp, 'wb') as f:
            f.write(body)
        os.replace(tmp, CALIBRATION)
        self._send(204)


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('--port', type=int, default=8010, help='http port (default 8010)')
    ap.add_argument('--host', default='127.0.0.1', help='address to listen on (default: this computer only)')
    ap.add_argument('--device', help='serial port, e.g. /dev/cu.usbserial-110 (default: auto)')
    ap.add_argument('--fake', action='store_true', help='simulated lidar, no hardware')
    args = ap.parse_args()
    # Daemon thread: it stops by itself when the HTTP server exits (Ctrl+C).
    threading.Thread(target=read_fake if args.fake else partial(read_lidar, args.device), daemon=True).start()
    threading.Thread(target=exit_with_parent, daemon=True).start()
    print(f'lidar bridge on http://{args.host}:{args.port}/lidar/scan' + ('  (fake lidar)' if args.fake else ''))
    try:
        BridgeServer((args.host, args.port), Handler).serve_forever()
    except KeyboardInterrupt:
        pass
