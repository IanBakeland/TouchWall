// electron-builder config of the LED portal app: the wall's config (package.json "build") with its
// own name, id and file names, and touchwallApp: 'portal' baked into its package.json (main.js).
// A file, not -c flags on the command line: ${version} would be eaten by the Mac shell.
const { build } = require('../package.json');

module.exports = {
	...build,
	productName: 'TouchWall LED Portal',
	appId: 'com.ianbakeland.touchwall.portal',
	extraMetadata: { touchwallApp: 'portal' },
	mac: { ...build.mac, artifactName: 'TouchWall-LED-Portal-${version}-mac-${arch}.${ext}' },
	nsis: { ...build.nsis, artifactName: 'TouchWall-LED-Portal-Setup-${version}-win-${arch}.${ext}' },
};
