// electron-builder config of the hallway app: the wall's config (package.json "build") with its own
// name, id and file names, touchwallApp: 'hallway' baked into its package.json (main.js), the
// hallway's files that the other two apps leave out, and on Windows the Kinect bridge
// (kinect-bridge\build.bat first, on the build PC: README "Hallway").
const { build } = require('../package.json');

module.exports = {
	...build,
	productName: 'TouchWall Hallway',
	appId: 'com.ianbakeland.touchwall.hallway',
	extraMetadata: { touchwallApp: 'hallway' },
	files: build.files.filter((f) => !f.startsWith('!dist/hallway')),
	mac: {
		...build.mac,
		artifactName: 'TouchWall-Hallway-${version}-mac-${arch}.${ext}',
		// macOS shows this when the webcam (the hallway's input on a Mac) is first asked for; without it the
		// system refuses the camera to the app
		extendInfo: { NSCameraUsageDescription: 'The hallway screen sees people walking past with the camera.' },
	},
	win: {
		...build.win,
		extraResources: [{ from: 'kinect-bridge/bin', to: 'kinect-bridge', filter: ['**/*', '!*.pdb', '!*.xml'] }],
	},
	nsis: { ...build.nsis, artifactName: 'TouchWall-Hallway-Setup-${version}-win-${arch}.${ext}' },
};
