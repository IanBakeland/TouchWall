// ─── Webcam provider (macOS, or anywhere with ?kinect=camera) ─────────────────
// MediaPipe's object detector (EfficientDet-Lite0, category "person"; public/hallway/mediapipe, offline,
// in detector.worker.js) finds the people in the webcam image; this turns them into the same 'frame'
// messages the Kinect bridge sends (and, for the debug view, 'ir' messages with the camera image in grey),
// so nothing after tracking.js can tell the difference.
//
// Why a person detector and not MediaPipe's Pose or Hand Landmarker: the hallway needs one point per person
// across the floor (the Kinect's SpineMid), for several people at a few metres, also seen from the side or
// half out of the picture. Hands are never used, and pose landmarks would only be averaged back into that
// point, at a higher cost and with weaker multi-person detection. A box's centre is that point.
//
// Limits of a webcam: it has no depth, so everyone stands at the same distance (Z) and walking toward the
// camera does not count as moving; the whole image spans CFG.kinect.width metres of the room. A result comes
// ~8 times a second (the Kinect: 30); people.js smooths over that.
// From WallDemoKinect (src/camera.js); added: choosing the camera, reconnecting, stop().
import { CFG } from '../config.js';

const SLOTS = 6;          // body slots 0–5, as the Kinect
const MATCH = 0.2;        // a detection this close to a person of the last result (share of the image width) is them
const HOLD = 0.5;         // s a person stays after the detector lost them: it misses people now and then
const Z = 2.5;            // m, the assumed distance of everyone
const IR_W = 256;         // width of the grey preview (its height follows the video)
const RETRY_MS = 3000;    // no camera, or it was unplugged: look again this often
const SIZE = { width: 640, height: 480 };

// io = { handle(message), setStatus(status, detail) } from tracking.js. camera = ?camera=: part of a camera's
// name (or its device id) when several are connected; empty = the system's default camera.
// Returns { send(cmd), stop() }; stop() releases the camera and ends the detector.
export function startCamera(io, { camera = '' } = {}) {
	const video = document.createElement('video');
	video.muted = true;
	video.playsInline = true;
	const worker = new Worker(new URL('./detector.worker.js', import.meta.url), { type: 'module' });
	worker.postMessage({ mediapipe: new URL('hallway/mediapipe/', document.baseURI).href });

	const people = Array.from({ length: SLOTS }, () => ({ on: false, u: 0, v: 0, seen: 0 }));
	let stream = null, stopped = false, retry = null, pending = false, preview = false;
	let grey = null, pixels = null, irH = 0;

	const release = () => {
		stream?.getTracks().forEach((t) => t.stop());
		stream = null;
		video.srcObject = null;
	};

	// The camera went away (unplugged, taken by another app) or never came: tell the page, look again.
	function lost(status, again) {
		release();
		io.handle({ type: 'hello', available: false, error: null }); // its last people expire in 0.5 s (fresh())
		io.setStatus(again ? `${status}, retrying…` : status);
		if (again && !stopped) retry = setTimeout(open, RETRY_MS);
	}

	async function open() {
		if (stopped) return;
		io.setStatus('starting the camera…');
		try {
			stream = await getStream(camera);
			if (stopped) return release();
			const [track] = stream.getVideoTracks();
			track.onended = () => lost('camera disconnected', true);
			video.srcObject = stream;
			await video.play();
			irH = Math.round(IR_W * video.videoHeight / video.videoWidth);
			grey = new OffscreenCanvas(IR_W, irH).getContext('2d', { willReadFrequently: true });
			grey.setTransform(-1, 0, 0, 1, IR_W, 0); // mirrored, like the Kinect's images
			pixels = new Uint8Array(IR_W * irH);
			io.handle({ type: 'hello', available: true, error: null });
			io.setStatus('camera', track.label);
			next();
		} catch (err) {
			// denied: asking again changes nothing until someone allows it (System Settings, Privacy, Camera)
			if (err.name === 'NotAllowedError' || err.name === 'SecurityError') lost('camera access denied', false);
			else lost(err.name === 'NotFoundError' ? 'no camera found' : `camera failed: ${err.message}`, true);
		}
	}

	// the next video frame to the worker, one at a time: the worker never falls behind the camera
	async function next() {
		if (stopped || pending || !stream) return;
		pending = true;
		try {
			const frame = await createImageBitmap(video);
			worker.postMessage({ frame, t: performance.now() }, [frame]);
		} catch {
			pending = false; // no frame yet (just started)
			setTimeout(next, 200);
		}
	}

	worker.onmessage = ({ data }) => {
		pending = false;
		next();
		if (data.error) {
			console.error('camera detector:', data.error);
			return;
		}
		const t = performance.now() / 1000;
		// the nearest person of the last results keeps their slot; anyone else takes a free one. u is mirrored like
		// the Kinect's images: it grows toward the camera's right as seen from in front of it.
		for (const [x, y, w, h] of data.boxes) {
			const u = 1 - (x + w / 2), v = y + h / 2;
			let best = null, bestD = MATCH;
			for (const p of people) if (p.on && p.seen !== t && Math.abs(p.u - u) < bestD) { best = p; bestD = Math.abs(p.u - u); }
			best = best || people.find((p) => !p.on);
			if (best) { best.on = true; best.u = u; best.v = v; best.seen = t; }
		}
		const bodies = [];
		people.forEach((p, slot) => {
			if (p.on && t - p.seen > HOLD) p.on = false;
			// camera space as the Kinect: x to the sensor's left, which is the right of the mirrored image
			if (p.on) bodies.push({ slot, id: String(slot), p: [(p.u - 0.5) * CFG.kinect.width, 0, Z], uv: [p.u, p.v] });
		});
		io.handle({ type: 'frame', t, available: true, bodies });

		if (preview && stream) {
			grey.drawImage(video, 0, 0, IR_W, irH);
			const rgba = grey.getImageData(0, 0, IR_W, irH).data;
			for (let i = 0; i < pixels.length; i++) pixels[i] = (rgba[i * 4] * 77 + rgba[i * 4 + 1] * 150 + rgba[i * 4 + 2] * 29) >> 8;
			io.handle({ type: 'ir', w: IR_W, h: irH, pixels });
		}
	};
	worker.onerror = (e) => console.error('camera detector:', e.message);
	open();

	return {
		send(cmd) {
			if (cmd.cmd === 'preview') preview = cmd.on;
		},
		stop() {
			stopped = true;
			clearTimeout(retry);
			release();
			worker.terminate();
		},
	};
}

// The default camera, or the first whose name contains `choice` (or whose id is it). Names can only be read
// once the page may use a camera, so the default one is opened first and swapped when another is wanted.
async function getStream(choice) {
	const stream = await navigator.mediaDevices.getUserMedia({ video: SIZE });
	if (!choice) return stream;
	const want = choice.toLowerCase();
	const cameras = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
	const match = cameras.find((d) => d.deviceId === choice || d.label.toLowerCase().includes(want));
	if (!match) {
		console.warn(`no camera matches "${choice}", using the default (${cameras.map((d) => d.label).join(', ')})`);
		return stream;
	}
	if (stream.getVideoTracks()[0].getSettings().deviceId === match.deviceId) return stream;
	stream.getTracks().forEach((t) => t.stop());
	return navigator.mediaDevices.getUserMedia({ video: { ...SIZE, deviceId: { exact: match.deviceId } } });
}
