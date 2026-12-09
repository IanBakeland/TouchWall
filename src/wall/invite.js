// The call to touch: after a quiet spell with no hand on the wall, a hand made of dots (like
// the particles), a fist touching the wall with its index finger, with a slowly widening ring
// of dots fades in on the left, stays a few seconds, fades out, and after a pause appears on
// the right, and so on. A weak touch sits under it, so the particles gather a little there:
// the wall itself shows what a touch does. The first real touch sends it away; it comes
// back after the next quiet spell.
//
// The hand, ring and dark patch are the call to touch of aaw-virtual-demo
// (js/interaction/touchwall.js, drawCta / drawRing / drawShade), without its line of text,
// with a pointing finger instead of its open hand, and bolder (bigger, whiter dots, a
// stronger ring) so it stays clear on a projection.
// The demo follows a sensed visitor; this wall cannot see who stands in front of it, so it
// alternates sides instead.

const SHOW = 5; // seconds visible per appearance
const GAP = 5; // seconds hidden between appearances
const FADE = 1; // seconds to fade in and out (inside SHOW)
const FADE_OUT = 0.3; // seconds: gone almost at once when someone touches
const INK = '#fff'; // pure white (the demo uses ivory): projected light needs every bit of contrast
const hash = (i) => { const x = Math.sin(i * 12.9898) * 43758.5453; return x - Math.floor(x); }; // fixed jitter

// Draw the dot hand (512 x 440) and the ring (256 x 256) once, as in the demo: the hand
// silhouette on an offscreen canvas, sampled on a jittered 10 px grid. The hand is a fist
// with only the index finger out; style.css centres it in the ring.
export function drawInvite(hand, ring) {
	const sh = Object.assign(document.createElement('canvas'), { width: hand.width, height: hand.height });
	const s = sh.getContext('2d');
	s.fillStyle = '#fff';
	const rr = (x, y, w, h, r = w / 2) => { s.beginPath(); s.roundRect(x, y, w, h, r); s.fill(); };
	rr(238, 136, 38, 134); // the index finger, straight up (top on the dot grid, so its tip reads round)
	rr(226, 250, 150, 130, 46); // the fist
	[[278, 216], [312, 224], [345, 238]].forEach(([x, top]) => rr(x, top, 34, 84)); // the curled fingers' knuckles
	s.save(); s.translate(244, 352); s.rotate(-0.42); rr(-19, -118, 38, 124); s.restore(); // the thumb, along the side
	const shape = s.getImageData(0, 0, hand.width, hand.height).data;
	const g = hand.getContext('2d');
	g.fillStyle = INK;
	for (let y = 40, i = 0; y < 400; y += 10) for (let x = 120; x < 400; x += 10, i++) {
		const px = x + (hash(i) - 0.5) * 5, py = y + (hash(i + 0.5) - 0.5) * 5;
		if (shape[((py | 0) * hand.width + (px | 0)) * 4 + 3] < 128) continue;
		g.globalAlpha = 0.8 + 0.2 * hash(i + 0.25);
		g.beginPath(); g.arc(px, py, 3.4, 0, Math.PI * 2); g.fill();
	}

	const r = ring.getContext('2d');
	r.fillStyle = INK;
	for (let i = 0; i < 40; i++) {
		const t = (i / 40) * Math.PI * 2;
		r.beginPath(); r.arc(128 + Math.cos(t) * 112, 128 + Math.sin(t) * 112, 4, 0, Math.PI * 2); r.fill();
	}
}

// el = the #invite element, canvas = the particle canvas, cfg = shared touch config, read live.
export function createInvite(el, canvas, cfg) {
	let idle = 0; // seconds since the last real touch
	let a = 0; // visibility 0..1
	let shown = -1; // number of the current appearance
	let x = 0; // its spot on the wall, metres from the centre (y = 0)

	function hide() {
		a = 0;
		el.style.opacity = '0';
	}

	return {
		// touching = a real hand on the wall this frame, wall = visible wall {x, y} in metres.
		// Returns the invite's own touch {x, y, s} in wall metres, or null.
		update(dt, touching, wall) {
			idle = touching ? 0 : idle + dt;
			const t = idle - cfg.inviteAfter; // time into the cycle
			if (t >= 0) {
				const n = Math.floor(t / (SHOW + GAP));
				const u = t - n * (SHOW + GAP);
				if (n !== shown) {
					// left first, then right, ...; a little further in or out each time
					shown = n;
					x = (n % 2 ? 1 : -1) * wall.x * (0.2 + 0.15 * Math.random());
				}
				a = u < SHOW ? Math.max(0, Math.min(1, u / FADE, (SHOW - u) / FADE)) : 0;
			} else {
				shown = -1;
				if (a === 0) return null;
				a = Math.max(0, a - dt / FADE_OUT);
			}

			const r = canvas.getBoundingClientRect();
			const px = r.left + (x / wall.x + 0.5) * r.width;
			const py = r.top + 0.5 * r.height;
			// pixels per metre of the demo's layout, times the size knob
			el.style.setProperty('--m', `${((r.width / wall.x) * cfg.inviteScale).toFixed(2)}px`);
			el.style.transform = `translate(${px.toFixed(1)}px, ${py.toFixed(1)}px)`;
			el.style.opacity = a.toFixed(3);
			// the visitor's touch takes over: no invite touch while a hand is on the wall
			return t >= 0 && a > 0 ? { x, y: 0, s: a * cfg.inviteStrength } : null;
		},
		// leaving the live stage: hide, and wait the full quiet spell again when it comes back
		reset() {
			idle = 0;
			shown = -1;
			hide();
		},
	};
}
