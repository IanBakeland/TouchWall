// The wall camera. Port of /project1/particle_field/cam_wall:
// fov 40 deg (horizontal), placed so the wall width exactly fills the view, and a slow
// parallax sway that rotates the camera around the wall centre (pivot at the wall).

import * as THREE from 'three/webgpu';
import { view } from '../shared/config.js';

export function createWallCamera() {
	const camera = new THREE.PerspectiveCamera(30, 1, 0.05, 100);
	const euler = new THREE.Euler(0, 0, 0, 'ZYX'); // TouchDesigner rotate order Rx Ry Rz
	const halfFov = THREE.MathUtils.degToRad(view.fov / 2);
	let distance = 1;

	return {
		camera,
		get distance() {
			return distance;
		},

		// Keep the TouchDesigner horizontal fov for any wall aspect.
		resize(wallW, wallH) {
			const aspect = wallW / wallH;
			camera.aspect = aspect;
			camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(halfFov) / aspect));
			camera.updateProjectionMatrix();
			distance = wallW / 2 / Math.tan(halfFov); // cam_wall tz
		},

		// rx / ry expressions of cam_wall (degrees), time = null_time
		update(time, sway) {
			euler.set(
				THREE.MathUtils.degToRad(sway * 0.5 * Math.sin(time * 0.037 + 1.3)),
				THREE.MathUtils.degToRad(sway * Math.sin(time * 0.05)),
				0,
			);
			camera.quaternion.setFromEuler(euler);
			camera.position.set(0, 0, distance).applyEuler(euler);
		},
	};
}
