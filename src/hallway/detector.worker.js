// ─── People detection off the render thread (camera.js) ─────────────────────
// MediaPipe's detect call takes ~45 ms, and its first call a few seconds. On the page that would stall the wall
// (and the watchdog restarts a page that stops drawing for 3.5 s), so it runs in this worker. CPU, not GPU: the
// GPU is busy with the wall, and on an M-series Mac both give a result every ~120 ms here anyway. In: { frame: ImageBitmap, t: ms }. Out: { boxes: [[x, y, w, h], …] }
// in 0..1 of the frame, or { error }. First message: { mediapipe: URL of public/hallway/mediapipe/ }.
// MediaPipe stays a plain file in public/ (not bundled): ~22 MB that only the camera test loads, by URL,
// because a worker's own URL differs between npm run dev and the build.
let ready = null;

async function start(MP) {
	const { FilesetResolver, ObjectDetector } = await import(/* @vite-ignore */ MP + 'vision_bundle.mjs');
	// the "module" build of the WebAssembly loader: a module worker cannot load the classic one (no importScripts)
	const fileset = await FilesetResolver.forVisionTasks(MP.slice(0, -1), true);
	return ObjectDetector.createFromOptions(fileset, {
		baseOptions: { modelAssetPath: MP + 'efficientdet_lite0.tflite', delegate: 'CPU' },
		runningMode: 'VIDEO', categoryAllowlist: ['person'], scoreThreshold: 0.4, maxResults: 6,
	});
}

onmessage = async ({ data: { mediapipe, frame, t } }) => {
	if (mediapipe) {
		ready = start(mediapipe);
		return;
	}
	try {
		const result = (await ready).detectForVideo(frame, t);
		postMessage({ boxes: result.detections.map(d => { const b = d.boundingBox; return [b.originX / frame.width, b.originY / frame.height, b.width / frame.width, b.height / frame.height]; }) });
	} catch (err) {
		postMessage({ error: err.message });
	} finally {
		frame.close();
	}
};
