// ─── Kinect v2 provider (Windows) ────────────────────────────────────────────
// The Kinect bridge (kinect-bridge/, KinectBridge.exe, the Kinect for Windows SDK 2.0) finds the people
// and sends them over a WebSocket; this only connects to it and passes its messages on. The page never
// touches the Kinect SDK itself, so nothing of it loads on macOS. The bridge sends to every client: a
// watchdog's replacement window simply connects as well, and the bridge keeps the sensor (one instance).
// url = ws://127.0.0.1:8181 (the desktop app starts the bridge), or another PC's bridge.

const RETRY_MS = 2000; // the bridge may still be starting, or restarting after a crash

export function startKinect(url, io) {
	let ws = null, retry = null, stopped = false, preview = false;
	const connect = () => {
		io.setStatus('connecting');
		ws = new WebSocket(url);
		ws.onopen = () => {
			io.setStatus('connected');
			if (preview) ws.send(JSON.stringify({ cmd: 'preview', on: true }));
		};
		ws.onmessage = (e) => {
			try {
				io.handle(JSON.parse(e.data));
			} catch {
				// a broken message: skip it, the next frame comes in 33 ms
			}
		};
		// refused, lost or the bridge restarted: try again (a WebSocket cannot reopen itself)
		ws.onclose = () => {
			if (stopped) return;
			io.setStatus('connecting');
			retry = setTimeout(connect, RETRY_MS);
		};
	};
	connect();
	return {
		// { cmd: 'preview', on } is the only command: the bridge reads infrared only while someone looks
		send(cmd) {
			if (cmd.cmd === 'preview') preview = cmd.on;
			if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(cmd));
		},
		stop() {
			stopped = true;
			clearTimeout(retry);
			ws?.close();
		},
	};
}
