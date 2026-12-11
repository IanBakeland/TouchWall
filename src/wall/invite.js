// The call to touch: when the ESP32 distance sensor sees someone arrive (src/lidar/presence.js),
// the web tears open in front of the sensor for cfg.inviteHold seconds and the instruction
// (cfg.inviteText) appears inside it, drawn like the innovation words. Then the hole closes
// again at the particles' own speed (only their targets moved: particles.wgsl). It comes once
// per arrival; a real touch ends it at once.
//
// Plain logic without the DOM or three.js: main.js feeds it, engine.js draws it.

const RISE = 0.6;       // seconds for the push to reach full strength (the springs add their own ease)
const TEXT_DELAY = 0.6; // the words appear once the hole has started to open ...
const TEXT_IN = 1;      // ... over this many seconds
const TEXT_OUT = 0.8;   // and fade while it closes
const BREATH = 2.4;     // seconds per breath: the words dim a little and come back, unlike
const DIM = 0.3;        // ... the calm material names, so they read as a call

const clamp01 = (v) => Math.min(1, Math.max(0, v));

// cfg = shared touch config (inviteHold, inviteX, inviteRadius), read live.
export function createInvite(cfg) {
	let wasNear = false;
	let age = -1; // seconds since this call started, -1 = none

	return {
		// touching = a real hand on the wall, near = someone in front of the sensor, wall = visible
		// wall {x, y} in metres. Returns { x, y, s, r, text } (hole centre and radius in metres,
		// hole strength and text opacity 0..1), or null.
		update(dt, touching, near, wall) {
			if (near && !wasNear && !touching) age = 0; // someone arrived
			wasNear = near;
			if (age < 0) return null;
			age += dt;
			if (touching) age = Math.max(age, cfg.inviteHold); // they got it: close now
			if (age >= cfg.inviteHold + TEXT_OUT) {
				age = -1;
				return null;
			}
			return {
				x: (cfg.inviteX - 0.5) * wall.x, // in front of the sensor
				y: 0,
				s: age < cfg.inviteHold ? clamp01(age / RISE) : 0,
				r: cfg.inviteRadius,
				text: clamp01(Math.min((age - TEXT_DELAY) / TEXT_IN, (cfg.inviteHold + TEXT_OUT - age) / TEXT_OUT))
					* (1 - DIM * (0.5 - 0.5 * Math.cos((2 * Math.PI * Math.max(0, age - TEXT_DELAY - TEXT_IN)) / BREATH))),
			};
		},
		// leaving the live stage: drop it; someone already standing there counts as arriving
		reset() {
			age = -1;
			wasNear = false;
		},
	};
}
