// HTML layer on top of the wall: how to join with a phone, a name tag per phone zone and
// the floating innovation words (words.js). The join text and tags are not in TouchDesigner
// (there the phone URL is only in LEESMIJ.txt); added so visitors see that the wall can be
// steered from a phone, and which zone is theirs. TouchDesigner draws the words in particles.
//
// Plain DOM instead of drawing text on the GPU: text stays sharp at every size, is
// readable for screen readers, and costs nothing while it does not change.

import * as THREE from 'three/webgpu';
import { renderSVG } from 'uqr';

const TAG_MIN_STRENGTH = 0.02; // below this a fading zone hides its tag

const smooth = (t) => t * t * (3 - 2 * t);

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

		// Every frame: the floating words (network.update()). A word writes itself in from
		// left to right (write), and when it leaves slides off the nearest side of the wall,
		// rising a little and speeding up (leave).
		updateWords(list) {
			const rect = canvas.getBoundingClientRect();
			const m = toScreen(1, 0, rect)[0] - toScreen(0, 0, rect)[0]; // pixels per metre on the wall
			list.forEach((w, i) => {
				const el = wordEl(i);
				const show = w.str > 0;
				if (el.shown !== show) {
					el.shown = show;
					el.style.visibility = show ? 'visible' : 'hidden';
				}
				if (!show) return;
				const name = concepts[w.concept]?.name ?? '';
				if (el.textContent !== name) el.textContent = name;

				let [x, y] = toScreen(w.x, w.y, rect);
				const out = w.leave * w.leave * w.leave; // slow start, then away
				const dir = w.x < 0 ? -1 : 1;
				const size = conceptCfg.textHeight * w.scale * m;
				// estimated, not measured: reading offsetWidth here would force a layout per word
				const halfWidth = size * 0.4 * name.length * 0.5;
				const toEdge = dir > 0 ? rect.right - x : x - rect.left;
				x += dir * out * (toEdge + halfWidth + 20);
				y -= out * m * 0.4;
				el.style.fontSize = `${size.toFixed(1)}px`;
				el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`;
				el.style.setProperty('--write', smooth(Math.min(w.write, 1)).toFixed(3));
				el.style.opacity = (1 - smooth(Math.max(w.leave - 0.75, 0) / 0.25)).toFixed(3);
			});
		},
	};
}
