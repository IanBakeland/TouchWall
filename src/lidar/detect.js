// ─── Touch detection ─────────────────────────────────────────────────────────
// The lidar hangs at the top centre of the wall, its scan plane a finger's width in front of it.
// 1. Learn the empty scene: per 1° the nearest distance seen (floor, side walls, frame).
// 2. Every revolution, a point clearly nearer than that is something new in the plane: a hand.
// 3. Group those points by distance; each group is one candidate touch, at its centre.
//    Groups wider than a hand (someone leaning on the wall, a bag) are ignored.
// 4. With a calibration, map every touch onto the projected image (0..1) and flag whether it
//    is on the image. The caller decides what to do with the ones outside (the verification
//    screen shows them, the particles never get them).
// Pure functions, no DOM, so test/detect.test.js can run it in Node.
// Ported from TouchLidarTest/web/touch.js and extended for a 7 x 3 m wall.

export const DEFAULTS = {
	margin: 60,         // mm a point must be nearer than the learnt scene to count ...
	neighbours: 1,      // ... in its own 1° bin and this many bins on each side. The rays land a little
	                    //     differently every revolution, so at the edge of an object a ray can hit it
	                    //     from a bin that only saw the room behind it: without this, a phantom touch
	                    //     sits on every edge in the scan plane (seen on the real C1)
	join: 60,           // mm between points of the same touch, right at the lidar ...
	joinPerM: 20,       // ... plus this much per metre of distance: the rays fan out (0.72° apart is
	                    //     13 mm at 1 m but 58 mm at the far corner of a 7 x 3 m wall, 4.6 m away)
	minPoints: 2,       // fewer points is noise ...
	singleFrom: 3000,   // ... except beyond this distance (mm), where a palm may only catch one ray.
	                    //     The tracker (tracker.js) still demands it on several revolutions in a row.
	maxWidth: 350,      // mm: a wider group is a body, an arm along the wall or a bag, not a touch
	edge: 0.03,         // a touch this far (fraction of the image) past the edge still counts, clamped:
	                    //     a touch's centre lies inside the hand, so a hand on the edge reads just outside
	learnRevs: 20,      // revolutions to learn the empty scene (~2 s at 10 Hz)
	healRevs: 50,       // a bin that reads clearly farther than its background for ~5 s had a hand in it
	                    //     while learning: move its background back to the wall
	absorbRevs: 600,    // something that stays still in the plane for ~60 s (a bag, a stand) becomes background
	holdRevs: 8,        // calibration: revolutions a corner must be held still (~0.8 s)
	holdMm: 40,         // calibration: how far a held touch may wander before the hold restarts
	minCornerGap: 150,  // calibration: mm the corners must at least be apart (rejects mis-taps)
};
// Calibration targets as fractions of the screen (0..1), in the order they are touched.
// Inset 10% from the edges: the very corner is hard to hit and a touch's centre always lies inside the hand.
export const TARGETS = [{ x: 0.1, y: 0.1 }, { x: 0.9, y: 0.1 }, { x: 0.9, y: 0.9 }, { x: 0.1, y: 0.9 }];

// lidar polar -> wall coordinates in mm: x right, y down from the lidar.
// rotate: where the lidar's 0° points (0 = straight down) · mirror: lidar mounted face to the wall
// Uses sin for x and cos for y because 0° points straight down (+y) instead of right (+x).
export function toWall(angle, dist, rotate = 0, mirror = false) {
	const t = ((mirror ? -angle : angle) + rotate) * Math.PI / 180;
	return { x: dist * Math.sin(t), y: dist * Math.cos(t) };
}

// Inverse of the rotate/mirror in toWall: wall coordinates back to the lidar's own (unrotated) frame.
// Calibration is stored in this raw frame, so changing rotate or mirror later does not break it.
export function toRaw({ x, y }, rotate = 0, mirror = false) {
	const r = rotate * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
	const rx = x * c - y * s;                                           // rotate back by -rotate
	return { x: mirror ? -rx : rx, y: y * c + x * s };
}

// And back: the lidar's raw frame to wall coordinates (draws the calibrated corners in the wall view).
export function fromRaw({ x, y }, rotate = 0, mirror = false) {
	const r = rotate * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
	const rx = mirror ? -x : x;
	return { x: rx * c + y * s, y: y * c - rx * s };
}

// Stateful detector that learns the empty wall and splits each revolution into background and touches.
// Background bins are indexed by raw lidar angle (not rotated wall coordinates), so the operator can
// change rotate/mirror live without invalidating the learned background.
export function createDetector(opts = {}) {
	const o = { ...DEFAULTS, ...opts };
	// 1° per bin; Infinity until something is seen, so Math.min records the closest obstacle.
	const base = new Float32Array(360);
	const cur = new Float32Array(360);   // nearest reading per bin in this revolution
	const far = new Uint16Array(360);    // revolutions in a row a bin read clearly behind its background
	const close = new Uint16Array(360);  // revolutions in a row a bin read clearly in front of it
	let left = 0;                        // revolutions remaining in the learning phase
	const learn = () => {
		base.fill(Infinity);
		far.fill(0);
		close.fill(0);
		left = o.learnRevs;
	};
	learn();

	// The background must survive an unattended day: a reload while someone touches the wall, or
	// a bag put down against it, must not leave a dead spot or a phantom touch until an operator
	// presses Learn. Only bins whose readings changed for a long time in a row are adjusted.
	function adapt() {
		for (let b = 0; b < 360; b++) {
			const d = cur[b];
			if (d === Infinity) continue;                                   // no reading this time: keep counting
			far[b] = d > base[b] + o.margin ? far[b] + 1 : 0;
			close[b] = d < base[b] - o.margin ? close[b] + 1 : 0;
			if (far[b] >= o.healRevs || close[b] >= o.absorbRevs) {
				base[b] = d;
				far[b] = close[b] = 0;
			}
		}
	}

	// The nearest background of a bin and its neighbours (wrapping past 0° / 360°).
	function nearestAround(bin) {
		let d = base[bin];
		for (let k = 1; k <= o.neighbours; k++) d = Math.min(d, base[(bin + k) % 360], base[(bin + 360 - k) % 360]);
		return d;
	}

	return {
		learn,
		get learning() { return left > 0; },
		// angles, dists: one revolution · view: { rotate, mirror } · zone: homography from calibrate(), or null
		// returns { points, touches, ignored }. Each touch: { x, y (wall mm), n (points), w (width mm),
		// raw (lidar frame), screen (0..1 on the image, or null), inside (on the image; true without a zone) }.
		// ignored: groups too wide to be a hand, for the debug view.
		update(angles, dists, view = {}, zone = null) {
			const points = [];
			cur.fill(Infinity);
			for (let i = 0; i < angles.length; i++) {
				// Wrap any angle (including 360° or negative values) safely into 0..359.
				const bin = ((Math.floor(angles[i]) % 360) + 360) % 360, d = dists[i];
				cur[bin] = Math.min(cur[bin], d);
				// While learning, keep the closest distance per degree (conservative: noise makes the wall
				// look nearer, never farther, so it cannot create false touches).
				if (left > 0) base[bin] = Math.min(base[bin], d);
				const p = toWall(angles[i], d, view.rotate, view.mirror);
				// Foreground: learning done, clearly nearer than the background around it, and below the lidar.
				p.fg = left === 0 && p.y > 0 && d < nearestAround(bin) - o.margin;
				points.push(p);
			}
			if (left > 0) left--;
			else adapt();
			const touches = [], ignored = [];
			for (const t of cluster(points.filter(p => p.fg), o)) {
				if (t.w > o.maxWidth) { ignored.push(t); continue; }
				t.raw = toRaw(t, view.rotate, view.mirror);
				t.screen = zone && project(zone, t.raw);
				t.inside = !zone || onImage(t.screen, o.edge);
				// Snap touches within the edge tolerance onto the image so they map to its border.
				if (zone && t.inside) t.screen = { x: clamp01(t.screen.x), y: clamp01(t.screen.y) };
				touches.push(t);
			}
			return { points, touches, ignored };
		},
	};
}

const clamp01 = v => Math.min(1, Math.max(0, v));
const onImage = (s, edge) => !!s && s.x >= -edge && s.x <= 1 + edge && s.y >= -edge && s.y <= 1 + edge;

// O(n²) single-link clustering: groups foreground points that are within the join distance of each other.
// ponytail: O(n²), fine for the few dozen foreground points hands give; use a grid if crowds ever fill the plane.
export function cluster(pts, o = DEFAULTS) {
	const groups = [];
	for (const p of pts) {
		// The join distance grows with the distance from the lidar, because neighbouring rays fan out.
		const j = o.join + (Math.hypot(p.x, p.y) / 1000) * o.joinPerM;
		const near = groups.filter(g => g.some(q => (q.x - p.x) ** 2 + (q.y - p.y) ** 2 < j * j));
		const g = near.length ? near[0] : [];
		if (!near.length) groups.push(g);
		// If `p` is close to several groups it bridges them: merge them all into the first one.
		for (const other of near.slice(1)) { g.push(...other); groups.splice(groups.indexOf(other), 1); }
		g.push(p);
	}
	const out = [];
	for (const g of groups) {
		const x = g.reduce((s, p) => s + p.x, 0) / g.length;
		const y = g.reduce((s, p) => s + p.y, 0) / g.length;
		// One point is noise, unless it is so far away that a palm only covers one ray.
		if (g.length < o.minPoints && Math.hypot(x, y) < o.singleFrom) continue;
		// Width = diagonal of the bounding box: cheap, and enough to tell a hand from a body.
		const xs = g.map(p => p.x), ys = g.map(p => p.y);
		const w = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
		out.push({ x, y, n: g.length, w });
	}
	return out;
}

// ─── Projection calibration ──────────────────────────────────────────────────
// A projector lights up a (slightly skewed) quadrilateral on the wall. A homography is the 3×3 matrix that maps
// any 4 points of one plane onto any 4 points of another, so 4 touched corners are enough to turn a lidar
// position in mm into a position on the image, keystone and all.

// Solves the 8 unknowns of the homography src[i] -> dst[i] (the 9th is fixed at 1) with Gauss-Jordan elimination.
// Returns 9 numbers (row-major) or null when the points do not pin down a mapping.
export function homography(src, dst) {
	const A = [];                                                       // 8 equations, each row: 8 coefficients | result
	src.forEach(({ x, y }, i) => {
		const { x: u, y: v } = dst[i];
		// From u = (h0·x + h1·y + h2) / (h6·x + h7·y + 1), multiplied out; same for v.
		A.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u]);
		A.push([0, 0, 0, x, y, 1, -v * x, -v * y, v]);
	});
	for (let c = 0; c < 8; c++) {
		let piv = c;                                                      // partial pivoting: largest value keeps rounding small
		for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
		if (Math.abs(A[piv][c]) < 1e-12) return null;
		[A[c], A[piv]] = [A[piv], A[c]];
		for (let r = 0; r < 8; r++) {
			if (r === c) continue;
			const f = A[r][c] / A[c][c];
			for (let k = c; k < 9; k++) A[r][k] -= f * A[c][k];
		}
	}
	const h = A.map((row, i) => row[8] / row[i]);
	h.push(1);
	// Scale by -1 if needed so w > 0 on the calibrated area: project() then rejects points behind the horizon (w <= 0).
	return h[6] * src[0].x + h[7] * src[0].y + 1 > 0 ? h : h.map(v => -v);
}

// Applies a homography to a point. Returns null past the mapping's horizon, where points would come back mirrored.
export function project(h, { x, y }) {
	const w = h[6] * x + h[7] * y + h[8];
	if (w <= 0) return null;
	return { x: (h[0] * x + h[1] * y + h[2]) / w, y: (h[3] * x + h[4] * y + h[5]) / w };
}

// The 4 measured corners (raw lidar mm, in TARGETS order) -> zone homography, or null if they are unusable.
// Also the validator for corners loaded from localStorage, so it accepts any input.
export function calibrate(corners, { minCornerGap } = DEFAULTS) {
	if (!Array.isArray(corners) || corners.length !== 4) return null;
	if (!corners.every(p => Number.isFinite(p?.x) && Number.isFinite(p?.y))) return null;
	// Convex and not too thin: at every corner the cross product of its two edges is large and has the same sign.
	// Catches corners touched in the wrong order (a crossed "bow tie"), twice the same spot, or three in a line.
	let sign = 0;
	for (let i = 0; i < 4; i++) {
		const a = corners[i], b = corners[(i + 1) % 4], c = corners[(i + 2) % 4];
		const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
		if (Math.abs(cross) < minCornerGap ** 2 || (sign && Math.sign(cross) !== sign)) return null;
		sign = Math.sign(cross);
	}
	return homography(corners, TARGETS);
}

// Walks through the 4 targets: a corner is captured when exactly one touch is held still for holdRevs
// revolutions; the hand must then leave the wall before the next corner, so one long press cannot fill two.
// update() returns null while busy, then { corners, zone } or { error }.
export function createCalibrator(opts = {}) {
	const o = { ...DEFAULTS, ...opts };
	const corners = [];
	let hold = [], released = true;

	return {
		get step() { return corners.length; },                           // index of the target to touch now
		get progress() { return hold.length / o.holdRevs; },             // 0..1 of the current hold
		update(touches) {
			if (!released) { released = touches.length === 0; return null; }
			const t = touches.length === 1 ? touches[0].raw : null;
			if (!t || (hold.length && Math.hypot(t.x - hold[0].x, t.y - hold[0].y) > o.holdMm)) hold = [];
			if (t) hold.push(t);
			if (hold.length < o.holdRevs) return null;
			// Averaging the hold smooths out the few mm of jitter between revolutions.
			corners.push({ x: hold.reduce((s, p) => s + p.x, 0) / hold.length, y: hold.reduce((s, p) => s + p.y, 0) / hold.length });
			hold = [];
			released = false;
			if (corners.length < TARGETS.length) return null;
			const zone = calibrate(corners, o);
			return zone ? { corners, zone } : { error: 'corners not usable: touch them in order, clockwise from top left' };
		},
	};
}
