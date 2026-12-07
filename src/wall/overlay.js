// HTML layer on top of the wall: how to join with a phone, a name tag per phone zone and
// the floating innovation words (words.js). The join text and tags are not in TouchDesigner
// (there the phone URL is only in LEESMIJ.txt); added so visitors see that the wall can be
// steered from a phone, and which zone is theirs. TouchDesigner draws the words in particles.
//
// Plain DOM instead of drawing text on the GPU: text stays sharp at every size, is
// readable for screen readers, and costs nothing while it does not change.

import * as THREE from 'three/webgpu';
import { renderSVG } from 'uqr';
import { rndC, wordCurve } from './words.js';

const TAG_MIN_STRENGTH = 0.02; // below this a fading zone hides its tag

const smooth = (t) => t * t * (3 - 2 * t);
const clamp01 = (v) => Math.min(Math.max(v, 0), 1);
const TAU = Math.PI * 2;

// Letter centres of a text as fractions 0..1 of its width, and the width in em, measured once
// per name in the words' font (canvas, so the page never has to lay out to measure).
const measure = new OffscreenCanvas(1, 1).getContext('2d');
measure.font = "bold 100px 'Helvetica Neue', Helvetica, Arial, sans-serif";
function setLetters(el, name) {
	const chars = [...name.toUpperCase()];
	const widths = chars.map((c) => measure.measureText(c).width / 100 - 0.01); // letter-spacing -0.01em
	const total = widths.reduce((a, b) => a + b, 0) || 1;
	let x = 0;
	el.centres = widths.map((wd) => (x += wd) / total - wd / 2 / total);
	el.width = total;
	el.name = name;
	el.replaceChildren(...chars.map((c) => {
		const span = document.createElement('span');
		span.textContent = c === ' ' ? '\u00a0' : c;
		return span;
	}));
	el.letters = [...el.children];
}

// cfg = shared zone config, read live: tags sit on the zone's edge (cfg.radius, m),
// not on top of the formation. concepts = innovation names, conceptCfg = config.concepts.
export function createOverlay({ canvas, camera, library, concepts, cfg, conceptCfg }) {
	const join = document.querySelector('#join');
	const joinUrl = document.querySelector('#join-url');
	const joinText = document.querySelector('#join-text');
	const joinQr = document.querySelector('#join-qr');
	const joinCount = document.querySelector('#join-count');
	const tagLayer = document.querySelector('#tags');
	const wordLayer = document.querySelector('#words');
	const point = new THREE.Vector3();

	// one tag per zone slot, created once and reused
	const tags = [];
	function tag(i) {
		if (!tags[i]) {
			const el = document.createElement('div');
			el.className = 'tag';
			el.innerHTML =
				'<div class="tag-inner"><span class="tag-zone"></span><span class="tag-group"></span><span class="tag-product"></span></div>';
			tagLayer.append(el);
			tags[i] = { el, key: '', parts: el.firstChild.children };
		}
		return tags[i];
	}

	// one element per word slot (words.js MAX_WORDS), created once and reused
	const wordEls = [];
	function wordEl(i) {
		if (!wordEls[i]) {
			const el = document.createElement('div');
			el.className = 'word';
			el.style.visibility = 'hidden';
			wordLayer.append(el);
			wordEls[i] = el;
		}
		return wordEls[i];
	}

	// wall meters (z = 0) -> page pixels, through the wall camera
	function toScreen(x, y, rect) {
		point.set(x, y, 0).project(camera);
		return [rect.left + (point.x * 0.5 + 0.5) * rect.width, rect.top + (0.5 - point.y * 0.5) * rect.height];
	}

	let visible = true;
	let online = false;
	let url = '';

	function renderJoin() {
		join.hidden = !visible || !online || !url;
	}

	return {
		setOnline(value) {
			online = value;
			renderJoin();
		},
		// url = the phone page. Local (lan = true) it is a short address people can also
		// type, valid on this Wi-Fi only; online it holds the room code, so only the QR code.
		setJoin(value, lan) {
			if (value === url) return;
			url = value;
			// the SVG is generated here from our own URL, never from outside input
			joinQr.innerHTML = renderSVG(url, { border: 2, ecc: 'M' });
			joinText.textContent = lan
				? 'Scan the code, or open this on your phone (same Wi-Fi):'
				: 'Scan the code with your phone camera.';
			joinUrl.textContent = lan ? url.replace(/^http:\/\//, '') : '';
			renderJoin();
		},
		toggle() {
			visible = !visible;
			tagLayer.hidden = !visible;
			renderJoin();
			return visible;
		},

		// Every frame: place the tags at their zones (zones drift slowly). Only position and
		// opacity change per frame; the text only when the zone's content changes.
		update(slots) {
			if (!visible) return;
			const rect = canvas.getBoundingClientRect();
			let used = 0;
			slots.forEach((sl, i) => {
				const t = tag(i);
				if (sl.s > TAG_MIN_STRENGTH && sl.owner !== null) used++;
				// a product writes its own name in particles above it (words.js), as for a
				// touch: no HTML tag on top of that, only for a subcategory without product
				const show = sl.s > TAG_MIN_STRENGTH && sl.owner !== null && sl.product < 0;
				t.el.style.opacity = show ? String(Math.min(1, sl.s * 1.4)) : '0';
				// a faded-out tag keeps its old text: hide it from screen readers too
				if (t.shown !== show) t.el.setAttribute('aria-hidden', String(!(t.shown = show)));
				if (!show) return;

				const key = `${sl.group}/${sl.product}`;
				if (key !== t.key) {
					t.key = key;
					const product = sl.product >= 0 ? library.photos[sl.product] : null;
					t.parts[0].textContent = `Zone ${String(i + 1).padStart(2, '0')}`;
					t.parts[1].textContent = library.groups[sl.group]?.name ?? '';
					t.parts[2].textContent = product ? `${product.title} · ${product.exhibitor}` : '';
				}
				// Just above the zone, or below it when there is no room at the top of the screen
				// (same rule as labelCenter() in TouchDesigner's glsl_field).
				let [x, y] = toScreen(sl.x, sl.y + cfg.radius, rect);
				const below = y < rect.top + rect.height * 0.12;
				if (below) [x, y] = toScreen(sl.x, sl.y - cfg.radius, rect);
				t.el.classList.toggle('below', below);
				t.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
			});
			joinCount.textContent = `${used} / ${slots.length} zones in use`;
		},

		// Every frame: the floating words (network.update()), as TD's word particles moved:
		// every letter sits on the word's slowly gliding curve (wordCurve() in words.js),
		// gathers in at its own moment, roughly left to right, out of a soft blur, and when
		// the word leaves, breaks loose at its own pace and drifts off with the currents.
		updateWords(list) {
			const rect = canvas.getBoundingClientRect();
			const m = toScreen(1, 0, rect)[0] - toScreen(0, 0, rect)[0]; // pixels per metre on the wall
			list.forEach((w, slot) => {
				const el = wordEl(slot);
				const show = w.str > 0;
				if (el.shown !== show) {
					el.shown = show;
					el.style.visibility = show ? 'visible' : 'hidden';
				}
				if (!show) return;
				const name = concepts[w.concept]?.name ?? '';
				if (el.name !== name) setLetters(el, name);

				const h = conceptCfg.textHeight * w.scale; // letter height on the wall (m)
				el.style.fontSize = `${(h * m).toFixed(1)}px`;
				const curve = wordCurve(slot, w, el.width * h);
				const n = el.letters.length;
				const wk = slot * 7 + w.concept * 13;
				const flowA = rndC(wk, 80) * TAU; // the current this word drifts off with
				el.letters.forEach((span, i) => {
					const r = (salt) => rndC(wk * 61 + i, salt);
					let [px, py] = curve.point(curve.start + curve.span * el.centres[i]);
					const [tx, ty] = curve.tangent(curve.start + curve.span * el.centres[i]);
					// alive: a letter breathes a little
					px += 0.006 * Math.sin(w.age * 0.9 + r(1) * TAU);
					py += 0.008 * Math.sin(w.age * 0.7 + r(2) * TAU);

					// gathering in: from scattered (the own name from further off) into place
					const d = 0.4 * (n > 1 ? i / (n - 1) : 0) + 0.1 * r(3);
					const e = smooth(clamp01((w.write - d) / 0.5));
					const fa = r(4) * TAU;
					const from = (w.own ? 0.5 + 0.6 * r(5) : 0.12 + 0.25 * r(5)) * (1 - e);
					px += Math.cos(fa) * from;
					py += Math.sin(fa) * from * 0.6 - 0.05 * (1 - e);

					// breaking up: its own direction, lightly bent by the current, slowly
					const dl = 0.5 * r(6);
					const q = smooth(clamp01((w.leave - dl) / 0.45));
					const ra = r(7) * TAU;
					let ddx = Math.cos(ra) + 0.6 * Math.cos(flowA);
					let ddy = Math.sin(ra) + 0.6 * Math.sin(flowA) + 0.3;
					const dn = Math.hypot(ddx, ddy) || 1;
					const far = q * (0.12 + 0.3 * r(8));
					px += (ddx / dn) * far;
					py += (ddy / dn) * far;

					const [sx, sy] = toScreen(px, py, rect);
					const turn = -Math.atan2(ty, tx) + (r(9) - 0.5) * 0.8 * q;
					const blur = ((1 - e) * 0.3 + q * 0.35) * h * m;
					const alpha = e * (1 - smooth(clamp01((q - 0.35) / 0.55))) * (w.ambient ? 0.7 : 1);
					span.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px) rotate(${turn.toFixed(3)}rad) translate(-50%, -50%)`;
					span.style.opacity = alpha.toFixed(3);
					const f = blur > 0.3 ? `blur(${blur.toFixed(1)}px)` : '';
					if (span.style.filter !== f) span.style.filter = f;
				});
			});
		},
	};
}
