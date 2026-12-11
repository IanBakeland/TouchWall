// ─── Presence ────────────────────────────────────────────────────────────────
// The browser end of the ESP32 distance sensor (bridge/distance.js): is someone standing
// near the wall? Only that yes / no reaches the wall (main.js passes it to invite.js).
//
//   bridge SSE {cm}   -> `near`: a reading closer than cfg.inviteNear in the last HOLD_MS
//   bridge SSE {near} -> `near`: the ESP32's own verdict (a presence firmware), until it changes
//
// Without a sensor (unplugged, SENSOR=off, silent) nobody is near: `ok` tells the two apart.

const HOLD_MS = 2000;  // ultrasound misses a person now and then (soft clothes, an angle): bridge the gaps
const STALE_MS = 3000; // no reading for this long = no sensor (it reads at least once per 1.1 s)
const RETRY_MS = 2000; // reconnect delay, same rhythm as the bridge's own retries

// base = URL prefix of the bridge routes; cfg.inviteNear (cm) is read live (panel slider).
export function createPresence({ base = 'lidar/', cfg }) {
	const status = { reading: '-', message: 'Connecting to the bridge…' }; // for the operator panel
	let seenAt = -Infinity; // last reading
	let nearAt = -Infinity; // last distance closer than cfg.inviteNear
	let said = false;       // the presence firmware's last verdict

	function handle(m) {
		if (m.error) {
			seenAt = nearAt = -Infinity;
			said = false;
			status.message = m.error;
			return;
		}
		seenAt = performance.now();
		status.message = '';
		if ('near' in m) {
			said = m.near;
			status.reading = m.near ? 'someone there' : 'nobody';
			return;
		}
		status.reading = `${m.cm} cm`;
		// 0 = no echo: nothing in range, not something touching the sensor
		if (m.cm > 0 && m.cm < cfg.inviteNear) nearAt = seenAt;
	}

	function connect() {
		const source = new EventSource(`${base}distance`);
		source.onmessage = (e) => handle(JSON.parse(e.data));
		// An HTTP error (404 with LIDAR=off, 502 from a proxy) closes it for good: reconnect ourselves.
		source.onerror = () => {
			if (source.readyState === EventSource.CLOSED) setTimeout(connect, RETRY_MS);
		};
	}
	connect();

	return {
		status,
		get ok() {
			return performance.now() - seenAt < STALE_MS;
		},
		get near() {
			// a verdict from a sensor that went silent does not count
			return this.ok && (said || performance.now() - nearAt < HOLD_MS);
		},
	};
}
