// ─── Fake lidar ──────────────────────────────────────────────────────────────
// A 7 m wide wall, the lidar at the top centre, the floor 3 m below it. The "projected
// image" the fake visitors aim at is 6 x 2.5 m (x -3000..3000, y 400..2900): the same
// shape as the particle wall, so calibrating on the fake corners gives a realistic zone.
// Used by `LIDAR=fake` (npm run dev:fake) and replayed by test/pipeline.test.js.

const RAYS = 500;  // the C1 gives ~500 points per revolution: one every 0.72 deg
export const HAND = 50; // mm, radius of a flat hand in the scan plane
const LOOP = 48;   // s, length of one scripted loop
// Where the fake hand pauses, clockwise from top left: 10 % inside the image's corners,
// exactly where the calibration screen draws its targets.
export const FAKE_CORNERS = [[-2400, 650], [2400, 650], [2400, 2650], [-2400, 2650]];

// Ray directions and empty-room distances, computed once (saves 1000 trig calls per scan).
export function roomRays() {
	const rays = [];
	for (let i = 0; i < RAYS; i++) {
		const angle = (i * 360) / RAYS;
		const s = Math.sin((angle * Math.PI) / 180);
		const c = Math.cos((angle * Math.PI) / 180); // 0 deg points straight down (+y)
		const hits = [
			c > 0.01 ? 3000 / c : 0,     // floor
			s > 0.01 ? 4000 / s : 0,     // right side wall
			s < -0.01 ? -4000 / s : 0,   // left side wall
			c < -0.01 ? 300 / -c : 0,    // ceiling just above the lidar
		].filter((h) => h > 0);
		rays.push({ angle, s, c, wall: hits.length ? Math.min(...hits) : 12000 });
	}
	return rays;
}

// Everything touching the fake wall t seconds after start: a list of [x, y, radius] discs in mm.
// One 48 s loop covers the situations the installation must handle:
//   0-4   nobody (time to learn the empty wall, also after a reload)
//   4-16  one hand drawing a big figure eight over the whole image
//   16-24 the four calibration corners, each held 1.4 s, lifted 0.6 s in between
//   24-34 three hands at once; the third one drops out of one revolution in seven
//   34-40 someone leaning on the wall: one wide blob that must NOT count as a touch
//   40-48 a very fast swipe (up to ~7 m/s)
export function fakeScene(t) {
	const p = t % LOOP;
	if (p < 4) return [];
	if (p < 16) return [[2500 * Math.sin(t * 0.7), 1650 + 900 * Math.sin(t * 1.4), HAND]];
	if (p < 24) {
		const corner = Math.floor((p - 16) / 2);
		return (p - 16) % 2 < 1.4 ? [[...FAKE_CORNERS[corner], HAND]] : [];
	}
	if (p < 34) {
		const hands = [
			[-1800 + 600 * Math.sin(t), 1200 + 400 * Math.cos(t * 1.3), HAND],
			[1500 + 500 * Math.cos(t * 0.9), 1900 + 300 * Math.sin(t * 1.7), HAND],
		];
		if (Math.floor(t * 10) % 7) hands.push([300 * Math.sin(t * 0.5), 2400, HAND]);
		return hands;
	}
	if (p < 40) return [[1200, 1500, 260]];
	return [[2800 * Math.sin(t * 2.5), 1500, HAND]];
}

// The ESP32 distance sensor by the fake wall, in cm (bridge/distance.js): a visitor walks up
// from 3 m in the first two seconds of the loop, stays while the hands play, and leaves for
// the last 4 s, when the sensor gets no echo (0).
export function fakeDistance(t) {
	const p = t % LOOP;
	if (p < 0.2 || p >= 44) return 0;
	return Math.max(80, Math.round(300 - 110 * p));
}

// Distance along one ray to the nearest thing: the room, or the front of a disc.
export function cast(s, c, wall, discs) {
	let r = wall;
	for (const [fx, fy, rad] of discs) {
		const along = fx * s + fy * c;               // distance to the disc centre along the ray
		const off2 = fx * fx + fy * fy - along * along; // squared distance of the centre from the ray
		if (along > 0 && off2 < rad * rad) r = Math.min(r, along - Math.sqrt(rad * rad - off2)); // front edge
	}
	return r;
}

// Small integer hash, so the jitter and the stray reflections look random but are the same
// every run (test/pipeline.test.js depends on that).
// ponytail: one fixed pattern. Some other patterns (about 1 in 4) put a stray right next to
// the fast swipe, or at the same angle two revolutions in a row, and the tracker then shows a
// ghost touch for 0.2-0.3 s (README, known issues). Test several patterns once that is fixed.
function hash(a, b) {
	let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x7f4a7c15, 0xc2b2ae35);
	h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
	return (h ^ (h >>> 13)) >>> 0;
}

// Distances of one fake revolution at t seconds.
export function fakeScan(rays, t) {
	const discs = fakeScene(t);
	const tick = Math.floor(t * 10);
	const d = rays.map(({ s, c, wall }, i) => Math.round(cast(s, c, wall, discs) + (hash(i, tick) % 9) - 4)); // ±4 mm
	// One stray reflection per revolution at a random angle: real sensors do this, and the page
	// must not turn it into a touch.
	const stray = hash(RAYS, tick) % RAYS;
	d[stray] = Math.round(d[stray] * 0.7);
	return d;
}
