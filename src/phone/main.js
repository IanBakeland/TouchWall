// The phone filter page: pick a subcategory, then optionally one product, and it forms in
// your own zone on the wall. Port of /project1/filter_zones/page_html.
//
// Flow: categories (grid) -> products of one category (list) -> the wall.
// Every request returns { slot, group, product }; slot null means all six zones are
// busy and this phone is waiting for the next free one.

import './phone.css';
import { fetchLibrary, PHOTO_FOLDER } from '../shared/library.js';
import { ZONE_PLACES, zones as zoneConfig } from '../shared/config.js';
import { apiUrl, ONLINE } from '../shared/phoneApi.js';

const $ = (id) => document.getElementById(id);
const sid = sessionId();
// Online the wall's QR code carries its room code; locally the server ignores it.
const room = new URLSearchParams(location.search).get('room') ?? '';

let library = { photos: [], groups: [] };
let state = { slot: null, group: null, product: -1 };
let openGroup = null; // the category whose products are shown, or null for the grid
let waitTimer = 0;

start();

async function start() {
	try {
		library = await fetchLibrary(PHOTO_FOLDER);
	} catch {
		setStatus('Could not load the materials. Reload the page to try again.');
		return;
	}
	if (ONLINE && !room) {
		setStatus('Scan the QR code on the wall to start.');
		return;
	}
	renderCategories();
	await call('ping');
	$('back').addEventListener('click', () => showCategories());
	$('clear').addEventListener('click', async () => {
		showCategories();
		await call('select', { g: -1 });
	});
	// keep the zone alive while a filter is chosen (timeout 90 s, see config.js)
	setInterval(() => {
		if (!document.hidden && state.group !== null) call('ping');
	}, zoneConfig.pingInterval * 1000);
	// a phone that comes back from the lock screen asks for its state right away
	document.addEventListener('visibilitychange', () => {
		if (!document.hidden) call('ping');
	});
}

// One id per phone, kept across reloads, so a refresh keeps the same zone.
function sessionId() {
	try {
		let id = localStorage.getItem('aw_sid');
		if (!id) {
			id = crypto.randomUUID().replaceAll('-', '');
			localStorage.setItem('aw_sid', id);
		}
		return id;
	} catch {
		// private mode without storage: a fresh id per page load still works
		return Math.random().toString(36).slice(2) + Date.now().toString(36);
	}
}

// GET api/<route>?room=...&sid=...&...; updates the page with the answer.
async function call(route, params = {}) {
	try {
		const res = await fetch(apiUrl(route, { room, sid, ...params }), { cache: 'no-store' });
		if (!res.ok) throw new Error(String(res.status));
		state = await res.json();
	} catch {
		setStatus(ONLINE ? 'Can’t reach the wall. Check your internet connection.' : 'Can’t reach the wall. Are you on the same Wi-Fi?');
		return;
	}
	render();
}

function showCategories() {
	openGroup = null;
	$('prods').hidden = true;
	$('cats').hidden = false;
	window.scrollTo(0, 0);
}

async function openCategory(group) {
	openGroup = group;
	renderProducts();
	$('cats').hidden = true;
	$('prods').hidden = false;
	window.scrollTo(0, 0);
	await call('select', { g: group.id });
}

function render() {
	const group = library.groups[state.group];
	const product = library.photos[state.product];

	$('zone').hidden = state.slot === null;
	$('zone-number').textContent = state.slot === null ? '' : ZONE_PLACES[state.slot];
	$('clear').hidden = state.group === null;

	clearTimeout(waitTimer);
	if (state.group === null || !group) setStatus('Nothing selected yet');
	else if (state.slot === null) {
		setStatus('The wall is full — you are next');
		waitTimer = setTimeout(() => call('ping'), 3000);
	} else setStatus('Showing on the wall', product ? product.title : group.name);

	for (const el of $('grid').children) el.setAttribute('aria-pressed', String(Number(el.dataset.id) === state.group));
	for (const el of $('list').children) el.setAttribute('aria-pressed', String(Number(el.dataset.id) === state.product));
}

function setStatus(text, highlight) {
	const el = $('status');
	el.replaceChildren(text);
	if (highlight) {
		const b = document.createElement('b');
		b.textContent = highlight;
		el.append(document.createElement('br'), b);
	}
}

// Category grid: each card shows its first photo as a cover image.
function renderCategories() {
	const grid = $('grid');
	grid.replaceChildren(
		...library.groups.map((g) => {
			const cover = library.photos[g.start];
			const b = card('button', 'chip', g.id);
			if (cover) b.style.backgroundImage = `url("${PHOTO_FOLDER}${encodeURI(cover.file)}")`;
			b.append(text('span', 'n', `${String(g.count).padStart(2, '0')} innovation${g.count === 1 ? '' : 's'}`), text('span', 't', g.name));
			b.addEventListener('click', () => openCategory(g));
			return b;
		}),
	);
}

function renderProducts() {
	const g = openGroup;
	$('cat-name').textContent = g.name;
	const items = library.photos.filter((p) => p.groupId === g.id);
	$('list').replaceChildren(
		...items.map((p) => {
			const b = card('button', 'prod', p.id);
			const img = document.createElement('img');
			img.src = PHOTO_FOLDER + encodeURI(p.file);
			img.alt = '';
			img.loading = 'lazy';
			const label = document.createElement('div');
			label.append(text('div', 't', p.title), text('div', 'e', p.exhibitor));
			b.append(img, label);
			b.addEventListener('click', () => {
				startTilt(); // inside the tap: iOS only asks for the tilt from a tap
				call('product', { p: p.id });
			});
			return b;
		}),
	);
}

// While a product is on the wall, tilting the phone turns it a little there (api tilt, -100..100):
// measured against how the phone was held when the product was picked, sent only when it changed
// enough and at most 4 times a second. Same as the A@W visitor site (src/state/wall-link.ts).
const TILT_RANGE = 30; // degrees for the full tilt on the wall
let tiltBase = null;
let tiltSent = [0, 0];
let tiltAt = 0;

function startTilt() {
	globalThis.DeviceOrientationEvent?.requestPermission?.().catch(() => {});
	tiltBase = null;
	tiltSent = [0, 0];
}

addEventListener('deviceorientation', (e) => {
	if (state.product < 0 || e.gamma === null || e.beta === null) return;
	if (!tiltBase) return void (tiltBase = [e.gamma, e.beta]);
	const scale = (deg) => Math.round(Math.max(-1, Math.min(1, deg / TILT_RANGE)) * 100);
	const next = [scale(e.gamma - tiltBase[0]), scale(e.beta - tiltBase[1])];
	if (performance.now() - tiltAt < 250 || next.every((v, i) => Math.abs(v - tiltSent[i]) < 8)) return;
	tiltSent = next;
	tiltAt = performance.now();
	fetch(apiUrl('tilt', { room, sid, x: next[0], y: next[1] }), { cache: 'no-store' }).catch(() => {});
});

function card(tag, className, id) {
	const el = document.createElement(tag);
	el.type = 'button';
	el.className = className;
	el.dataset.id = id;
	el.setAttribute('aria-pressed', 'false');
	return el;
}

function text(tag, className, value) {
	const el = document.createElement(tag);
	el.className = className;
	el.textContent = value; // textContent, never innerHTML: titles come from a CSV
	return el;
}
