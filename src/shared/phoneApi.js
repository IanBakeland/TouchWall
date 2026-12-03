// Where the phone API lives, for the wall and the phone page (browser only: it uses Vite's
// import.meta.env, so the Node server does not import this file).
//
// Local  (npm run dev / preview): the API is on the same server as the page, under api/.
// Online (GitHub Pages):          the Cloudflare Worker whose address is set at build time
//                                 in VITE_PHONE_SERVER, e.g. https://x.workers.dev/
// Online, every request carries the wall's room code; the local server ignores it.

export const ONLINE = import.meta.env.VITE_PHONE_SERVER || '';

export function apiUrl(route, params = {}) {
	return `${ONLINE}api/${route}?${new URLSearchParams(params)}`;
}

// The wall's room code: from ?room= in the wall's URL, else a random one kept in this
// browser, so a reload of the wall keeps the same QR code and the phones stay connected.
// Remove 'aw_room' from localStorage (or pass ?room=) to start a new room.
export function wallRoom() {
	const fromUrl = new URLSearchParams(location.search).get('room');
	if (fromUrl) return fromUrl;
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
