// HTML layer on top of the wall: how to join with a phone and a name tag per phone zone.
// Neither is in TouchDesigner (there the phone URL is only in LEESMIJ.txt); added so visitors
// see that the wall can be steered from a phone, and which zone is theirs. The innovation
// words are drawn on the GPU, as in TouchDesigner (words.wgsl).
//
// Plain DOM instead of drawing text on the GPU: text stays sharp at every size, is
// readable for screen readers, and costs nothing while it does not change.

import * as THREE from 'three/webgpu';
import { renderSVG } from 'uqr';

const TAG_MIN_STRENGTH = 0.02; // below this a fading zone hides its tag

// cfg = shared zone config, read live: tags sit on the zone's edge (cfg.radius, m),
// not on top of the formation.
export function createOverlay({ canvas, camera, library, cfg }) {
	const join = document.querySelector('#join');
	const joinUrl = document.querySelector('#join-url');
	const joinText = document.querySelector('#join-text');
	const joinQr = document.querySelector('#join-qr');
	const joinCount = document.querySelector('#join-count');
	const tagLayer = document.querySelector('#tags');
	const point = new THREE.Vector3();

	// one tag per zone slot, created once and reused
	const tags = [];
	function tag(i) {
		if (!tags[i]) {
			const el = document.createElement('div');
			el.className = 'tag';
			el.innerHTML =
				'<div class="tag-inner"><span class="tag-group"></span><span class="tag-product"></span></div>';
			tagLayer.append(el);
			tags[i] = { el, key: '', parts: el.firstChild.children };
		}
		return tags[i];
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
				// a product shows its own name above it (words.js), as for a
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
					// no zone number: visitors find their pick by its name (their phone says where)
					t.parts[0].textContent = library.groups[sl.group]?.name ?? '';
					t.parts[1].textContent = product ? `${product.title} · ${product.exhibitor}` : '';
				}
				// Just above the zone, or below it when there is no room at the top of the screen
				// (same rule as labelCenter() in TouchDesigner's glsl_field).
				let [x, y] = toScreen(sl.x, sl.y + cfg.radius, rect);
				const below = y < rect.top + rect.height * 0.12;
				if (below) [x, y] = toScreen(sl.x, sl.y - cfg.radius, rect);
				t.el.classList.toggle('below', below);
				t.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
			});
			joinCount.textContent = `${used} of ${slots.length} phones on the wall`;
		},
	};
}
