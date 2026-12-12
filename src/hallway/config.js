// The hallway screen's own settings (hallway.html, from WindowsKinectProjects' WallDemoKinect).
// The particle wall itself is the touch wall's (src/wall/engine.js) with its values from
// src/shared/config.js; the hallway only switches off what it does not show (applyHallway()).
// Live tuning from the DevTools console: window.hallway.CFG (most values apply on the next frame).
// Plain data, no browser APIs: test/hallway.test.js imports it in Node.

import { MAX_TOUCHES } from '../shared/config.js';

export const CFG = {
	photoSize: 512,        // WebGL2 field: px per photo in its texture array
	debug: false,          // D: infrared view + movement arrows
	wakeRadius: 0.9,       // m on the wall: spread of a walker's wake (the wall's hand: 0.45)

	// The WebGL2 field (webgl.js, GPUs without WebGPU): the previous field, unchanged. It has no
	// materials or bridges; a standing person gathers the web into a shape instead.
	webgl: {
		wallWidth: 6.0, seed: 4, blobs: 5, blobFraction: 0.93, blobSizeMin: 0.95, blobSizeMax: 1.4,
		warp: 0.7, edgeDust: 0.8, webAlpha: 0.1, pointSize: 2.4,
		flowSpeed: 1.0, drift: 0.45, shimmer: 0.3, turbulence: 0.8, depth: 0.15, depthFog: 0.1, shading: 0.7,
		imageCycle: 20, response: 1.0, damping: 1.0, freeFraction: 0.25,
		vibrance: 0.6, contrast: 0.25, warmth: 0.04, exposure: 0.1,
	},

	// How people move the field (people.js computes this, the shaders apply it)
	people: {
		gatherRadius: 1.0,   // m on the wall: size of the gathered shape (WebGL2 field) and of the debug ring
		gatherY: -0.1,       // m on the wall (0 = middle): height where it forms
		stillSpeed: 0.15,    // m/s over the floor: slower than this counts as standing (body sway is ~0.05)
		stillDelay: 0.5,     // s of standing before the material starts to gather
		attack: 1.6,         // s to fully gather: slow enough to read as calm, not a burst
		release: 2.5,        // s to dissolve after the person moves on or leaves
		walkMin: 0.25, walkFull: 0.9,   // m/s: wind starts / is full (walking is ~1.2)
		windRadius: 1.8,     // WebGL2 field: m on the wall around the person (1.6× taller than wide)
		windDrag: 8,         // WebGL2 field: 1/s, how fast particles near a walker take on their speed
		windBoost: 2.6,      // WebGL2 field: particles near a walker move this many times the walker's speed
		follow: 0.15,        // s: the shapes trail the person a little, never rigidly
		velocitySmooth: 0.25,   // s: smoothing of the Kinect's ~1 cm joint jitter before it becomes speed
		// Nobody there: an invisible visitor stands still at a random spot now and then, so the wall forms a
		// material by itself, calmly (slot AMBIENT_SLOT)
		ambient: {
			gap: 5,            // s without anyone before the next one (also after the last person left)
			hold: 12,          // s it stays
			spread: 0.8,       // share of the wall's width it picks spots from
		},
	},

	// Kinect v2 placement. Calibrate on site: these depend on where the sensor sits.
	kinect: {
		width: 3.5,          // m across the room that span the whole wall (the Kinect sees ~3.5 m at 2.5 m distance)
		mirror: false,       // true if the sensor faces the other way (people move opposite on the wall)
	},
};

// Person slots: Kinect body slots 0–5, slot 6 = mouse (drag to test), slot 7 = the ambient visitor: one
// per touch slot of the shaders.
export const MAX_PEOPLE = MAX_TOUCHES;
export const MOUSE_SLOT = 6;
export const AMBIENT_SLOT = 7;

// The touch wall's settings as the hallway shows them: no text on the wall (docs/hallway.md), so no
// floating innovation words and no hidden names in the materials, and material particles in step
// with the web (1.2 x, as WallDemoKinect: fewer on a slow GPU, ?points=). Called once, before
// createEngine(), like the portal's overrides; the hallway is a page of its own, so the touch wall
// never sees this. count = web particles.
export function applyHallway({ concepts, reveal }, count) {
	concepts.on = false;
	reveal.hidden = 0;
	reveal.points = Math.round(count * 1.2);
}
