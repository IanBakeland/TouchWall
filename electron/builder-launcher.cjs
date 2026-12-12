// electron-builder config of the launcher app (electron/launcher.js): one app with all three
// experiences. The wall's config (package.json "build") with its own name, id, icon and file names;
// the launcher as main (it starts electron/main.js per experience), all pages (the hallway's too), and
// on Windows the Kinect bridge (kinect-bridge\build.bat first, on the build PC: README "Hallway").
// The three separate apps (package.json, builder-portal.cjs, builder-hallway.cjs) stay as they are.
const { build } = require('../package.json');

const hallway = require('./builder-hallway.cjs');

module.exports = {
	...build,
	productName: 'TouchWall Launcher',
	appId: 'com.ianbakeland.touchwall.launcher',
	extraMetadata: { main: 'electron/launcher.js' },
	files: [...hallway.files, 'electron/launcher.js', 'electron/launcher/**/*', '!electron/launcher/icon.{svg,icns,ico}'],
	mac: {
		...hallway.mac,
		icon: 'electron/launcher/icon.icns',
		artifactName: 'TouchWall-Launcher-${version}-mac-${arch}.${ext}',
	},
	win: { ...hallway.win, icon: 'electron/launcher/icon.ico' },
	nsis: { ...build.nsis, artifactName: 'TouchWall-Launcher-Setup-${version}-win-${arch}.${ext}' },
};
