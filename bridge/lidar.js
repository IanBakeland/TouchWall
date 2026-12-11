// ─── RPLIDAR C1 driver ───────────────────────────────────────────────────────
// The Slamtec serial protocol over USB, in Node with the `serialport` package.
//
// Protocol (standard scan): send A5 20, the lidar answers with a 7-byte descriptor and then
// streams 5-byte measurement nodes:
//
//   byte 0    quality << 2 | !S << 1 | S     S = first node of a new revolution
//   byte 1    angle_q6 bits 0..6 << 1 | 1    bit 0 is a check bit, always 1
//   byte 2    angle_q6 bits 7..14            angle in degrees = angle_q6 / 64
//   byte 3-4  distance_q2 (little endian)    distance in mm = distance_q2 / 4
//
// Quick hardware check: node bridge/lidar.js

import { readdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const BAUD = 460800;
const STOP = 0x25;
const SCAN = 0x20;
const INFO = 0x50;
const HEALTH = 0x52;
const ANSWER_MS = 1000;  // a command's descriptor arrives within a few ms; 1 s means no lidar
const SPIN_UP_MS = 3000; // the motor needs ~1-2 s before the first node; silence after that = stalled
const SETTLE_MS = 50;    // after STOP, let in-flight bytes arrive before flushing them

// One 5-byte node at `i` -> { start, quality, angle, dist }, or null if it fails its checks
// (S and !S must differ, the check bit must be 1): then the bytes are misaligned.
export function parseNode(b, i = 0) {
	const s = b[i] & 1;
	if (s === ((b[i] >> 1) & 1) || !(b[i + 1] & 1)) return null;
	return {
		start: s === 1,
		quality: b[i] >> 2,
		angle: ((b[i + 1] >> 1) | (b[i + 2] << 7)) / 64,
		dist: (b[i + 3] | (b[i + 4] << 8)) / 4,
	};
}

// Match the usual USB-serial adapter names on macOS (cu.*) and Linux (ttyUSB*). Windows has no
// /dev: there serialport lists the COM ports, and the lidar is the one with the Silicon Labs
// CP2102N chip (USB vendor id 10C4). `exclude`: the distance sensor's port, which can have
// the same kind of name (an ESP32 with a CH340 is a cu.usbserial too).
export async function findPort(exclude = '') {
	if (process.platform === 'win32') {
		const { SerialPort } = await import('serialport');
		const ports = await SerialPort.list();
		return ports.find((p) => /^10c4$/i.test(p.vendorId ?? '') && p.path !== exclude)?.path ?? null;
	}
	const paths = readdirSync('/dev')
		.filter((n) => /^(cu\.usbserial|cu\.SLAB_USBtoUART|ttyUSB)/.test(n))
		.map((n) => `/dev/${n}`)
		.filter((p) => p !== exclude);
	return paths.sort()[0] ?? null;
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Opens the lidar on `path`. Rejects if the port cannot be opened. The tests pass
// serialport's SerialPortMock as `SerialPort`.
export async function openLidar(path, SerialPort) {
	// Loaded here, not at the top: the native add-on is only needed with a real sensor, so the
	// fake wall and the GitHub Pages build never load it.
	SerialPort ??= (await import('serialport')).SerialPort;
	const port = new SerialPort({ path, baudRate: BAUD, autoOpen: false });
	await new Promise((resolve, reject) => port.open((err) => (err ? reject(err) : resolve())));

	let buf = Buffer.alloc(0);
	let onData = null; // the one consumer of incoming bytes (a request, or the scan loop)
	let failure = null;
	let wake = () => {};
	port.on('data', (chunk) => {
		buf = buf.length ? Buffer.concat([buf, chunk]) : chunk;
		onData?.();
		wake();
	});
	// Without an 'error' listener Node would throw and take the whole server down on unplug.
	const fail = (err) => {
		failure ??= err ?? new Error('the lidar disconnected');
		wake();
	};
	port.on('error', fail);
	port.on('close', () => fail());

	const send = (cmd) => new Promise((resolve, reject) =>
		port.write(Buffer.from([0xa5, cmd]), (err) => (err ? reject(err) : resolve())));

	// Wait until `n` bytes are buffered or `ms` passed, then take up to `n`.
	async function read(n, ms) {
		const end = Date.now() + ms;
		while (buf.length < n && !failure && Date.now() < end) {
			await new Promise((resolve) => {
				wake = resolve;
				setTimeout(resolve, end - Date.now());
			});
		}
		if (failure) throw failure;
		const out = buf.subarray(0, n);
		buf = buf.subarray(n);
		return out;
	}

	// Stop any running scan and flush, so the answer to `cmd` starts at byte 0.
	async function request(cmd, n) {
		onData = null;
		await send(STOP);
		await wait(SETTLE_MS);
		await new Promise((resolve) => port.flush(() => resolve()));
		buf = Buffer.alloc(0);
		await send(cmd);
		// Every answer starts with a 7-byte descriptor (A5 5A ...), then n payload bytes.
		const r = await read(7 + n, ANSWER_MS);
		if (r[0] !== 0xa5 || r[1] !== 0x5a) {
			throw new Error(`no answer from the lidar (got ${r.toString('hex') || 'nothing'}); ` +
				'check the USB-A cable and port');
		}
		return r.subarray(7);
	}

	return {
		async info() {
			const d = await request(INFO, 20);
			return {
				model: d[0],
				firmware: `${d[2]}.${String(d[1]).padStart(2, '0')}`,
				hardware: d[3],
				serial: d.subarray(4, 20).toString('hex').toUpperCase(),
			};
		},

		async health() {
			const d = await request(HEALTH, 3);
			return ['good', 'warning', 'error'][d[0]] ?? d[0];
		},

		// Calls onRevolution(angles, dists) once per full turn; 0 mm (no return) is dropped.
		// Never resolves: rejects when the lidar is unplugged or stops sending.
		async scan(onRevolution) {
			await request(SCAN, 0); // descriptor only, nodes follow
			let angles = [];
			let dists = [];
			let lastNode = Date.now();
			// Nodes are parsed as the bytes arrive, so a revolution is published with no delay.
			onData = () => {
				let i = 0;
				for (; buf.length - i >= 5; i++) {
					const node = parseNode(buf, i);
					if (!node) continue; // out of sync: try the next byte as a node boundary
					lastNode = Date.now();
					if (node.start && angles.length) {
						onRevolution(angles, dists);
						angles = [];
						dists = [];
					}
					// 0 mm means no reflection (too far or absorbed)
					if (node.dist > 0) {
						angles.push(node.angle);
						dists.push(node.dist);
					}
					i += 4;
				}
				buf = buf.subarray(i);
			};
			onData();
			while (!failure) {
				await new Promise((resolve) => {
					wake = resolve;
					setTimeout(resolve, 500);
				});
				if (Date.now() - lastNode > SPIN_UP_MS) failure = new Error('the lidar stopped sending');
			}
			onData = null;
			throw failure;
		},

		// Stop the motor if the lidar is still there, then release the port.
		close() {
			onData = null;
			failure ??= new Error('closed');
			wake();
			if (!port.isOpen) return;
			port.write(Buffer.from([0xa5, STOP]), () => port.close(() => {}));
		},
	};
}

// ─── Hardware check ───
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	const path = await findPort();
	if (!path) {
		console.error('no lidar port found (/dev/cu.usbserial-*, or a CP2102N COM port); use the USB-A cable');
		process.exit(1);
	}
	const lidar = await openLidar(path);
	console.log(path, await lidar.info(), 'health:', await lidar.health());
	const t = Date.now();
	let turns = 0;
	await lidar.scan((angles, dists) => {
		if (++turns < 20) return;
		console.log(`20 revolutions in ${((Date.now() - t) / 1000).toFixed(1)} s, last one: ${dists.length} points, ` +
			`${Math.min(...dists).toFixed(0)}-${Math.max(...dists).toFixed(0)} mm`);
		lidar.close();
		process.exit(0);
	}).catch((err) => {
		console.error(err.message);
		process.exit(1);
	});
}
