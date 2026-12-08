// Writes the phone QR code as a printable A4 PDF (it is no longer shown on the wall).
// The link is the one the wall used to show: VITE_PHONE_PAGE + ?room=VITE_WALL_ROOM, read from
// .env / .env.local like the wall build, so the print and the wall share the same room code.
//
//   npm run qr-pdf                  -> ~/Downloads/TouchWall-QR.pdf
//   npm run qr-pdf -- other.pdf     -> that file
//   npm run qr-pdf -- --portal      -> ~/Downloads/TouchWall-Portal-QR.pdf: the LED portal's own
//                                      code (VITE_PORTAL_ROOM, + &at=portal so the phone site puts
//                                      "You are here" at the portal); it steers only the portal
//
// The PDF is written by hand (a few objects, the QR modules as vector squares, the built-in
// Helvetica font), so it prints sharp at any size and needs no PDF library.

import { writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { encode } from 'uqr';
import { loadEnv } from 'vite';

const env = loadEnv('production', process.cwd(), 'VITE_');
const args = process.argv.slice(2);
const atPortal = args.includes('--portal');
const roomName = atPortal ? 'VITE_PORTAL_ROOM' : 'VITE_WALL_ROOM';
const room = env[roomName];
const page = env.VITE_PHONE_PAGE;
if (!room || !page) {
	console.error(`Set VITE_PHONE_PAGE (.env) and ${roomName} (.env.local) first, see README §8.`);
	process.exit(1);
}
const url = `${page}?room=${room}${atPortal ? '&at=portal' : ''}`;
const out = args.find((a) => !a.startsWith('--'))
	|| join(homedir(), 'Downloads', atPortal ? 'TouchWall-Portal-QR.pdf' : 'TouchWall-QR.pdf');

// Helvetica glyph widths (1/1000 em, from the standard AFM) for centring the text
const WIDTHS = { ' ': 278, i: 222, j: 222, l: 222, f: 278, t: 278, r: 333, '-': 333, '.': 278, ':': 278,
	'/': 278, '&': 667, m: 833, w: 722, c: 500, k: 500, s: 500, v: 500, x: 500, y: 500, z: 500, '=': 584,
	I: 278, J: 500, M: 833, W: 944, C: 722, D: 722, H: 722, N: 722, R: 722, U: 722, G: 778, O: 778,
	Q: 778, F: 611, T: 611, Z: 611, L: 556 };
const textWidth = (s, size) => [...s].reduce((w, ch) => w + (WIDTHS[ch] ?? 556), 0) * size / 1000;
const esc = (s) => s.replace(/[\\()]/g, '\\$&');

const W = 595.28; // A4 in points
const H = 841.89;
const qr = encode(url, { ecc: 'M', border: 2 });
const n = qr.data.length;
const qrSize = 360;
const cell = qrSize / n;
const qx = (W - qrSize) / 2;
const qy = H - 120 - qrSize;

const ops = ['0 g'];
qr.data.forEach((row, y) => row.forEach((on, x) => {
	if (on) ops.push(`${(qx + x * cell).toFixed(3)} ${(qy + (n - 1 - y) * cell).toFixed(3)} ${cell.toFixed(3)} ${cell.toFixed(3)} re`);
}));
ops.push('f');
const line = (text, font, size, y) =>
	ops.push(`BT /${font} ${size} Tf ${((W - textWidth(text, size)) / 2).toFixed(2)} ${y} Td (${esc(text)}) Tj ET`);
line('Scan the code with your phone camera.', 'F2', 18, qy - 50);
const linkSize = Math.min(12, 500 / Math.max(textWidth(url, 1), 1));
line(url, 'F1', +linkSize.toFixed(2), qy - 80);

const stream = ops.join('\n');
const objects = [
	'<< /Type /Catalog /Pages 2 0 R >>',
	'<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
	`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Contents 4 0 R
   /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>`,
	`<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`,
	'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
	'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>',
];
let pdf = '%PDF-1.4\n';
const offsets = objects.map((body, i) => {
	const at = Buffer.byteLength(pdf, 'latin1');
	pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
	return at;
});
const xref = Buffer.byteLength(pdf, 'latin1');
pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
pdf += offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
writeFileSync(out, pdf, 'latin1');
console.log(`QR code PDF written to ${out}`);
