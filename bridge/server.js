// ─── LiDAR bridge ────────────────────────────────────────────────────────────
// Reads the RPLIDAR C1 (or the fake wall) and streams every revolution to the wall page.
// server/lidarBridge.js mounts it inside the Vite server, so `npm run dev` / `npm start` is
// still the only command and the page reads the lidar from its own origin.
//
//   GET /lidar/scan          Server-Sent Events, one message per revolution (~10 Hz):
//                            {"a": [deg, ...], "d": [mm, ...], "port": ..., "fw": ...}
//                            or {"error": "..."} while the lidar is missing; it retries every 2 s
//   GET /lidar/distance      Server-Sent Events, one message per reading of the ESP32's
//                            distance sensor (bridge/distance.js): {"cm": 123.4, "port": ...},
//                            {"near": true, "port": ...} from a presence firmware, or
//                            {"error": "..."}. Under /lidar/ too, so a remote bridge's
//                            proxy carries it.
//   GET /lidar/calibration   the saved wall calibration (JSON), {} if there is none
//   PUT /lidar/calibration   save it to bridge/calibration.json
//
// The bridge only reads the sensors. Background learning, touch detection, calibration maths
// and the "someone is near" threshold run in the page (src/lidar/), where they can be tuned
// live and unit-tested.
//
// On its own (e.g. on another computer, then LIDAR=http://that-computer:8010 on the wall):
//   node bridge/server.js [--fake] [--device /dev/cu.usbserial-110] [--sensor off|/dev/cu.…]
//                         [--port 8010] [--host 127.0.0.1]

import { readFile, rename, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

import { findSensorPort, openSensor } from './distance.js';
import { fakeDistance, fakeScan, roomRays } from './fake.js';
import { findPort, openLidar } from './lidar.js';

const CALIBRATION = fileURLToPath(new URL('calibration.json', import.meta.url));   // default place
const MAX_CALIBRATION_BYTES = 4096; // a calibration is ~300 bytes; anything bigger is not one
const RETRY_MS = 2000;              // wait before looking for a sensor again
const KEEPALIVE_MS = 5000;          // SSE comment that keeps an idle stream (and any proxy) open
const FAKE_MS = 100;                // the fake lidar turns at 10 Hz, like the C1

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const round2 = (x) => Math.round(x * 100) / 100;

// device: the lidar's serial port, empty = auto-detect. sensor: the ESP32's, empty =
// auto-detect, 'off' = none. fake: simulated wall and visitor, no hardware.
// calibration: where the wall calibration is saved (the Electron app keeps it in its user folder).
export function createBridge({ device = '', sensor = '', fake = false, calibration = CALIBRATION } = {}) {
	const scans = createStream();
	const distances = createStream();
	let stopped = false;
	let lidar = null;
	let esp = null;

	// The ESP32's port, '' if there is none. A failing port search counts as "not found": the
	// loops must keep running.
	async function sensorPort() {
		if (sensor === 'off') return '';
		return sensor || (await findSensorPort().catch(() => null)) || '';
	}

	// Keep reading; on any error (unplugged, no answer) report it and retry, so replugging just works.
	async function readLidar() {
		while (!stopped) {
			const path = device || (await findPort(await sensorPort()).catch(() => null));
			if (!path) scans.publish({ error: 'no lidar found: plug it in with the USB-A cable' });
			else {
				try {
					lidar = await openLidar(path);
					if (stopped) break;
					const { firmware } = await lidar.info();
					// Two compact parallel arrays keep the 10 Hz JSON small (~6 kB per revolution).
					await lidar.scan((a, d) =>
						scans.publish({ a: a.map(round2), d: d.map(Math.round), port: path, fw: firmware }));
				} catch (err) {
					if (!stopped) scans.publish({ error: `${path}: ${err.message}` });
				} finally {
					lidar?.close();
					lidar = null;
				}
			}
			await sleep(RETRY_MS);
		}
	}

	// The same for the distance sensor, on its own loop: either one can be missing.
	async function readSensor() {
		while (!stopped) {
			const path = await sensorPort();
			if (!path) distances.publish({ error: 'no distance sensor found: plug in the ESP32' });
			else {
				try {
					esp = await openSensor(path);
					if (stopped) break;
					await esp.read((reading) => distances.publish({ ...reading, port: path }));
				} catch (err) {
					if (!stopped) distances.publish({ error: `${path}: ${err.message}` });
				} finally {
					esp?.close();
					esp = null;
				}
			}
			await sleep(RETRY_MS);
		}
	}

	const timers = [setInterval(() => {
		scans.keepalive();
		distances.keepalive();
	}, KEEPALIVE_MS)];
	if (fake) {
		const rays = roomRays();
		const angles = rays.map((r) => round2(r.angle));
		const t0 = performance.now();
		timers.push(setInterval(() => {
			const t = (performance.now() - t0) / 1000;
			scans.publish({ a: angles, d: fakeScan(rays, t), port: 'fake', fw: '-' });
			distances.publish({ cm: fakeDistance(t), port: 'fake' });
		}, FAKE_MS));
	} else {
		readLidar();
		if (sensor !== 'off') readSensor();
	}
	for (const t of timers) t.unref(); // never keep Node alive just for these

	async function saveCalibration(req, res) {
		const n = Number(req.headers['content-length']);
		if (!(n > 0 && n <= MAX_CALIBRATION_BYTES)) return reply(res, 413, { error: 'calibration too large or empty' });
		const chunks = [];
		for await (const chunk of req) chunks.push(chunk); // Node stops at Content-Length
		const body = Buffer.concat(chunks);
		let value = null;
		try {
			value = JSON.parse(body);
		} catch {
			// not JSON: answered below
		}
		// The page checks the contents itself; here only the shape and the size.
		if (!value || typeof value !== 'object' || Array.isArray(value)) return reply(res, 400, { error: 'not a JSON object' });
		// Write to a temporary file and rename: a crash mid-write never leaves half a file.
		await writeFile(`${calibration}.tmp`, body);
		await rename(`${calibration}.tmp`, calibration);
		reply(res, 204);
	}

	return {
		// Connect-style middleware: answers /lidar/*, passes everything else on.
		handle(req, res, next) {
			const path = req.url.split('?')[0];
			if (path === '/lidar/scan' && req.method === 'GET') return scans.open(req, res);
			if (path === '/lidar/distance' && req.method === 'GET') return distances.open(req, res);
			if (path === '/lidar/calibration' && req.method === 'GET') {
				readFile(calibration)
					.then((body) => reply(res, 200, body))
					.catch(() => reply(res, 200, {})); // nothing saved yet: not an error
				return;
			}
			if (path === '/lidar/calibration' && req.method === 'PUT') {
				saveCalibration(req, res).catch((err) => reply(res, 500, { error: err.message }));
				return;
			}
			if (path.startsWith('/lidar/')) return reply(res, 404, { error: 'not found' });
			next();
		},

		// Release the serial ports and close the streams (the pages reconnect to the next bridge).
		stop() {
			stopped = true;
			timers.forEach(clearInterval);
			lidar?.close();
			esp?.close();
			scans.end();
			distances.end();
		},
	};
}

// One Server-Sent Events stream. The last message goes at once to a page that connects.
function createStream() {
	const pages = new Set(); // open responses
	let latest = '';
	return {
		// JSON is encoded once per message, not once per page. A page that cannot keep up
		// (hung tab) skips messages instead of filling this process's memory.
		publish(msg) {
			latest = `data: ${JSON.stringify(msg)}\n\n`;
			for (const res of pages) if (!res.writableNeedDrain) res.write(latest);
		},
		open(req, res) {
			res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
			if (latest) res.write(latest);
			pages.add(res);
			req.on('close', () => pages.delete(res));
		},
		keepalive() {
			for (const res of pages) res.write(': keepalive\n\n');
		},
		end() {
			for (const res of pages) res.end();
			pages.clear();
		},
	};
}

function reply(res, status, body) {
	res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
	res.end(Buffer.isBuffer(body) ? body : body === undefined ? '' : JSON.stringify(body));
}

// ─── On its own ───
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	const { values } = parseArgs({
		options: {
			port: { type: 'string', default: '8010' },
			host: { type: 'string', default: '127.0.0.1' }, // this computer only
			device: { type: 'string', default: '' },
			sensor: { type: 'string', default: '' },
			fake: { type: 'boolean', default: false },
		},
	});
	const bridge = createBridge(values);
	createServer((req, res) => bridge.handle(req, res, () => reply(res, 404, { error: 'not found' })))
		.listen(Number(values.port), values.host, () => {
			console.log(`lidar bridge on http://${values.host}:${values.port}/lidar/scan${values.fake ? '  (fake lidar)' : ''}`);
		});
}
