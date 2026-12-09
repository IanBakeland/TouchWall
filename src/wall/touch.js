// Touch input: LiDAR touches (and, for development, mouse or fingers on the canvas)
// -> smoothed touch slots for the shader.
// Port of /project1/touch_input (panel_mouse + script_touches_callbacks).
//
// Every slot is {x, y, s, r, vx, vy}: position on the wall in meters (0,0 = centre),
// strength 0..1 (fades in on touch, fades out on release), radius in meters and the
// smoothed hand velocity in m/s (script_touch_vel, for the hand wake). s = 0 is unused.
//
// The LiDAR arrives through setLidar() as normalised image coordinates (0..1, y down,
// see src/lidar/lidar.js). They become wall meters here, so they go through exactly the
// same slot matching, Follow Delay smoothing and attack / release fades as the mouse did
// in TouchDesigner: the particles cannot tell the two inputs apart.

import { MAX_TOUCHES } from '../shared/config.js';

export function createTouch(canvas, cfg, wallSize) {
	const pointers = new Map(); // pointerId -> {x, y} in wall meters
	let lidar = [];             // latest LiDAR touches, {x, y} in 0..1 of the image
	let invite = null;          // the call to touch (invite.js), {x, y, s} in wall meters
	let touching = false;       // a real hand on the wall in the last update (not the invite)
	const slots = Array.from({ length: MAX_TOUCHES }, () => ({ x: 0, y: 0, s: 0, r: cfg.radius, vx: 0, vy: 0 }));
	const prev = slots.map(() => ({ x: 0, y: 0 })); // slot positions of the last update
	// where each slot's finger really was in the last update: matching uses this, not the
	// smoothed slot, which trails a fast swipe by more than matchDist (it would become a new touch)
	const seen = slots.map(() => ({ x: 0, y: 0 }));

	function toWall(e) {
		const rect = canvas.getBoundingClientRect();
		const u = (e.clientX - rect.left) / rect.width;
		const v = 1 - (e.clientY - rect.top) / rect.height;
		const { x: W, y: H } = wallSize();
		return { x: (u - 0.5) * W, y: (v - 0.5) * H };
	}

	canvas.addEventListener('pointerdown', (e) => {
		try {
			canvas.setPointerCapture(e.pointerId); // keep the touch while dragging outside
		} catch {
			// synthetic events (tests) have no real pointer to capture
		}
		pointers.set(e.pointerId, toWall(e));
	});
	canvas.addEventListener('pointermove', (e) => {
		if (pointers.has(e.pointerId)) pointers.set(e.pointerId, toWall(e));
	});
	// A touch that never ends would hold a formation on the wall forever, so every way a
	// pointer can go away releases it. lostpointercapture also covers cases where the
	// browser drops the pointer without a pointerup (window switch, system gesture).
	const release = (e) => pointers.delete(e.pointerId);
	canvas.addEventListener('pointerup', release);
	canvas.addEventListener('pointercancel', release);
	canvas.addEventListener('lostpointercapture', release);

	// Every hand / finger touching right now, in wall meters.
	function rawTouches() {
		const touches = [];
		if (cfg.useMouse) touches.push(...pointers.values());
		if (cfg.testTouch) touches.push({ x: cfg.testPosX, y: cfg.testPosY });
		if (cfg.useLidar && lidar.length) {
			// The image is the canvas, so 0..1 across / down is the whole visible wall
			// (centre 0, y up): the same mapping a pointer gets in toWall().
			const { x: W, y: H } = wallSize();
			for (const t of lidar) touches.push({ x: (t.x - 0.5) * W, y: (0.5 - t.y) * H });
		}
		return touches;
	}

	// Same matching and fading as onCook() in script_touches_callbacks.
	function update(dt) {
		dt = Math.max(dt, 1e-4);
		const attack = dt / Math.max(cfg.attack, 1e-3);
		const releaseStep = dt / Math.max(cfg.release, 1e-3);
		// per slot: 0 = free, else the strength its touch fades towards (1, or the invite's)
		const held = new Array(MAX_TOUCHES).fill(0);
		const touches = rawTouches();
		touching = touches.length > 0;
		if (invite?.s > 0) touches.push({ ...invite, max: invite.s, isInvite: true });

		// match raw touches to slots: the live slot whose finger was nearest, else the weakest slot
		for (const { x, y, max = 1, isInvite = false } of touches) {
			let best = -1;
			let bestD = cfg.matchDist;
			slots.forEach((sl, i) => {
				if (held[i] || sl.s <= 0) return;
				const d = Math.hypot(seen[i].x - x, seen[i].y - y);
				if (d < bestD) { best = i; bestD = d; }
			});
			if (best < 0) {
				const free = slots.map((_, i) => i).filter((i) => !held[i]);
				if (!free.length) continue;
				// a new touch takes the weakest slot: an empty one, or else the formation that
				// has faded the most, so a new visitor always gets a response
				best = free.reduce((a, b) => (slots[b].s < slots[a].s ? b : a));
				if (slots[best].s <= 0) { slots[best].x = x; slots[best].y = y; }
			}
			// follow the hand with a soft delay (Follow Delay), never rigidly; exponential
			// smoothing with exp(-dt / lag) behaves the same at 60 and 120 fps
			const k = cfg.followLag <= 0 ? 1 : 1 - Math.exp(-dt / cfg.followLag);
			slots[best].x += (x - slots[best].x) * k;
			slots[best].y += (y - slots[best].y) * k;
			held[best] = max;
			seen[best].x = x;
			seen[best].y = y;
			slots[best].invite = isInvite; // the invite only pulls the web: no material, no words
		}

		// fade in up to held[i], fade out down to it (0 when released)
		// velocity: smoothed over ~0.15 s like script_touch_vel
		const kv = Math.min(1, dt / 0.15);
		slots.forEach((sl, i) => {
			sl.s = Math.min(sl.s + attack, Math.max(held[i], sl.s - releaseStep));
			sl.r = cfg.radius;
			sl.vx = sl.s <= 0 ? 0 : sl.vx + ((sl.x - prev[i].x) / dt - sl.vx) * kv;
			sl.vy = sl.s <= 0 ? 0 : sl.vy + ((sl.y - prev[i].y) / dt - sl.vy) * kv;
			prev[i].x = sl.x;
			prev[i].y = sl.y;
		});
		return slots;
	}

	return {
		update,
		// list = [{ x, y }] in 0..1 of the image. Replaced every revolution; [] releases all.
		setLidar(list) {
			lidar = list;
		},
		// p = { x, y, s } in wall meters with s < 1 (a weak touch), or null
		setInvite(p) {
			invite = p;
		},
		get touching() {
			return touching;
		},
	};
}
