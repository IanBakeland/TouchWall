// ─── LiDAR pipeline ──────────────────────────────────────────────────────────
// One revolution in, touches on the image out. Pure (no DOM, no network), so the whole chain
// can be replayed in Node (test/pipeline.test.js runs the fake wall's full visitor script):
//
//   angles + distances -> detect.js   background, clusters, wall mm, zone mapping
//                      -> tracker.js  confirmed over revolutions, held through dropouts
//                      -> calibrator  while calibrating: four still corners -> zone
//                      -> touches     [{ id, x, y }] in 0..1 of the image, only on the image

import { calibrate, createCalibrator, createDetector, DEFAULTS } from './detect.js';
import { createTracker } from './tracker.js';

export function createPipeline(opts = {}) {
	const detector = createDetector(opts);
	const tracker = createTracker(opts);
	let zone = null;     // homography raw lidar mm -> image 0..1
	let corners = null;  // the four corners it was made from, raw lidar mm, TARGETS order
	let calib = null;    // the calibrator while the operator touches the four targets
	let calibError = '';

	return {
		get zone() { return zone; },
		get corners() { return corners; },
		get learning() { return detector.learning; },
		get calibrating() { return !!calib; },
		get calibStep() { return calib ? calib.step : -1; },
		get calibProgress() { return calib ? calib.progress : 0; },
		get calibError() { return calibError; },

		// Corners from storage: validated by calibrate(); anything unusable means "not calibrated".
		setCorners(list) {
			zone = calibrate(list, { ...DEFAULTS, ...opts });
			corners = zone ? list.map(({ x, y }) => ({ x, y })) : null;
			return !!zone;
		},
		startCalibration() {
			calib = createCalibrator(opts);
			calibError = '';
		},
		// Keeps the previous calibration, if there is one.
		cancelCalibration() {
			calib = null;
			calibError = '';
		},
		relearn() {
			detector.learn();
			tracker.reset();
		},
		// The sensor was lost: forget every touch, so nothing stays pressed.
		reset() {
			tracker.reset();
		},

		// view = { rotate, mirror }. Returns { frame, touches, calibrated }; calibrated is true on
		// the revolution that completed a calibration.
		step(angles, dists, view) {
			// The zone is never applied while calibrating: it would mark the new corners "outside".
			const frame = detector.update(angles, dists, view, calib ? null : zone);
			// The tracker also feeds the calibrator: a stray reflection elsewhere on the wall would
			// otherwise break "exactly one touch" and the corner would never be captured.
			frame.tracked = tracker.update(frame.touches);
			if (calib) {
				const result = calib.update(frame.tracked.map((t) => t.touch));
				if (!result) return { frame, touches: [], calibrated: false };
				if (result.error) {
					// Start over from the first target rather than guessing which corner was wrong.
					calib = createCalibrator(opts);
					calibError = result.error;
					return { frame, touches: [], calibrated: false };
				}
				calib = null;
				calibError = '';
				zone = result.zone;
				corners = result.corners;
				tracker.reset();
				return { frame, touches: [], calibrated: true };
			}
			const touches = zone
				? frame.tracked
					.filter((t) => t.touch.inside)
					.map((t) => ({ id: t.id, x: t.touch.screen.x, y: t.touch.screen.y }))
				: [];
			return { frame, touches, calibrated: false };
		},
	};
}
