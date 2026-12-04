// "Touch me": after a quiet spell with no hand on the wall, a small call to touch drifts
// slowly over it, left and right. A weak touch rides along under it, so the particles gather
// a little where it is: the wall itself shows what a touch does. The first real touch sends
// it away; it comes back after the next quiet spell.
//
// Same idea as the call to touch in aaw-virtual-demo (js/interaction/touchwall.js), but the
// wall cannot see who stands in front of it, so it wanders instead of following a visitor.
//
// el = the #invite element, canvas = the particle canvas, cfg = shared touch config, read live.

const FADE_IN = 1.5; // seconds
const FADE_OUT = 0.3; // seconds: gone almost at once when someone touches

export function createInvite(el, canvas, cfg) {
	let idle = 0; // seconds since the last real touch
	let a = 0; // visibility 0..1
	let t = 0; // time along the path

	function hide() {
		a = 0;
		el.style.opacity = '0';
	}

	return {
		// touching = a real hand on the wall this frame, wall = visible wall {x, y} in metres.
		// Returns the invite's own touch {x, y, s} in wall metres, or null.
		update(dt, touching, wall) {
			idle = touching ? 0 : idle + dt;
			const want = idle >= cfg.inviteAfter;
			if (!want && a === 0) return null;
			// start somewhere random on the path each time, so it does not always appear in the middle
			if (a === 0) t = Math.random() * 100;
			a = want ? Math.min(1, a + dt / FADE_IN) : Math.max(0, a - dt / FADE_OUT);
			t += dt;
			// a slow sweep across most of the width (~40 s left-right-left) with a little bob
			const x = 0.38 * wall.x * Math.sin(t * 0.16);
			const y = 0.12 * wall.y * Math.sin(t * 0.37);

			const r = canvas.getBoundingClientRect();
			const px = r.left + (x / wall.x + 0.5) * r.width;
			const py = r.top + (0.5 - y / wall.y) * r.height;
			el.style.transform = `translate(${px.toFixed(1)}px, ${py.toFixed(1)}px)`;
			el.style.opacity = a.toFixed(3);
			// the visitor's touch takes over: no invite touch while a hand is on the wall
			return want ? { x, y, s: a * cfg.inviteStrength } : null;
		},
		// leaving the live stage: hide, and wait the full quiet spell again when it comes back
		reset() {
			idle = 0;
			hide();
		},
	};
}
