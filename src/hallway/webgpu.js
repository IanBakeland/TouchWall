// The hallway's WebGPU field: the touch wall's own (createEngine(), src/wall/engine.js) with the
// hallway's hand data (network.js), behind the same small interface as webgl.js: resize(),
// render(dt, time, people), toScreen(), wall, count, backend. Loaded by main.js only when the GPU
// really has WebGPU.

import * as THREE from 'three/webgpu';

import { field, touch as touchConfig } from '../shared/config.js';
import { recover } from '../shared/watchdog.js';
import { createEngine } from '../wall/engine.js';
import { MAX_PEOPLE } from './config.js';
import { createNetwork } from './network.js';

// canvas: the page's canvas · count: web particles
export async function createField({ canvas, count }) {
	const renderer = new THREE.WebGPURenderer({ canvas, antialias: false });
	await renderer.init();
	if (!renderer.backend.isWebGPUBackend) throw new Error('WebGPU could not start (the field needs WGSL compute)');
	// TouchDesigner shows the computed values as they are: no tone mapping, no sRGB encode.
	renderer.toneMapping = THREE.NoToneMapping;
	renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
	renderer.setClearColor(0x000000, 1);
	renderer.onDeviceLost = (info) => recover(`webgpu-device-lost: ${info.message}`);
	const engine = await createEngine({ renderer, count, network: createNetwork });
	let drawn = 0;
	const wall = { x: field.wallSizeX, y: field.wallSizeY };
	// people.js slots as touch slots, written in place: no allocation in the render loop. A walker has
	// strength 0 (no room in the web, no material), only a wake (network.js).
	const slots = Array.from({ length: MAX_PEOPLE }, () => ({ x: 0, y: 0, s: 0, r: touchConfig.radius, vx: 0, vy: 0, wind: 0 }));

	return {
		renderer, wall, count, backend: 'WebGPU',
		resize() {
			wall.x = field.wallSizeX;
			wall.y = wall.x * innerHeight / innerWidth; // the width stays, the height follows the window
			renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
			renderer.setSize(innerWidth, innerHeight);
			const size = renderer.getDrawingBufferSize(new THREE.Vector2());
			engine.resize(size.x, size.y, wall);
		},
		render(dt, time, persons) {
			persons.forEach((p, k) => {
				const s = slots[k];
				s.x = p.x;
				s.y = p.y;
				s.s = p.gather;
				s.vx = p.vx;
				s.wind = p.wind;
			});
			engine.frame({ dt, now: performance.now() / 1000, time, slots, phones: [], wall });
			// The textures are on the GPU now. three keeps their sources (~670 MB) in the JS heap for
			// re-uploads that never come (after a GPU reset the page starts again), so drop them, as
			// WallDemoKinect did. The hallway's own choice: the wall and the portal keep theirs.
			if (++drawn === 2) for (const t of Object.values(engine.textures)) t.image.data = null;
		},
		// wall position (m) -> CSS pixels, for the debug overlay (the field is flat at z ≈ 0)
		toScreen: (x, y) => [(x / wall.x + 0.5) * innerWidth, (0.5 - y / wall.y) * innerHeight],
	};
}
