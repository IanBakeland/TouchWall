// Where the phone API lives, for the wall and the phone page (browser only: it uses Vite's
// import.meta.env, so the Node server does not import this file).
//
// Local  (npm run dev / preview): the API is on the same server as the page, under api/.
// Online (GitHub Pages):          the Cloudflare Worker whose address is set at build time
//                                 in VITE_PHONE_SERVER, e.g. https://x.workers.dev/
// Online, every request carries the wall's room code; the local server ignores it.

export const ONLINE = import.meta.env.VITE_PHONE_SERVER || '';

// The phone page the wall's QR code opens (online mode). Default: phone.html next to the wall.
// TouchWall runs the wall locally (the LiDAR needs this computer), so phones cannot reach it;
// VITE_PHONE_PAGE points the QR code at a phone page that is online and talks to the same
// Worker: the A@W visitor site https://ianbakeland.com/AAW_QR_Site/ (see .env).
export const PHONE_PAGE = import.meta.env.VITE_PHONE_PAGE || 'phone.html';

export function apiUrl(route, params = {}) {
	return `${ONLINE}api/${route}?${new URLSearchParams(params)}`;
}

// The wall's room code: from ?room= in the wall's URL, else VITE_WALL_ROOM (a fixed code for a
// printed QR code, kept in .env.local so it is not public), else a random one kept in this
// browser, so a reload of the wall keeps the same QR code and the phones stay connected.
// Remove 'aw_room' from localStorage (or pass ?room=) to start a new room.
export function wallRoom() {
	const fixed = new URLSearchParams(location.search).get('room') || import.meta.env.VITE_WALL_ROOM;
	if (fixed) return fixed;
	try {
		let room = localStorage.getItem('aw_room');
		if (!room) {
			room = crypto.randomUUID().replaceAll('-', '').slice(0, 16);
			localStorage.setItem('aw_room', room);
		}
		return room;
	} catch {
		return crypto.randomUUID().replaceAll('-', '').slice(0, 16);
	}
}
