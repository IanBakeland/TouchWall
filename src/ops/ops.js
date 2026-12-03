// ─── Operator screens ────────────────────────────────────────────────────────
// Everything only the operator sees, on one 2D canvas over the particle wall:
//   setup      start-up checklist: LiDAR bridge, sensor, empty-wall learning, particles
//   calibrate  the four corner targets, drawn ON the image, so the operator touches them
//              where the projector puts them
//   verify     the calibrated image with a ring under every live touch, and the touches
//              that fall outside it
//   live       nothing, unless debug (D) is on: rings, the scan view and a stats panel
// Every screen except live also shows a small scan view: the wall seen by the lidar from
// the front, with the learnt background, new points, touches and the calibrated area.
//
// The visitor-facing wall stays clean: in live mode this canvas fades out and is not drawn.
// Kept apart from src/wall/ on purpose, so the public experience has no operator code in it.

import './ops.css';
import { fromRaw, TARGETS } from '../lidar/detect.js';

const COLOURS = {
	ink: '#ffffff',
	dim: '#5c5c5c',
	muted: '#8c8c8c',
	accent: '#0072b6', // Belgium blue, the A@W accent (DESIGN.md)
	ok: '#3fae6a',
	bad: '#e0523a',
};
const FONT = "'Helvetica Neue', Helvetica, Arial, sans-serif";
const CORNER_NAMES = ['top left', 'top right', 'bottom right', 'bottom left'];
const STEPS = [['setup', 'LiDAR'], ['calibrate', 'Calibrate'], ['verify', 'Verify'], ['live', 'Live']];
const OFFLINE_DOT_AFTER = 5000; // ms of lidar trouble before the discreet dot shows in live mode

// imageRect() = where the particle image is on the page (the wall canvas)
export function createOps({ lidar, imageRect, stats }) {
	const canvas = document.createElement('canvas');
	canvas.id = 'ops';
	const panel = Object.assign(document.createElement('pre'), { id: 'ops-panel', hidden: true });
	const dot = Object.assign(document.createElement('div'), { id: 'ops-dot', hidden: true });
	dot.title = 'LiDAR offline';
	document.body.append(canvas, panel, dot);
	const g = canvas.getContext('2d');
	let W = 0;
	let H = 0;
	let troubleSince = 0;
	let panelAt = 0;

	function resize() {
		const dpr = window.devicePixelRatio || 1;
		W = window.innerWidth;
		H = window.innerHeight;
		canvas.width = Math.round(W * dpr);
		canvas.height = Math.round(H * dpr);
		g.setTransform(dpr, 0, 0, dpr, 0, 0);
	}
	window.addEventListener('resize', resize);
	resize();

	const text = (str, x, y, size, colour = COLOURS.ink, align = 'left', weight = '') => {
		g.font = `${weight} ${size}px ${FONT}`;
		g.fillStyle = colour;
		g.textAlign = align;
		g.fillText(str, x, y);
	};
	const ring = (x, y, r, colour, width = 2) => {
		g.strokeStyle = colour;
		g.lineWidth = width;
		g.beginPath();
		g.arc(x, y, r, 0, Math.PI * 2);
		g.stroke();
	};

	// ─── Scan view: the wall from the front, lidar at the top centre ───
	function scanView(x0, y0, w, h) {
		g.save();
		g.fillStyle = 'rgb(255 255 255 / 0.04)';
		g.fillRect(x0, y0, w, h);
		g.strokeStyle = 'rgb(255 255 255 / 0.15)';
		g.lineWidth = 1;
		g.strokeRect(x0 + 0.5, y0 + 0.5, w - 1, h - 1);
		g.beginPath();
		g.rect(x0, y0, w, h);
		g.clip();

		const { view, corners, frame } = lidar;
		const quad = corners?.map((c) => fromRaw(c, view.rotate, view.mirror));
		// Fit the calibrated area with some room around it, or a 8 x 3.6 m wall before calibration.
		const spanX = quad ? 2.6 * Math.max(...quad.map((p) => Math.abs(p.x)), 500) : 8000;
		const spanY = quad ? 1.2 * Math.max(...quad.map((p) => p.y), 500) : 3600;
		const s = Math.min(w / spanX, (h - 16) / spanY);
		const ox = x0 + w / 2;
		const oy = y0 + 10;
		const px = (p) => [ox + p.x * s, oy + p.y * s];

		// 1 m grid
		g.strokeStyle = 'rgb(255 255 255 / 0.05)';
		for (let m = -12; m <= 12; m++) {
			g.beginPath();
			g.moveTo(ox + m * 1000 * s, y0);
			g.lineTo(ox + m * 1000 * s, y0 + h);
			g.moveTo(x0, oy + m * 1000 * s);
			g.lineTo(x0 + w, oy + m * 1000 * s);
			g.stroke();
		}
		if (quad) {
			g.strokeStyle = COLOURS.accent;
			g.lineWidth = 1.5;
			g.beginPath();
			quad.forEach((p, i) => (i ? g.lineTo(...px(p)) : g.moveTo(...px(p))));
			g.closePath();
			g.stroke();
		}
		g.fillStyle = COLOURS.ink;
		g.fillRect(ox - 4, oy - 4, 8, 8); // the lidar

		if (frame) {
			for (const p of frame.points) {
				const [x, y] = px(p);
				g.fillStyle = p.fg ? COLOURS.ink : COLOURS.dim;
				const r = p.fg ? 2 : 1;
				g.fillRect(x - r, y - r, r * 2, r * 2);
			}
			for (const t of frame.ignored) {
				const [x, y] = px(t);
				ring(x, y, 12, COLOURS.muted, 1);
				text('ignored: too wide', x + 16, y + 4, 11, COLOURS.muted);
			}
			for (const t of frame.touches) {
				const [x, y] = px(t);
				ring(x, y, 9, t.inside ? COLOURS.accent : COLOURS.bad, 2);
			}
		}
		g.restore();
		text(`lidar view · ${(spanX / 1000).toFixed(1)} m across · rotate ${view.rotate}°${view.mirror ? ' · mirrored' : ''}`,
			x0, y0 + h + 16, 11, COLOURS.muted);
	}

	// ─── Pieces shared by the setup screens ───
	// Top centre: clear of the corner targets, which sit 10 % in from each corner.
	function header(stage, r, size) {
		const cx = r.left + r.width / 2;
		text('TOUCHWALL · OPERATOR', cx, r.top + size * 2.2, size * 0.8, COLOURS.muted, 'center', 'bold');
		g.font = `bold ${size * 0.8}px ${FONT}`;
		const gap = size * 1.6;
		const widths = STEPS.map(([, label]) => g.measureText(label.toUpperCase()).width);
		let x = cx - (widths.reduce((a, w) => a + w, 0) + gap * (STEPS.length - 1)) / 2;
		STEPS.forEach(([key, label], i) => {
			text(label.toUpperCase(), x, r.top + size * 3.7, size * 0.8, key === stage ? COLOURS.accent : COLOURS.dim, 'left', 'bold');
			x += widths[i] + gap;
		});
	}
	function footer(r, size, keys) {
		text(keys, r.left + r.width / 2, r.top + r.height - size * 1.5, size * 0.8, COLOURS.muted, 'center');
	}
	function message(r, size, lines) {
		lines.forEach(([str, colour = COLOURS.ink, scale = 1.4], i) =>
			text(str, r.left + r.width / 2, r.top + r.height * 0.3 + i * size * 2, size * scale, colour, 'center'));
	}
	function scanBox(r, size) {
		const w = Math.min(r.width * 0.42, 640);
		const h = w * 0.42;
		scanView(r.left + (r.width - w) / 2, r.top + r.height - h - size * 4.5, w, h);
	}

	function checklist(r, size) {
		const st = lidar.status;
		const items = [
			['LiDAR bridge', st.state === 'offline' || st.state === 'connecting' ? st.message : 'connected',
				st.state === 'offline' || st.state === 'connecting' ? COLOURS.bad : COLOURS.ok],
			['Sensor', st.state === 'ok' ? `${st.port} · ${st.hz} Hz · ${lidar.frame?.points.length ?? 0} points`
				: st.state === 'error' || st.state === 'stalled' ? st.message : '—',
			st.state === 'ok' ? COLOURS.ok : COLOURS.bad],
			['Empty wall', st.state !== 'ok' ? '—' : lidar.learning ? 'learning… keep the wall clear' : 'learnt',
				lidar.learning || st.state !== 'ok' ? COLOURS.muted : COLOURS.ok],
			['Calibration', !lidar.ready ? '—' : lidar.calibrated ? 'saved, reusing it' : 'needed',
				lidar.calibrated ? COLOURS.ok : COLOURS.muted],
			['Particles', stats.particles, stats.particles === 'ready' ? COLOURS.ok : COLOURS.muted],
		];
		const x = r.left + r.width / 2 - size * 12;
		items.forEach(([label, value, colour], i) => {
			const y = r.top + r.height * 0.2 + i * size * 1.8;
			text(label, x, y, size, COLOURS.muted);
			text(value, x + size * 8, y, size, colour);
		});
	}

	function targets(r, size) {
		TARGETS.forEach((t, i) => {
			const x = r.left + t.x * r.width;
			const y = r.top + t.y * r.height;
			const step = lidar.calibStep;
			const colour = i === step ? COLOURS.accent : i < step ? COLOURS.ink : COLOURS.dim;
			const arm = size * 3;
			g.strokeStyle = colour;
			g.lineWidth = 2;
			g.beginPath();
			g.moveTo(x - arm, y);
			g.lineTo(x + arm, y);
			g.moveTo(x, y - arm);
			g.lineTo(x, y + arm);
			g.stroke();
			ring(x, y, size * 1.6, colour);
			if (i < step) {
				g.fillStyle = colour;
				g.beginPath();
				g.arc(x, y, size * 0.6, 0, Math.PI * 2);
				g.fill();
			}
			if (i === step && lidar.calibProgress > 0) {
				g.lineWidth = size * 0.4;
				g.beginPath();
				g.arc(x, y, size * 2.3, -Math.PI / 2, -Math.PI / 2 + lidar.calibProgress * Math.PI * 2);
				g.stroke();
			}
			text(`${i + 1}`, x + size * 1.2, y - size * 1.2, size, colour, 'left', 'bold');
		});
	}

	// Rings under live touches, on the image: what the operator checks against their hand.
	function touchRings(r, size) {
		for (const t of lidar.frame?.tracked ?? []) {
			if (!t.touch.inside || !t.touch.screen) continue;
			const x = r.left + t.touch.screen.x * r.width;
			const y = r.top + t.touch.screen.y * r.height;
			ring(x, y, size * 2.4, t.missed ? COLOURS.muted : COLOURS.accent, 3);
			text(`#${t.id}  ${t.touch.screen.x.toFixed(2)}, ${t.touch.screen.y.toFixed(2)}`,
				x + size * 3, y + size * 0.35, size * 0.9);
		}
	}

	function grid(r) {
		g.strokeStyle = 'rgb(255 255 255 / 0.08)';
		g.lineWidth = 1;
		for (let i = 1; i < 10; i++) {
			g.beginPath();
			g.moveTo(r.left + (r.width * i) / 10, r.top);
			g.lineTo(r.left + (r.width * i) / 10, r.top + r.height);
			g.moveTo(r.left, r.top + (r.height * i) / 10);
			g.lineTo(r.left + r.width, r.top + (r.height * i) / 10);
			g.stroke();
		}
		g.strokeStyle = COLOURS.accent;
		g.lineWidth = 4;
		g.strokeRect(r.left + 2, r.top + 2, r.width - 4, r.height - 4);
	}

	function updatePanel(stage, now) {
		if (now - panelAt < 250) return; // 4 Hz is plenty for numbers a person reads
		panelAt = now;
		const st = lidar.status;
		const f = lidar.frame;
		const fg = f ? f.points.filter((p) => p.fg).length : 0;
		const tracked = f?.tracked ?? [];
		const outside = f ? f.touches.filter((t) => !t.inside).length : 0;
		const lines = [
			`stage     ${stage}`,
			`lidar     ${st.state}${st.message ? ` · ${st.message}` : ''}`,
			`sensor    ${st.port || '—'} · fw ${st.fw || '—'} · ${st.hz} Hz · ${f?.points.length ?? 0} points · ${fg} in front`,
			`wall      ${lidar.learning ? 'learning' : 'learnt'} · rotate ${lidar.view.rotate}°${lidar.view.mirror ? ' · mirrored' : ''}`,
			`calib     ${lidar.calibrated ? lidar.corners.map((c) => `(${c.x.toFixed(0)}, ${c.y.toFixed(0)})`).join(' ') + ' mm' : 'none'}`,
			`touches   ${lidar.touches.length} on image · ${outside} outside · ${f?.ignored.length ?? 0} ignored (too wide)`,
			...tracked.map((t) => `  #${t.id}`.padEnd(8) +
				(t.touch.screen ? `x ${t.touch.screen.x.toFixed(3)}  y ${t.touch.screen.y.toFixed(3)}` : 'not on the image') +
				`  · ${t.touch.n} pts · ${t.touch.w.toFixed(0)} mm wide${t.missed ? ' · held' : ''}${t.touch.inside ? '' : ' · OUTSIDE'}`),
			`render    ${stats.fps} fps · ${stats.count.toLocaleString('en')} particles`,
			'',
			'keys      D debug · C calibrate · V verify · B relearn wall · ←/→ rotate · M mirror · H panel · F fullscreen',
		];
		panel.textContent = lines.join('\n');
	}

	return {
		// Called once per animation frame.
		draw(stage, debug) {
			const now = performance.now();
			const st = lidar.status;
			troubleSince = st.state === 'ok' ? 0 : troubleSince || now;
			dot.hidden = stage !== 'live' || !troubleSince || now - troubleSince < OFFLINE_DOT_AFTER;
			panel.hidden = !debug;
			if (debug) updatePanel(stage, now);

			const show = stage !== 'live' || debug;
			canvas.classList.toggle('hidden', !show);
			if (!show) return;

			const r = imageRect();
			const size = Math.max(12, Math.min(28, r.width * 0.012));
			g.clearRect(0, 0, W, H);
			if (stage !== 'live') {
				g.fillStyle = '#000';
				g.fillRect(0, 0, W, H);
				header(stage, r, size);
			}

			if (stage === 'setup') {
				checklist(r, size);
				scanBox(r, size);
				footer(r, size, 'B relearn wall · ←/→ rotate · M mirror · C calibrate now');
			} else if (stage === 'calibrate') {
				targets(r, size);
				const step = lidar.calibStep;
				message(r, size, [
					lidar.learning ? ['Learning the empty wall… keep hands off', COLOURS.muted]
						: [`Hold a flat hand on target ${step + 1} (${CORNER_NAMES[step] ?? ''}) until the ring is full`],
					['then take it off the wall. Clockwise from top left.', COLOURS.muted, 1],
					...(lidar.calibError ? [[lidar.calibError, COLOURS.bad, 1]] : []),
				]);
				scanBox(r, size);
				footer(r, size, `Esc ${lidar.calibrated ? 'keep the old calibration' : 'start again'} · B relearn wall · ←/→ rotate · M mirror`);
			} else if (stage === 'verify') {
				grid(r);
				const f = lidar.frame;
				const inside = lidar.touches.length;
				const outside = f ? f.touches.filter((t) => !t.inside).length : 0;
				message(r, size, [
					['Touch the wall anywhere: the ring must sit under your hand'],
					[`${inside} on the image${outside ? ` · ${outside} OUTSIDE the calibrated area` : ''}`,
						outside ? COLOURS.bad : inside ? COLOURS.ok : COLOURS.muted, 1],
				]);
				touchRings(r, size);
				scanBox(r, size);
				footer(r, size, 'Enter start the wall · C calibrate again · B relearn wall');
			} else {
				// live + debug: on top of the particles
				touchRings(r, size);
				const w = Math.min(r.width * 0.3, 460);
				scanView(r.left + r.width - w - size, r.top + size, w, w * 0.42);
			}
		},
	};
}
