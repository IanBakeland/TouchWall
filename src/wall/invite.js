// The call to touch: when someone stands near the wall (the ESP32 distance sensor,
// src/lidar/presence.js) and nobody has touched it for a moment, "touch the wall" fades in
// over a dark patch in front of the sensor. A weak touch sits under it, so the particles open
// into a ring around the words: the wall itself shows what a touch does. The first real touch
// sends it away; it comes back when the hand has been off the wall for cfg.inviteAfter
// seconds and someone is still there, and fades out when they walk away.

const FADE = 1;       // seconds to fade in, and out when the visitor walks away
const FADE_OUT = 0.3; // seconds: gone almost at once when someone touches

// el = the #invite element, canvas = the particle canvas, cfg = shared touch config, read live.
export function createInvite(el, canvas, cfg) {
	let idle = 0; // seconds since the last real touch
	let a = 0;    // visibility 0..1

	return {
		// touching = a real hand on the wall this frame, near = someone in front of the sensor,
		// wall = visible wall {x, y} in metres.
		// Returns the invite's own touch {x, y, s} in wall metres, or null.
		update(dt, touching, near, wall) {
			idle = touching ? 0 : idle + dt;
			const show = near && idle >= cfg.inviteAfter;
			const was = a;
			a = Math.max(0, Math.min(1, a + (show ? dt / FADE : -dt / (touching ? FADE_OUT : FADE))));
			if (a === 0) {
				if (was > 0) el.style.opacity = '0';
				return null;
			}

			const x = (cfg.inviteX - 0.5) * wall.x; // in front of the sensor, metres from the centre
			const r = canvas.getBoundingClientRect();
			const px = r.left + cfg.inviteX * r.width;
			const py = r.top + 0.5 * r.height;
			// pixels per metre, times the size knob
			el.style.setProperty('--m', `${((r.width / wall.x) * cfg.inviteScale).toFixed(2)}px`);
			el.style.transform = `translate(${px.toFixed(1)}px, ${py.toFixed(1)}px)`;
			el.style.opacity = a.toFixed(3);
			// the visitor's touch takes over: no invite touch once a hand has been on the wall
			return idle >= cfg.inviteAfter ? { x, y: 0, s: a * cfg.inviteStrength } : null;
		},
		// leaving the live stage: hide, and wait the full quiet spell again when it comes back
		reset() {
			idle = 0;
			a = 0;
			el.style.opacity = '0';
		},
	};
}
