// The bridge: decoding the lidar's 5-byte scan nodes, the drivers (lidar, ESP32 distance
// sensor) on a mock serial port, and the fake wall's ray casting and scripted visitors.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { SerialPortMock } from 'serialport';

import { openLidar, parseNode } from '../bridge/lidar.js';
import { openSensor, parseLine } from '../bridge/distance.js';
import { cast, FAKE_CORNERS, fakeDistance, fakeScene, HAND } from '../bridge/fake.js';

const node = (start, quality, angle, dist) => {
	const q6 = Math.round(angle * 64);
	const q2 = Math.round(dist * 4);
	return [quality << 2 | (start ? 0 : 1) << 1 | (start ? 1 : 0), (q6 & 0x7f) << 1 | 1, q6 >> 7, q2 & 0xff, q2 >> 8];
};

test('scan nodes decode to angle in degrees and distance in mm', () => {
	assert.deepEqual(parseNode(node(true, 47, 123.5, 1234.25)), { start: true, quality: 47, angle: 123.5, dist: 1234.25 });
	assert.deepEqual(parseNode(node(false, 10, 359, 12000)), { start: false, quality: 10, angle: 359, dist: 12000 });
	assert.deepEqual(parseNode([0, 0, ...node(false, 0, 0, 0)], 2), { start: false, quality: 0, angle: 0, dist: 0 });
});

test('misaligned bytes fail the checks', () => {
	const bad = node(false, 10, 10, 10);
	bad[1] &= 0xfe;
	assert.equal(parseNode(bad), null, 'check bit missing');
	assert.equal(parseNode([0b11, 1, 0, 0, 0]), null, 'S and !S both set');
});

// A lidar on serialport's mock port: it answers INFO and SCAN like the C1 does.
class MockLidar extends SerialPortMock {
	constructor(opts) {
		super(opts);
		MockLidar.last = this;
	}

	write(data, cb) {
		const answer = {
			0x50: [0xa5, 0x5a, 20, 0, 0, 0, 4, 0x41, 1, 1, 18, ...Array(16).fill(0xab)],
			0x20: [0xa5, 0x5a, 5, 0, 0, 0x40, 0x81,
				...node(true, 47, 0, 1000), ...node(false, 47, 90, 2000), 0x42, // one stray byte: out of sync
				...node(false, 0, 180, 0), // no reflection: dropped
				...node(true, 47, 1, 1500), ...node(false, 47, 181, 2500),
				...node(true, 47, 2, 1000)],
		}[data[1]];
		if (answer) setTimeout(() => this.port.emitData(Buffer.from(answer)), 5);
		return super.write(data, cb);
	}
}

test('the driver reads info and whole revolutions, and fails when the lidar goes away', async () => {
	SerialPortMock.binding.createPort('/dev/cu.usbserial-mock');
	const lidar = await openLidar('/dev/cu.usbserial-mock', MockLidar);
	assert.deepEqual(await lidar.info(), { model: 0x41, firmware: '1.01', hardware: 18, serial: 'AB'.repeat(16) });

	const turns = [];
	const scanning = lidar.scan((a, d) => {
		turns.push([a, d]);
		if (turns.length === 2) lidar.close();
	});
	await assert.rejects(scanning, /closed/);
	assert.deepEqual(turns, [[[0, 90], [1000, 2000]], [[1, 181], [1500, 2500]]]);
	SerialPortMock.binding.reset();
});

test('unplugging the lidar mid-scan rejects the scan, so the bridge can report it and retry', async () => {
	SerialPortMock.binding.createPort('/dev/cu.usbserial-mock');
	const lidar = await openLidar('/dev/cu.usbserial-mock', MockLidar);
	const scanning = lidar.scan(() => MockLidar.last.close());
	await assert.rejects(scanning, /disconnected/);
	SerialPortMock.binding.reset();
});

test('ESP32 lines: distances in cm or a presence verdict, anything else is not a reading', () => {
	assert.deepEqual(parseLine('123.45\r'), { cm: 123.45 }, 'Serial.println ends with \\r\\n');
	assert.deepEqual(parseLine('0.00'), { cm: 0 }, 'no echo');
	assert.deepEqual(parseLine('PRESENCE:1\r'), { near: true }, "Indi's firmware: someone there");
	assert.deepEqual(parseLine('PRESENCE:0'), { near: false });
	assert.equal(parseLine('PRESENCE:2'), null);
	assert.equal(parseLine('BUTTON'), null);
	assert.equal(parseLine('rst:0x1 (POWERON),boot:0x8'), null, 'the boot log');
	assert.equal(parseLine('0x1'), null);
	assert.equal(parseLine('-5'), null);
	assert.equal(parseLine('99999'), null, 'out of any sensor range: garbled');
});

// An ESP32 on serialport's mock port; `last` is the open one, to send its lines.
class MockEsp extends SerialPortMock {
	constructor(opts) {
		super(opts);
		MockEsp.last = this;
	}
}

test('the sensor driver passes readings on, also a line split over two chunks', async () => {
	SerialPortMock.binding.createPort('/dev/cu.usbmodem-mock');
	const sensor = await openSensor('/dev/cu.usbmodem-mock', MockEsp);
	const seen = [];
	const reading = sensor.read((r) => {
		seen.push(r);
		if (seen.length === 2) sensor.close();
	});
	for (const chunk of ['48.', '20\r\nBUTTON\r\n', 'PRESENCE:1\r\n']) MockEsp.last.port.emitData(chunk);
	await assert.rejects(reading, /closed/);
	assert.deepEqual(seen, [{ cm: 48.2 }, { near: true }]);
	SerialPortMock.binding.reset();
});

test('unplugging the ESP32 rejects the read, so the bridge can report it and retry', async () => {
	SerialPortMock.binding.createPort('/dev/cu.usbmodem-mock');
	const sensor = await openSensor('/dev/cu.usbmodem-mock', MockEsp);
	const reading = sensor.read(() => {});
	MockEsp.last.close();
	await assert.rejects(reading, /disconnected/);
	SerialPortMock.binding.reset();
});

test('fake wall: rays stop at the front of a hand, and the script runs its phases', () => {
	// straight down (s=0, c=1) onto a hand 1 m below: the ray stops at its front edge
	assert.equal(cast(0, 1, 3000, [[0, 1000, 50]]), 950);
	assert.equal(cast(0, 1, 3000, [[500, 1000, 50]]), 3000, 'a ray that misses the hand reaches the floor');
	assert.equal(cast(0, 1, 3000, [[0, -1000, 50]]), 3000, 'nothing behind the lidar');
	assert.deepEqual(fakeScene(1), [], 'the loop starts with an empty wall to learn');
	assert.deepEqual(fakeScene(16.5), [[...FAKE_CORNERS[0], HAND]]);
	assert.deepEqual(fakeScene(17.6), []);
	assert.ok(fakeScene(25.05).length === 3 && fakeScene(25.25).length === 2, 'the third hand drops out now and then');
	assert.ok(fakeScene(36)[0][2] > 200, 'the leaning person is one wide blob');
	assert.equal(fakeDistance(0.1), 0, 'nobody in front of the sensor at the start');
	assert.equal(fakeDistance(1), 190, 'a visitor walking up');
	assert.equal(fakeDistance(30), 80, 'and staying');
	assert.equal(fakeDistance(45), 0, 'gone for the last seconds of the loop');
});
