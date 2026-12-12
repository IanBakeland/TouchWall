// Renders electron/launcher/icon.svg into the launcher's app icons, with Electron itself (no image
// library): icon.png (1024, the window and electron-builder), icon.icns (macOS) and icon.ico (Windows,
// the installer too). Both containers simply hold PNGs. Run after changing the SVG, on a Mac (it draws
// with Helvetica): npx electron scripts/launcher-icon.js
import { app, BrowserWindow } from 'electron';
import { readFileSync, writeFileSync } from 'node:fs';

const DIR = new URL('../electron/launcher/', import.meta.url);

app.whenReady().then(async () => {
	const win = new BrowserWindow({
		width: 1024, height: 1024, show: false, transparent: true, frame: false,
		webPreferences: { offscreen: true },
	});
	const svg = readFileSync(new URL('icon.svg', DIR), 'utf8');
	await win.loadURL(`data:text/html,${encodeURIComponent(
		`<style>html,body{margin:0;background:transparent;overflow:hidden}</style>${svg}`,
	)}`);
	await new Promise((r) => setTimeout(r, 300)); // fonts
	const full = await win.capturePage({ x: 0, y: 0, width: 1024, height: 1024 });
	const png = (size) => (size === 1024 ? full : full.resize({ width: size, height: size, quality: 'best' })).toPNG();

	writeFileSync(new URL('icon.png', DIR), png(1024));

	// ICNS: 'icns', total length, then per image: type, length (with its 8-byte header), PNG
	const ICNS = [['icp4', 16], ['icp5', 32], ['ic11', 32], ['icp6', 64], ['ic12', 64], ['ic07', 128],
		['ic13', 256], ['ic08', 256], ['ic14', 512], ['ic09', 512], ['ic10', 1024]];
	const parts = ICNS.map(([type, size]) => {
		const data = png(size), head = Buffer.alloc(8);
		head.write(type, 0, 'ascii');
		head.writeUInt32BE(data.length + 8, 4);
		return Buffer.concat([head, data]);
	});
	const icnsHead = Buffer.alloc(8);
	icnsHead.write('icns', 0, 'ascii');
	icnsHead.writeUInt32BE(8 + parts.reduce((n, p) => n + p.length, 0), 4);
	writeFileSync(new URL('icon.icns', DIR), Buffer.concat([icnsHead, ...parts]));

	// ICO: header, a 16-byte entry per image (0 = 256 px), then the PNGs
	const sizes = [16, 24, 32, 48, 64, 128, 256], images = sizes.map(png);
	const head = Buffer.alloc(6 + 16 * sizes.length);
	head.writeUInt16LE(1, 2);
	head.writeUInt16LE(sizes.length, 4);
	let offset = head.length;
	sizes.forEach((size, i) => {
		const e = 6 + 16 * i;
		head.writeUInt8(size % 256, e);
		head.writeUInt8(size % 256, e + 1);
		head.writeUInt16LE(1, e + 4);
		head.writeUInt16LE(32, e + 6);
		head.writeUInt32LE(images[i].length, e + 8);
		head.writeUInt32LE(offset, e + 12);
		offset += images[i].length;
	});
	writeFileSync(new URL('icon.ico', DIR), Buffer.concat([head, ...images]));
	console.log('icon.png, icon.icns, icon.ico written');
	app.quit();
});
