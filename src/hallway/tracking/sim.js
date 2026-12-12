// ─── Simulator: people walking past, some stopping in front of the wall ─────
// The provider for ?kinect=sim and Shift+K: the same messages as the Kinect bridge, so everything
// after tracking.js runs as with a real sensor. From WallDemoKinect (src/kinect.js), unchanged.
// Camera space as the Kinect: metres, x to the sensor's left (= the right of someone facing the wall),
// y up, z away from the sensor. u, v as in its (mirrored) depth/infrared image.
const FX = 365, CX = 256, CY = 212;   // approximate depth camera intrinsics of the Kinect v2
const EDGE = 2.4, PERIOD = 26;         // they appear at ±EDGE m; each repeats its walk every PERIOD s
const PEOPLE = [
	{ dir: 1, z: 2.4, stopX: -0.5, stand: 7, speed: 1.1, offset: 0 },
	{ dir: -1, z: 3.1, stopX: 1.0, stand: 5, speed: 1.3, offset: 11 },
	{ dir: 1, z: 1.9, stopX: null, stand: 0, speed: 1.6, offset: 18 },   // never stops: pure wind
];

// x of person p at time t, or null while out of view
function simX(p, t) {
	const tau = (t + p.offset) % PERIOD, start = -EDGE * p.dir;
	const walkIn = p.stopX === null ? Infinity : (p.stopX - start) * p.dir / p.speed;
	if (tau < walkIn) return start + p.dir * p.speed * tau;
	if (tau < walkIn + p.stand) return p.stopX + 0.02 * Math.sin(tau * 1.7);   // standing still sways a little
	const x = start + p.dir * p.speed * (tau - p.stand);
	return Math.abs(x) > EDGE ? null : x;
}

export function simFrame(t) {
	const bodies = [];
	PEOPLE.forEach((p, slot) => {
		const x = simX(p, t);
		if (x === null || Math.abs(x) > EDGE) return;
		const jitter = 0.006 * Math.sin(t * 37 + slot * 5);   // the Kinect's joint noise is about a centimetre
		const z = p.z + jitter, y = 0.15;
		bodies.push({ slot, id: String(72057594037927001 + slot), p: [x + jitter, y, z], uv: [(CX + FX * x / z) / 512, (CY - FX * y / z) / 424] });
	});
	return { type: 'frame', sim: true, t, available: true, bodies };
}

// A rough infrared image: a dim room, the floor brighter toward the sensor, people as bright figures
// (near objects reflect more of the Kinect's own infrared light).
const IR_W = 256, IR_H = 212;
let irPixels = null;
export function simIr(bodies) {
	irPixels = irPixels || new Uint8Array(IR_W * IR_H);
	for (let y = 0; y < IR_H; y++) {
		const base = y > IR_H * 0.55 ? 30 + (y - IR_H * 0.55) * 0.5 : 22;
		irPixels.fill(base, y * IR_W, (y + 1) * IR_W);
	}
	for (const b of bodies) {
		const cx = b.uv[0] * IR_W, cy = b.uv[1] * IR_H, s = 95 / b.p[2], light = Math.min(255, 420 / b.p[2]);
		// torso + legs as an ellipse, the head as a circle above it
		for (let y = Math.floor(cy - 1.1 * s); y < cy + 1.3 * s; y++) for (let x = Math.floor(cx - 0.5 * s); x < cx + 0.5 * s; x++) {
			if (x < 0 || x >= IR_W || y < 0 || y >= IR_H) continue;
			const body = ((x - cx) / (0.22 * s)) ** 2 + ((y - cy - 0.15 * s) / (1.1 * s)) ** 2 < 1;
			const head = (x - cx) ** 2 + (y - cy + 0.95 * s) ** 2 < (0.13 * s) ** 2;
			if (body || head) irPixels[y * IR_W + x] = light;
		}
	}
	return { type: 'ir', sim: true, w: IR_W, h: IR_H, pixels: irPixels };
}

// The provider: 30 frames a second, the infrared image ~10 a second while the debug view asks, like
// the bridge. io.handle = tracking.js's message handler.
export function startSim(io) {
	const t0 = performance.now();
	let n = 0, preview = false;
	const timer = setInterval(() => {
		const frame = simFrame((performance.now() - t0) / 1000);
		io.handle(frame);
		if (preview && n++ % 3 === 0) io.handle(simIr(frame.bodies));
	}, 1000 / 30);
	return {
		send(cmd) {
			if (cmd.cmd === 'preview') preview = cmd.on;
		},
		stop: () => clearInterval(timer),
	};
}
