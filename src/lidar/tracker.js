// ─── Touch tracker ───────────────────────────────────────────────────────────
// detect.js looks at one revolution at a time. This adds memory across revolutions:
// - a new touch only counts once it was seen on `confirm` revolutions in a row: a stray
//   reflection that appears once never reaches the particles;
// - a confirmed touch that vanishes for up to `hold` revolutions (a hand briefly hidden
//   behind another, a ray missing it) stays at its last position instead of blinking off;
// - every touch keeps a stable id while it moves, for the debug view.
// No smoothing here: the particle wall already follows each touch with Follow Delay
// (src/wall/touch.js), and smoothing twice would only add lag.
// Pure, no DOM, tested in test/tracker.test.js.

export const TRACKER_DEFAULTS = {
	confirm: 2,     // revolutions a new touch must be seen before it counts (~0.1 s extra at 10 Hz)
	hold: 2,        // revolutions a confirmed touch survives without being seen (~0.2 s)
	newGate: 250,   // mm a not yet confirmed touch may move per revolution (a hand landing is slow) ...
	gate: 800,      // ... and a confirmed one: 8 m/s at 10 Hz, faster than any swipe
};

export function createTracker(opts = {}) {
	const o = { ...TRACKER_DEFAULTS, ...opts };
	let tracks = []; // { id, x, y, touch (latest detection), seen, missed }
	let nextId = 1;

	return {
		reset() {
			tracks = [];
		},

		// touches = this revolution's detections ({ x, y } in wall mm, plus whatever detect.js adds).
		// Returns the confirmed tracks: { id, x, y, missed, touch }. missed > 0 = held, not seen now.
		update(touches) {
			// Greedy nearest matching: all track-touch pairs within their gate, closest first.
			// ponytail: greedy, not optimal assignment; fine for a handful of hands far apart.
			const pairs = [];
			tracks.forEach((tr, i) => {
				const g = tr.seen >= o.confirm ? o.gate : o.newGate;
				touches.forEach((t, j) => {
					const d = Math.hypot(t.x - tr.x, t.y - tr.y);
					if (d < g) pairs.push([d, i, j]);
				});
			});
			pairs.sort((a, b) => a[0] - b[0]);
			const usedT = new Set(), usedD = new Set();
			for (const [, i, j] of pairs) {
				if (usedT.has(i) || usedD.has(j)) continue;
				usedT.add(i);
				usedD.add(j);
				const tr = tracks[i], t = touches[j];
				Object.assign(tr, { x: t.x, y: t.y, touch: t, missed: 0 });
				tr.seen++;
			}
			// Unmatched tracks: confirmed ones are held a little, others are dropped at once.
			tracks = tracks.filter((tr, i) => usedT.has(i) || (tr.seen >= o.confirm && ++tr.missed <= o.hold));
			touches.forEach((t, j) => {
				if (!usedD.has(j)) tracks.push({ id: nextId++, x: t.x, y: t.y, touch: t, seen: 1, missed: 0 });
			});
			return tracks.filter(tr => tr.seen >= o.confirm);
		},
	};
}
