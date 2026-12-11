// Parameter panel: the "Field", "Physics", "Reveal", "Connect", "Innovation", "Touch" and
// "Zones" pages of the TouchDesigner project. Press H to show / hide it.

import GUI from 'lil-gui';

// sensor: the distance sensor's live reading { reading }, if there is one (src/lidar/presence.js)
export function createGui({
	field, physics, reveal, connect, concepts, touch, sensor, zones, groups, stats, onSeed, onWallSize,
}) {
	const gui = new GUI({ title: 'Materiaalmuur  (H = hide)' });
	gui.add(stats, 'fps').listen().disable();

	const forms = gui.addFolder('Forms');
	forms.add(field, 'seed', 0, 100, 1).name('Seed').onFinishChange(onSeed);
	forms.add(field, 'blobs', 1, 8, 1).name('Number of Forms');
	forms.add(field, 'blobFraction', 0, 1).name('Particles in Forms');
	forms.add(field, 'blobSizeMin', 0.1, 3).name('Form Radius Min (m)');
	forms.add(field, 'blobSizeMax', 0.1, 3).name('Form Radius Max (m)');
	forms.add(field, 'warp', 0, 2).name('Organic Warp');
	forms.add(field, 'edgeDust', 0, 2).name('Edge Dust');
	forms.add(field, 'webAlpha', 0, 1).name('Web Brightness');
	forms.add(field, 'pointSize', 0.5, 10).name('Point Size (px)');

	const filaments = gui.addFolder('Filaments');
	filaments.add(field, 'filaments', 0, 120, 1).name('Filaments');
	filaments.add(field, 'streamAmount', 0, 0.2).name('Stream Amount');
	filaments.add(field, 'streamSpeed', 0, 2).name('Stream Speed');
	filaments.add(field, 'filamentGlow', 0, 1).name('Filament Glow');

	const motion = gui.addFolder('Motion');
	motion.add(field, 'flowSpeed', 0, 5).name('Flow Speed');
	motion.add(field, 'drift', 0, 1.5).name('Form Drift (m)');
	motion.add(field, 'shimmer', 0, 1).name('Particle Shimmer');
	motion.add(field, 'turbulence', 0, 2).name('3D Turbulence');
	motion.add(field, 'imageCycle', 3, 120).name('Image Cycle (s)');
	motion.add(field, 'response', 0.1, 3).name('Response Speed');
	motion.add(field, 'damping', 0.2, 1.5).name('Damping');

	const phys = gui.addFolder('Physics');
	phys.add(physics, 'flow', 0, 1).name('Fluid Flow');
	phys.add(physics, 'repulsion', 0, 1).name('Repulsion');
	phys.add(physics, 'wake', 0, 3).name('Hand Wake');

	const mat = gui.addFolder('Material Reveal');
	mat.add(reveal, 'on').name('Reveal On');
	mat.add(reveal, 'size', 0.5, 3).name('Shape Size (m)');
	mat.add(reveal, 'lift', 0, 1).name('Lift Above Hand');
	mat.add(reveal, 'relief', 0, 0.3).name('Relief Depth (m)');
	mat.add(reveal, 'tremble', 0, 0.03).name('Trembling (m)');
	mat.add(reveal, 'pointSize', 0.5, 6).name('Point Size (px)');
	mat.add(reveal, 'formTime', 0.5, 15).name('Formation Time (s)');
	mat.add(reveal, 'tapHold', 0, 30, 0.5).name('Stay After Touch (s)');
	mat.add(reveal, 'gap', 0, 2, 0.05).name('Min Gap (x size)');
	mat.add(reveal, 'takeOver', 0, 7, 0.5).name('Take Over Last (s)');
	mat.add(reveal, 'travel', 0.2, 6).name('Travel Time (s)');
	mat.add(reveal, 'reach', 0, 5).name('Reach Into Web (m)');
	mat.add(reveal, 'release', 0.5, 15).name('Release Time (s)');
	mat.add(reveal, 'tilt', 0, 45, 1).name('Phone Tilt (deg)');
	mat.add(reveal, 'organic', 0, 1).name('Organic Movement');
	mat.add(reveal, 'density', 0, 1).name('Density Variation');
	mat.add(reveal, 'hidden', 0, 0.3).name('Hidden Name');
	mat.add(reveal, 'hiddenRhythm', 4, 60).name('Hidden Name Rhythm (s)');
	mat.add(reveal, 'backing', 0, 1).name('Backing Darkness');
	mat.add(reveal, 'volume', 0, 1.5).name('Volume (shading)');
	mat.add(reveal, 'volumeDepth', 0, 1).name('Volume Depth (m)');

	const link = gui.addFolder('Connect');
	link.add(connect, 'on').name('Connect On');
	link.add(connect, 'grow', 0.2, 10).name('Grow Time (s)');
	link.add(connect, 'fade', 0.2, 10).name('Dissolve Time (s)');
	link.add(connect, 'distance', 0.5, 10).name('Connect Distance (m)');

	const words = gui.addFolder('Innovation');
	words.add(concepts, 'on').name('Innovation On');
	words.add(concepts, 'textHeight', 0.05, 0.4).name('Text Height (m)');
	words.add(concepts, 'speed', 0, 0.5).name('Concept Speed (m/s)');
	words.add(concepts, 'opacity', 0, 1).name('Concept Opacity');
	words.add(concepts, 'ownOpacity', 0, 1).name('Own Name Opacity');
	words.add(concepts, 'tint', 0, 1).name('Concept Web Tint');
	words.add(concepts, 'ambientGap', 2, 40).name('Ambient Word Every (s)');
	words.add(concepts, 'halo', 0, 1).name('Name Halo');

	const depth = gui.addFolder('Depth & Light');
	depth.add(field, 'depth', 0, 2).name('Depth Range (m)');
	depth.add(field, 'depthFog', 0, 1).name('Depth Fade');
	depth.add(field, 'shading', 0, 1).name('Surface Light & Shadow');
	depth.add(field, 'cameraSway', 0, 6).name('Camera Parallax (deg)');

	const colour = gui.addFolder('Colour');
	colour.add(field, 'vibrance', 0, 1.5).name('Colour Vibrance');
	colour.add(field, 'contrast', 0, 1).name('Colour Contrast');
	colour.add(field, 'warmth', -0.2, 0.2).name('Colour Warmth');
	colour.add(field, 'exposure', -0.5, 0.8).name('Exposure');
	colour.add(field, 'bloom', 0, 1).name('Bloom');
	colour.add(field, 'photoBackground', 0, 1).name('Photo Background');

	const hand = gui.addFolder('Touch');
	hand.add(touch, 'radius', 0.1, 1.5).name('Radius (m)');
	hand.add(touch, 'attack', 0.05, 5).name('Attack (s)');
	hand.add(touch, 'release', 0.05, 5).name('Release (s)');
	hand.add(touch, 'followLag', 0, 2).name('Follow Delay (s)');
	hand.add(field, 'orbit', 0, 3).name('Orbit Around Hand');
	hand.add(field, 'freeFraction', 0, 1).name('Free Particles Around Hand');
	hand.add(touch, 'useLidar').name('Use LiDAR');
	hand.add(touch, 'useMouse').name('Use Mouse / Touch (dev)');
	hand.add(touch, 'testTouch').name('Test Touch (T)').listen();
	hand.add(touch, 'testPosX', -3, 3).name('Test Pos X (m)');
	hand.add(touch, 'testPosY', -1.25, 1.25).name('Test Pos Y (m)');
	hand.add(touch, 'inviteNear', 20, 400, 5).name('Invite Near (cm)');
	if (sensor) hand.add(sensor, 'reading').name('Sensor').listen().disable();
	hand.add(touch, 'inviteHold', 1, 20, 0.5).name('Invite Open (s)');
	hand.add(touch, 'inviteX', 0, 1).name('Invite Position (sensor)');
	hand.add(touch, 'inviteRadius', 0.3, 2).name('Invite Radius (m)');

	// "none" = -1: the test phone is off
	const groupOptions = { none: -1 };
	groups.forEach((g) => (groupOptions[g.name] = g.id));
	const phones = gui.addFolder('Phone Zones');
	phones.add(zones, 'radius', 0.3, 2).name('Zone Radius (m)');
	phones.add(zones, 'fade', 0.2, 6).name('Fade (s)');
	phones.add(zones, 'productHold', 0, 30, 0.5).name('Product Hold (s)');
	phones.add(zones, 'productEnergy', 0, 1).name('Product Energy');
	phones.add(field, 'edgeFray', 0, 1).name('Edge Fray');
	phones.add(zones, 'testGroup', groupOptions).name('Test Phone Group');
	phones.add(zones, 'testSlot', 0, 5, 1).name('Test Phone Zone');

	const wall = gui.addFolder('Wall');
	wall.add(field, 'wallSizeX', 1, 20).name('Wall Width (m)').onFinishChange(onWallSize);
	wall.add(field, 'wallSizeY', 0.5, 10).name('Wall Height (m, ?fit=wall)').onFinishChange(onWallSize);

	gui.folders.forEach((f) => f.close());
	return gui;
}
