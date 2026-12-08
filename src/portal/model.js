// The LED portal as a 3D model, built like aaw-virtual-demo's portal (js/scene/room.js, "The
// portal"): a box tunnel of Matrix frames (two walls and a roof), LED walls on the inside of both
// walls, a reflective foil under the roof, and at both ends a matte black front with a thin white
// light line round the opening and across the floor. Sizes: config.portal.
//
// Centred on the origin, floor at y = 0, walked through along z (the fronts at z = ±depth / 2).
// The LED walls show `wallImage` (the particle wall rendered by engine.js): the left half of
// the image on the left wall, the right half on the right wall, as in the virtual demo.

import * as THREE from 'three/webgpu';
import { colorSpaceToWorking, texture, uv, vec2 } from 'three/tsl';

import { portal as cfg } from '../shared/config.js';

export function createPortalModel(wallImage) {
	const group = new THREE.Group();
	const { width, height: h, depth: D, frame, line: lw } = cfg;
	const [mw, mh, mt] = cfg.mouth;
	const R = width / 2;
	const ri = R + 0.04;     // the frames stand just outside the LED panels
	const ro = ri + frame;
	const z0 = -D / 2;
	const z1 = D / 2;

	const mats = {
		frame: new THREE.MeshStandardMaterial({ color: 0x3d4140, roughness: 0.55, metalness: 0.3 }),
		mouth: new THREE.MeshStandardMaterial({ color: 0x101013, roughness: 0.8, metalness: 0.1 }),
		light: new THREE.MeshBasicMaterial({ color: 0xffffff }),
		foil: new THREE.MeshStandardMaterial({ color: 0x0c0c0f, roughness: 0.2, metalness: 0.9 }),
	};

	// an axis-aligned box from (x0, y0, za) to (x1, y1, zb)
	function box(x0, x1, y0, y1, za, zb, material) {
		const mesh = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, y1 - y0, zb - za), material);
		mesh.position.set((x0 + x1) / 2, (y0 + y1) / 2, (za + zb) / 2);
		group.add(mesh);
	}

	for (const s of [-1, 1]) {
		box(s > 0 ? ri : -ro, s > 0 ? ro : -ri, 0, h + frame, z0, z1, mats.frame); // a wall
		// its LED panels, facing into the tunnel
		const screen = new THREE.Mesh(new THREE.PlaneGeometry(D, h), ledMaterial(wallImage, s < 0 ? 0 : 0.5));
		screen.rotation.y = -s * Math.PI / 2;
		screen.position.set(s * (R + 0.02), h / 2, 0);
		group.add(screen);
	}
	box(-ro, ro, h, h + frame, z0, z1, mats.frame); // the roof
	const foil = new THREE.Mesh(new THREE.PlaneGeometry(2 * ri, D).rotateX(Math.PI / 2), mats.foil);
	foil.position.set(0, h - 0.01, 0);
	group.add(foil);

	// the fronts: beside and above the opening, its light lines, and a line across the floor
	const xo = ro + mw;
	const yo = h + frame + mh;
	for (const [za, zb, face] of [[z0 - mt, z0, z0 - mt], [z1, z1 + mt, z1 + mt]]) {
		const out = Math.sign(face);
		const f0 = Math.min(face, face + out * 0.004);
		const f1 = Math.max(face, face + out * 0.004);
		for (const s of [-1, 1]) {
			box(s > 0 ? ri : -xo, s > 0 ? xo : -ri, 0, yo, za, zb, mats.mouth);
			box(s > 0 ? ri : -ri - lw, s > 0 ? ri + lw : -ri, 0, h + lw, f0, f1, mats.light);
		}
		box(-ri, ri, h, yo, za, zb, mats.mouth);
		box(-ri - lw, ri + lw, h, h + lw, f0, f1, mats.light);
		box(-ri, ri, 0, 0.004, Math.min(face, face - out * lw), Math.max(face, face - out * lw), mats.light);
	}

	return group;
}

// An LED wall: its half of the wall image (u0 = 0 the left half, 0.5 the right half), unlit.
// The wall image holds the values the touch wall shows as they are (no sRGB encode, see
// main.js); this page encodes its output to sRGB for the lit model, so the image is decoded
// first and comes out on screen exactly as on the touch wall.
function ledMaterial(wallImage, u0) {
	const material = new THREE.MeshBasicNodeMaterial();
	// a render target's rows run top-down: flip v, or the wall stands on its head
	const image = texture(wallImage, uv().mul(vec2(0.5, -1)).add(vec2(u0, 1)));
	material.colorNode = colorSpaceToWorking(image, THREE.SRGBColorSpace);
	return material;
}
