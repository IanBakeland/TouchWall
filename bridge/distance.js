// ─── Distance sensor (ESP32) ─────────────────────────────────────────────────
// An ESP32 with an ultrasonic sensor (HC-SR04 type) stands by the wall, facing the room. It
// prints one line per reading over USB at 115200 baud, in one of two firmwares:
//
//   123.45       esp32/touchwall_distance: the distance in cm; 0 = no echo (nothing in range)
//   PRESENCE:1   Indi's presence firmware: it decides itself; 1 = someone there, 0 = nobody
//   BUTTON       the push button was pressed (not used by the wall)
//
// Like the lidar driver this only reads. For distances the page decides whether someone is
// near (src/lidar/presence.js), where the threshold is a panel slider.
//
// Quick hardware check: node bridge/distance.js

import { pathToFileURL } from 'node:url';

const BAUD = 115200;
const SILENT_MS = 3000; // a line every 0.1-1.1 s (pulseIn waits up to 1 s for an echo): silence = stalled
const MAX_CM = 1000;    // past any ultrasonic sensor's range: a garbled line, not a reading

// One line from the ESP32 -> { cm } or { near }, or null for anything else (BUTTON, the boot log).
export function parseLine(line) {
	const text = line.trim();
	const presence = /^PRESENCE:([01])$/.exec(text);
	if (presence) return { near: presence[1] === '1' };
	if (!/^\d+(\.\d+)?$/.test(text)) return null;
	const cm = Number(text);
	return cm <= MAX_CM ? { cm } : null;
}

// The sensor is the USB serial port that is not the lidar's CP2102N (vendor id 10C4): ESP32
// boards show up as Espressif's own USB (303A) or a CH34x / FTDI adapter. A board with a
// CP210x chip looks like the lidar: name its port then (SENSOR=, or "sensor" in settings.json).
export async function findSensorPort() {
	const { SerialPort } = await import('serialport');
	const port = (await SerialPort.list()).find((p) => p.vendorId && !/^10c4$/i.test(p.vendorId));
	// macOS lists the tty.* device; its cu.* twin opens without waiting for a carrier signal
	return port?.path.replace(/^\/dev\/tty\./, '/dev/cu.') ?? null;
}

// Opens the sensor on `path`. Rejects if the port cannot be opened. The tests pass
// serialport's SerialPortMock as `SerialPort`.
export async function openSensor(path, SerialPort) {
	// Loaded here, not at the top: the fake wall and the Pages build never load the native add-on.
	const serial = await import('serialport');
	SerialPort ??= serial.SerialPort;
	const port = new SerialPort({ path, baudRate: BAUD, autoOpen: false });
	await new Promise((resolve, reject) => port.open((err) => (err ? reject(err) : resolve())));
	const lines = port.pipe(new serial.ReadlineParser());

	let failure = null;
	let wake = () => {};
	const fail = (err) => {
		failure ??= err;
		wake();
	};
	// Without an 'error' listener Node would throw and take the whole server down on unplug.
	port.on('error', fail);
	port.on('close', () => fail(new Error('the sensor disconnected')));

	return {
		// Calls onReading({ cm } or { near }) for every reading. Never resolves: rejects when
		// the sensor is unplugged or goes silent.
		async read(onReading) {
			let last = Date.now();
			lines.on('data', (line) => {
				last = Date.now(); // any line, also BUTTON or the boot log, shows it is alive
				const reading = parseLine(line);
				if (reading) onReading(reading);
			});
			while (!failure) {
				await new Promise((resolve) => {
					wake = resolve;
					setTimeout(resolve, 500);
				});
				if (Date.now() - last > SILENT_MS) failure = new Error('the sensor stopped sending');
			}
			throw failure;
		},

		close() {
			fail(new Error('closed'));
			if (port.isOpen) port.close(() => {});
		},
	};
}

// ─── Hardware check ───
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	const path = process.argv[2] || (await findSensorPort());
	if (!path) {
		console.error('no distance sensor found: plug in the ESP32, or name its port: node bridge/distance.js /dev/cu.…');
		process.exit(1);
	}
	const sensor = await openSensor(path);
	console.log(`${path}: reading for 5 s`);
	setTimeout(() => {
		sensor.close();
		process.exit(0);
	}, 5000);
	const show = (r) => console.log('cm' in r ? `${r.cm} cm` : `someone there: ${r.near}`);
	await sensor.read(show).catch((err) => {
		console.error(err.message);
		process.exit(1);
	});
}
