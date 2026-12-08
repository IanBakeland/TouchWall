// The LED portal page (portal.html): a 3D model of the portal (model.js) whose two LED walls show
// the same particle wall as the touch wall (engine.js), seen from wherever you like.
//
// - Not touchable: clicks and drags only move the view. The particles react to phones only.
// - Phones: the portal has its own room (VITE_PORTAL_ROOM, npm run qr-pdf -- --portal), so its
//   printed QR code steers the portal and the wall's steers the wall, never both.
// - Mouse: drag = look around (orbit), wheel = zoom, right-drag or shift-drag = move.
//   MacBook touchpad: two-finger swipe = look around, pinch = zoom (browsers send both as wheel
//   events, a pinch with ctrlKey). OrbitControls does the mouse and touch screens; the wheel is
//   handled here, because OrbitControls only zooms with it.
//   Double-click starts the view over; F = full screen.
// ?room= overrides the room, ?points= the number of particles, like on the wall.

import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

import './portal.css';
import {
	concepts as conceptConfig, field, MAX_TOUCHES, portal as portalConfig, reveal as revealConfig, touch as touchConfig,
	view, zones as zoneConfig,
} from '../shared/config.js';
import { createEngine } from '../wall/engine.js';
import { frameDrawn, ready, recover, startWatchdog } from '../shared/watchdog.js';
import { connectPhones } from '../wall/phoneLink.js';
import { wallRoom } from '../shared/phoneApi.js';
import { createPortalModel } from './model.js';

const canvas = document.querySelector('#portal');
const message = document.querySelector('#message');

// the view the page opens with (and double-click returns to): in front of the portal, a little to
// the side, so both LED walls and the depth of the tunnel show
const HOME = { position: new THREE.Vector3(1.1, 1.65, 6.6), target: new THREE.Vector3(0, 1.2, -0.3) };
// nobody touches the portal: every touch slot stays empty
const NO_TOUCH = Array.from({ length: MAX_TOUCHES }, () => ({ x: 0, y: 0, s: 0, r: touchConfig.radius, vx: 0, vy: 0 }));

init().catch((err) => {
	console.error(err);
	showMessage(`Could not start: ${err.message}`);
	if (window.touchwallApp) recover(`start failed: ${err.message}`); // the desktop app tries again
});

async function init() {
	if (!navigator.gpu) {
		showMessage('This browser has no WebGPU. Use a recent Chrome, Edge or Safari 26.');
		return;
	}
	const renderer = new THREE.WebGPURenderer({ canvas, antialias: true });
	await renderer.init();
	if (!renderer.backend.isWebGPUBackend) {
		showMessage('WebGPU could not start on this device (the particle wall needs WGSL compute).');
		return;
	}
	// sRGB output for the lit model; the LED walls undo it (model.js), so they look like the wall.
	// No tone mapping: it would change the wall's colours.
	renderer.toneMapping = THREE.NoToneMapping;
	renderer.outputColorSpace = THREE.SRGBColorSpace;
	// a GPU reset: start the page again (watchdog.js)
	renderer.onDeviceLost = (info) => {
		showMessage('The graphics card was reset. Restarting…');
		recover(`WebGPU device lost: ${info.message}`);
	};

	const params = new URLSearchParams(location.search);
	showMessage('Loading photos…');
	// this page only: other forms than the touch wall, and smaller materials, three per LED wall
	field.seed = portalConfig.seed;
	revealConfig.size = portalConfig.materialSize;
	revealConfig.hands = portalConfig.hands;
	zoneConfig.radius = portalConfig.zoneRadius;
	zoneConfig.drift = portalConfig.zoneDrift;
	conceptConfig.textHeight = portalConfig.textHeight;
	const pointsParam = Math.floor(Number(params.get('points')));
	const engine = await createEngine({
		renderer, count: pointsParam > 0 ? pointsParam : field.numPoints, zoneSlots: portalConfig.slots,
	});
	showMessage('');

	// the wall image on the LED walls: the whole 6 x 2.5 m wall (see config.portal)
	const wall = { x: field.wallSizeX, y: field.wallSizeY };
	const pixelRatio = Math.min(window.devicePixelRatio, view.maxPixelRatio);
	const imageW = Math.round(portalConfig.imageWidth * pixelRatio);
	const imageH = Math.round(imageW * wall.y / wall.x);
	const wallImage = new THREE.RenderTarget(imageW, imageH, {
		type: THREE.HalfFloatType,
		depthBuffer: false,
		// the LED walls are often seen at a slant: mipmaps and anisotropy keep the fine particles from shimmering
		generateMipmaps: true,
		minFilter: THREE.LinearMipmapLinearFilter,
		anisotropy: renderer.getMaxAnisotropy(),
	});
	engine.resize(imageW, imageH, wall);
	connectPhones({ room: wallRoom(import.meta.env.VITE_PORTAL_ROOM, 'aw_portal_room'), onZones: engine.zones.setAssignments });

	const scene = new THREE.Scene();
	scene.background = new THREE.Color(0x1c1d21); // a hall, lighter than the portal's black fronts
	scene.add(createPortalModel(wallImage.texture));
	const floor = new THREE.Mesh(
		new THREE.PlaneGeometry(40, 40).rotateX(-Math.PI / 2),
		new THREE.MeshStandardMaterial({ color: 0x2e2f33, roughness: 0.9 }),
	);
	scene.add(floor);
	// a dim hall, and the light the LED walls throw into the tunnel and onto the floor in front
	scene.add(new THREE.HemisphereLight(0xc8ccd8, 0x1c1d21, 1.2));
	const key = new THREE.DirectionalLight(0xffffff, 1.4);
	key.position.set(4, 6, 5);
	scene.add(key);
	const glow = new THREE.PointLight(0xffffff, 4, 8, 2);
	glow.position.set(0, portalConfig.height * 0.5, 0);
	scene.add(glow);

	const camera = new THREE.PerspectiveCamera(50, 1, 0.05, 100);
	const controls = new OrbitControls(camera, canvas);
	controls.enableDamping = true;
	controls.enableZoom = false;     // the wheel is ours (below)
	controls.minDistance = 0.4;      // close enough to stand inside the tunnel
	controls.maxDistance = 20;
	controls.maxPolarAngle = Math.PI * 0.495; // never under the floor
	function home() {
		camera.position.copy(HOME.position);
		controls.target.copy(HOME.target);
		controls.update();
	}
	home();
	canvas.addEventListener('dblclick', home);

	const offset = new THREE.Vector3();
	const spherical = new THREE.Spherical();
	// Wheel: a pinch (ctrlKey) or a mouse wheel zooms, a touchpad swipe looks around, in the same
	// direction as dragging. A mouse wheel moves in whole notches (wheelDeltaY a multiple of 120)
	// and never sideways; a touchpad sends a stream of small, uneven steps, in which one step
	// can look like a notch by chance: within such a stream (padUntil) it is a swipe too.
	let padUntil = 0;
	canvas.addEventListener('wheel', (e) => {
		e.preventDefault();
		const notchLike = e.deltaMode !== 0 || (e.deltaX === 0 && e.wheelDeltaY !== 0 && e.wheelDeltaY % 120 === 0);
		if (!notchLike) padUntil = e.timeStamp + 300;
		offset.subVectors(camera.position, controls.target);
		if (e.ctrlKey || (notchLike && e.timeStamp > padUntil)) {
			const factor = Math.exp(e.deltaY * (e.ctrlKey ? 0.01 : 0.0015));
			offset.setLength(THREE.MathUtils.clamp(offset.length() * factor, controls.minDistance, controls.maxDistance));
		} else {
			spherical.setFromVector3(offset);
			spherical.theta += e.deltaX * 0.004;
			spherical.phi = THREE.MathUtils.clamp(spherical.phi + e.deltaY * 0.004, 0.05, controls.maxPolarAngle);
			offset.setFromSpherical(spherical);
		}
		camera.position.copy(controls.target).add(offset);
	}, { passive: false });
	// Safari also sends its own pinch gesture: keep it from zooming the page
	document.addEventListener('gesturestart', (e) => e.preventDefault());

	window.addEventListener('keydown', (e) => {
		if (e.key.toLowerCase() === 'f') {
			if (document.fullscreenElement) document.exitFullscreen();
			else document.documentElement.requestFullscreen().catch(() => {});
		}
	});

	function resize() {
		renderer.setPixelRatio(pixelRatio);
		renderer.setSize(window.innerWidth, window.innerHeight, false);
		camera.aspect = window.innerWidth / window.innerHeight;
		camera.updateProjectionMatrix();
	}
	window.addEventListener('resize', resize);
	resize();

	let time = 0;
	let last = performance.now();
	window.portal = { renderer, engine, camera, controls }; // for debugging in the browser console
	let frames = 0;
	renderer.setAnimationLoop(() => {
		frameDrawn();
		if (++frames === 2) ready(); // the first frame also compiles the shaders
		const now = performance.now();
		const dt = Math.min((now - last) / 1000, 0.1); // capped like the wall's
		last = now;
		time = (time + dt * field.flowSpeed) % 10000;

		// the particle wall into the LED walls' image, then the portal around it
		const phones = engine.zones.update(dt, now / 1000);
		renderer.setRenderTarget(wallImage);
		engine.frame({ dt, now: now / 1000, time, slots: NO_TOUCH, phones, wall });
		renderer.setRenderTarget(null);
		controls.update();
		renderer.render(scene, camera);
	});
	startWatchdog();
}

function showMessage(text) {
	message.textContent = text;
	message.hidden = !text;
}
