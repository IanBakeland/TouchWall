// Innovation network: innovation names float in the web as words made of particles.
//
// 1:1 WGSL port of the live part of /project1/particle_field/geo_concepts/glsl_field
// (Particle_Web_v28), with glsl_sim fused in through springStep() (sim.wgsl). Called from
// src/wall/concepts.js through wgslFn(); the main function must stay FIRST in this file.
// words.js decides which words, where and for how long.
//
// Per word slot (id % MAX_WORDS = slot) every particle forms the letters: the word texture
// is the mould, particles gather out of the surrounding space into the letters, each at its
// own moment, so a word emerges gradually and then glides along its own gently bending
// curve. A material's own name is drawn in from all over the web; a word that belongs to a
// touched material streams out of that hand. When a word fades, sections of the letters
// loosen, drift off with the currents and take on the web's colours until they cannot be
// told apart from the cloud.
//
// Left out (dead in TouchDesigner, see DESIGN.md "Differences"): the filament branch that
// linked words to materials (`if (true)` in the original always takes the letters branch).
//
// Inputs:
//   id, prevP, prevV, prevC   as in particles.wgsl
//   rev   = (shape size (m), lift above hand (0..1 of size), unused, unused)
//   look  = (point size (px), unused, text height (m), camera distance)
//   timing = (time, formation time (s), dissolve time (s), unused)
//   sim, phys, view, touchA, touchB, zoneData, density: for springStep() (sim.wgsl)
//   hands = per-frame hand data (network.js), read with textureLoad:
//           row 0 = (x, y, strength, photo id or -1) per hand
//           row 5 = (x, y, strength 0..1, concept id) per word slot
//           row 6 = (material hand 1, hand 2 (-2 = the material's own name), age (s),
//                    seconds since it started to dissolve (0 = not))
//           row 7 = (measured text width 0..1 of the word, 0, 0, 0)
//   words = the word textures (photos.js): white text in .r, v up, layer = concept id
//   wall  = the graded wall image of this frame (the letters take the web's colours)
fn conceptStep(
	id: u32,
	prevP: vec4f,
	prevV: vec4f,
	prevC: vec4f,
	rev: vec4f,
	look: vec4f,
	timing: vec4f,
	sim: vec4f,
	phys: vec4f,
	view: vec4f,
	touchA: mat4x4f,
	touchB: mat4x4f,
	zoneData: texture_2d<f32>,
	hands: texture_2d<f32>,
	words: texture_2d_array<f32>,
	wordsSampler: sampler,
	wall: texture_2d<f32>,
	wallSampler: sampler,
	density: texture_2d<f32>,
	densitySampler: sampler
) -> mat4x4f {
	let slot = id % MAX_WORDS;
	let WA = textureLoad(hands, vec2i(i32(slot), 5), 0);
	let WB = textureLoad(hands, vec2i(i32(slot), 6), 0);
	let str = WA.z;
	let cid = WA.w;
	let age = WB.z;
	let t = timing.x;
	let camD = max(look.w, 1.0);

	var pos: vec3f;
	var col = vec3f(0.0);
	var alpha = 0.0;
	var size = 0.0;
	if (str <= 0.001) {
		// park: the word floats slowly, every word on its own path; its particles wait
		// invisibly around it
		let wc = WA.xy + 0.05 * vec2f(sin(t * 0.07 + f32(slot) * 2.1), sin(t * 0.09 + f32(slot) * 1.3))
		       + 0.02 * vec2f(snoise(vec3f(f32(slot), t * 0.05, 1.0)), snoise(vec3f(f32(slot), t * 0.05, 4.0)));
		pos = vec3f(wc + cGauss2(id, 90u) * 0.5, 0.0);
	} else {
		// word size on the wall: the real width of this concept, measured once per word in
		// photos.js (the original scans 48 x 5 texels here, per particle and per frame)
		let w = textureLoad(hands, vec2i(i32(slot), 7), 0).x;
		let ts = vec2f(textureDimensions(words, 0));
		let h = look.z;
		let textLen = h * w * ts.x / ts.y;

		// which materials this word links to
		let l1 = i32(WB.x + 0.5);
		let l2 = i32(WB.y + 0.5);
		let has1 = WB.x >= 0.0 && l1 < MAX_REVEAL && textureLoad(hands, vec2i(clamp(l1, 0, MAX_REVEAL - 1), 0), 0).w >= 0.0;
		let has2 = WB.y >= 0.0 && l2 < MAX_REVEAL && textureLoad(hands, vec2i(clamp(l2, 0, MAX_REVEAL - 1), 0), 0).w >= 0.0;
		let linked = has1 || has2;
		let own = WB.y < -1.5;                 // the touched material's own name (l2 = -2)
		let bright = select(0.6, 1.0, linked); // ambient words are quieter

		// ---------- letters ----------
		var tuv = vec2f(0.0);
		var on = false;
		for (var k = 0u; k < 40u; k++) {
			let cand = vec2f(cRnd(id, 20u + k * 2u), cRnd(id, 21u + k * 2u));
			if (textAt(words, wordsSampler, cand, cid) > 0.5) {
				tuv = cand;
				on = true;
				break;
			}
		}
		// the word travels along its own smooth, gently bending curve through the web
		// (mostly horizontal, so it stays readable), slowly moving on
		let wk = slot * 7u + u32(cid) * 13u;
		let ang = (cRnd(wk, 70u) - 0.5) * 0.7;
		let dir = vec2f(cos(ang), sin(ang));
		let pp = vec2f(-dir.y, dir.x);
		let Lp = 3.2;
		let A = WA.xy - dir * Lp * 0.5;
		let D = WA.xy + dir * Lp * 0.5;
		let Bc = mix(A, D, vec2f(0.33)) + pp * ((cRnd(wk, 71u) - 0.5) * 0.8 + 0.12 * snoise(vec3f(f32(wk), t * 0.05, 1.0)));
		let Cc = mix(A, D, vec2f(0.66)) + pp * ((cRnd(wk, 72u) - 0.5) * 0.8 + 0.12 * snoise(vec3f(f32(wk), t * 0.05, 5.0)));
		let span = textLen / Lp;
		let prog = 0.5 + 0.3 * sin(age * 0.11 - 1.5708);          // starts at one end, glides along
		let uu = clamp(prog + (tuv.x - 0.5) / w * span, 0.0, 1.0);
		let v1 = 1.0 - uu;
		let along = v1 * v1 * v1 * A + 3.0 * v1 * v1 * uu * Bc + 3.0 * v1 * uu * uu * Cc + uu * uu * uu * D;
		let tg = normalize(3.0 * v1 * v1 * (Bc - A) + 6.0 * v1 * uu * (Cc - Bc) + 3.0 * uu * uu * (D - Cc) + 1e-5);
		var letter = along + vec2f(-tg.y, tg.x) * (tuv.y - 0.5) * h;
		// letters are held together by magnetic forces: the outline trembles, and a few
		// particles keep breaking loose for a moment and are pulled back
		if (cRnd(id, 33u) < 0.12) {
			let lp = fract(cRnd(id, 34u) + t * mix(0.08, 0.2, cRnd(id, 35u)));
			let outV = sin(lp * 3.14159);
			let da = cRnd(id, 36u) * TAU;
			letter += (vec2f(cos(da), sin(da)) * 0.07
			         + vec2f(snoise(vec3f(letter * 3.0, t * 0.3)), snoise(vec3f(letter * 3.0 + 5.0, t * 0.3))) * 0.04) * outV;
		} else {
			letter += 0.005 * vec2f(snoise(vec3f(letter * 4.0, t * 0.5)), snoise(vec3f(letter * 4.0 + 3.0, t * 0.5)));
		}

		// emerging: the material's own name is sucked in from the web; a word that belongs
		// to a touched material streams out of that hand; a floating word gathers out of
		// the surrounding space. Every particle at its own moment.
		var srcP: vec2f;
		var ctrl: vec2f;
		if (own) {
			let fa = cRnd(id, 30u) * TAU;
			let halfW = view.zw * 0.5;
			srcP = letter + vec2f(cos(fa), sin(fa) * 0.6) * mix(0.8, 3.0, sqrt(cRnd(id, 34u)));
			srcP = clamp(srcP, view.xy - halfW * 0.98, view.xy + halfW * 0.98);
			let dd = letter - srcP;
			ctrl = mix(srcP, letter, vec2f(0.45)) + vec2f(-dd.y, dd.x) * (cRnd(id, 37u) - 0.5) * 0.7;
		} else if (linked) {
			let hp = textureLoad(hands, vec2i(clamp(select(l2, l1, has1), 0, MAX_REVEAL - 1), 0), 0).xy;
			srcP = hp + cGauss2(id, 30u) * 0.05;
			let dd = letter - srcP;
			ctrl = mix(srcP, letter, vec2f(0.5)) + vec2f(-dd.y, dd.x) * (cRnd(id, 37u) - 0.5) * 0.8;
		} else {
			srcP = letter + cGauss2(id, 30u) * 0.45 + vec2f(0.0, 0.1);
			ctrl = mix(srcP, letter, vec2f(0.5)) + cGauss2(id, 39u) * 0.15;
		}
		let d = cRnd(id, 31u) * select(0.6, 0.8, own) * timing.y;
		let e = smoothstep(d, d + select(0.5, 0.9, own) * timing.y, age);
		let ee = e * e * (3.0 - 2.0 * e);
		let path = (1.0 - ee) * (1.0 - ee) * srcP + 2.0 * (1.0 - ee) * ee * ctrl + ee * ee * letter;
		pos = vec3f(path, mix((cRnd(id, 32u) - 0.5) * 0.4, 0.03, ee));

		// reclaimed by the web: when the word is no longer active, sections of the letters
		// loosen at their own pace and single particles drift off with the currents, slowly
		// taking on the web's colours. No swirl, no pull to a centre, no burst.
		var alphaV = 1.0;
		var webMix = 0.0;
		let fadeT = WB.w;
		if (fadeT > 0.0) {
			let pf = clamp(fadeT / max(timing.z, 0.1), 0.0, 1.0);
			let sect = 0.5 + 0.5 * snoise(vec3f(pos.xy * 2.2, f32(slot) * 3.1 + cid));
			let dl = sect * 0.55 + cRnd(id, 38u) * 0.25;
			let q = smoothstep(dl, dl + 0.35, pf);
			if (q > 0.0) {
				let p0 = pos.xy;
				let fl = vec2f(snoise(vec3f(p0 * 0.7, t * 0.05)), snoise(vec3f(p0 * 0.7 + 5.0, t * 0.05)));
				let fl2 = vec2f(snoise(vec3f(p0 * 2.0 + fl, t * 0.08 + 3.0)), snoise(vec3f(p0 * 2.0 + fl + 7.0, t * 0.08)));
				// every particle its own direction (only lightly bent by the currents), so a
				// word breaks up into dust instead of sliding away as one streak
				let ra = cRnd(id, 43u) * TAU;
				let drift = normalize(vec2f(cos(ra), sin(ra)) + 0.35 * fl + 1e-4);
				pos = vec3f(pos.xy + drift * q * (0.08 + 0.22 * cRnd(id, 41u)) + fl2 * 0.04 * q,
				            pos.z + (cRnd(id, 42u) - 0.5) * 0.3 * q);
				webMix = smoothstep(0.05, 0.5, q);
				alphaV = 1.0 - smoothstep(0.35, 0.9, q);
			}
		}
		// the letters take the colours of the web around them, a little lighter, so the word
		// is made of the same particles as everything else
		let web = textureSampleLevel(wall, wallSampler, wallTex(letter, view), 0.0).rgb;
		col = mix(web * 1.6, vec3f(1.0, 0.98, 0.95), vec3f(0.45));
		// a loosened particle takes the web's colour where it drifts to
		let webHere = textureSampleLevel(wall, wallSampler, wallTex(pos.xy, view), 0.0).rgb;
		col = mix(col, webHere * 1.3, vec3f(webMix));
		if (own) {
			// travels in with the colours of the web, settles bright and readable
			col = mix(webHere * 1.6, col, vec3f(smoothstep(0.7, 1.0, ee)));
		}
		if (on) {
			alpha = select(ee, mix(0.85, 1.0, ee) * step(0.001, e), own) * bright * alphaV;
		}
		size = look.x * mix(0.75, 1.0, cRnd(id, 33u));
	}

	pos = vec3f((pos.xy - view.xy) * (camD - pos.z) / camD + view.xy, pos.z);
	let targetSz = select(0.0, size, alpha > 0.0);
	// blobW 3 = letters, also while dissolving: followed exactly, the physics would smear a
	// fading word into a streak (1 = parked)
	return springStep(id, prevP, prevV, prevC, pos, vec4f(col, alpha), targetSz, select(3.0, 1.0, str <= 0.001),
	                  sim, phys, view, unpackTouches(touchA, touchB), hands, zoneData, density, densitySampler);
}

const TAU = 6.28318530718;
const MAX_WORDS = 6u;      // must match MAX_WORDS in src/wall/words.js
const MAX_REVEAL = 8;      // hand slots in row 0 of the hand data (one per touch)

// Random 0..1 per (element, salt) with this shader's own salt constant (as in TouchDesigner).
fn cRnd(i: u32, salt: u32) -> f32 {
	return f32(hashU((i * 0x9E3779B9u) ^ hashU(salt * 0x85EBCA6Bu + 0x13579BDu))) / 4294967295.0;
}

fn cGauss2(i: u32, salt: u32) -> vec2f {
	let r = sqrt(-2.0 * log(max(cRnd(i, salt), 1e-6)));
	let a = cRnd(i, salt + 1u) * TAU;
	return r * vec2f(cos(a), sin(a));
}
