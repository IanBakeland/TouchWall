// HTML layer on top of the wall: a name tag per phone zone, and the call to touch's
// instruction (invite.js) inside the opened web. Not in TouchDesigner; added so
// visitors see which zone is theirs. How to join with a phone is on a printed QR code
// (npm run qr-pdf), not on the wall. The innovation words are drawn on the GPU, as in
// TouchDesigner (words.wgsl).
//
// Plain DOM instead of drawing text on the GPU: text stays sharp at every size, is
// readable for screen readers, and costs nothing while it does not change.

import * as THREE from 'three/webgpu';

const TAG_MIN_STRENGTH = 0.02; // below this a fading zone hides its tag
const TEXT = 0.11;             // the call to touch's text height on the wall (m), whatever the hole's size

// cfg = shared zone config, read live: tags sit on the zone's edge (cfg.radius, m),
// not on top of the formation.
export function createOverlay({ canvas, camera, library, cfg, inviteText }) {
	const tagLayer = document.querySelector('#tags');
	const inviteEl = document.querySelector('#invite');
	inviteEl.firstChild.textContent = inviteText;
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

	return {
		toggle() {
			visible = !visible;
			tagLayer.hidden = !visible;
			return visible;
		},

		// Every frame: the call to touch { x, y, r, text } (invite.js) or null, centred on the hole.
		invite(call) {
			inviteEl.style.opacity = call ? call.text.toFixed(3) : '0';
			if (!call?.text) return;
			const rect = canvas.getBoundingClientRect();
			const [x, y] = toScreen(call.x, call.y, rect);
			const m = toScreen(call.x + 1, call.y, rect)[0] - x; // pixels per metre
			const d = 2 * call.r * m;
			inviteEl.style.width = inviteEl.style.height = `${d.toFixed(1)}px`;
			inviteEl.style.fontSize = `${(TEXT * m).toFixed(1)}px`;
			inviteEl.style.transform = `translate(${(x - d / 2).toFixed(1)}px, ${(y - d / 2).toFixed(1)}px)`;
		},

		// Every frame: place the tags at their zones (zones drift slowly). Only position and
		// opacity change per frame; the text only when the zone's content changes.
		update(slots) {
			if (!visible) return;
			const rect = canvas.getBoundingClientRect();
			slots.forEach((sl, i) => {
				const t = tag(i);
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
		},
	};
}
