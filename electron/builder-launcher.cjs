// electron-builder config of Architect@Work Experience, the launcher app (electron/launcher.js): one app with all three
// experiences. The wall's config (package.json "build") with its own name, id, icon and file names;
// the launcher as main (it starts electron/main.js per experience), all pages (the hallway's too), and
// on Windows the Kinect bridge (kinect-bridge\build.bat first, on the build PC: README "Hallway").
// The three separate apps (package.json, builder-portal.cjs, builder-hallway.cjs) stay as they are.
const { build } = require('../package.json');

const hallway = require('./builder-hallway.cjs');

module.exports = {
	...build,
	productName: 'Architect@Work Experience',
	appId: 'com.ianbakeland.aaw.experience',
	extraMetadata: { main: 'electron/launcher.js' },
	files: [...hallway.files, 'electron/launcher.js', 'electron/launcher/**/*', '!electron/launcher/icon.{svg,icns,ico}'],
	mac: {
		...hallway.mac,
		icon: 'electron/launcher/icon.icns',
		artifactName: 'Architect-at-Work-Experience-${version}-mac-${arch}.${ext}',
	},
	win: { ...hallway.win, icon: 'electron/launcher/icon.ico' },
	nsis: { ...build.nsis, artifactName: 'Architect-at-Work-Experience-Setup-${version}-win-${arch}.${ext}' },
};
