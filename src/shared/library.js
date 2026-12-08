// The product library: photos.csv (one row per photo) + groups.csv (25 subcategories)
// + concepts.csv (the innovation names that float on the wall) + colors.csv (each product's
// own colour, for matching a material to the web under a hand); the last two wall only.
// Used by the wall (photo texture, zone labels), the phone page (categories and products)
// and the server (checking phone requests), so all three agree on ids and names.
//
// photos.csv:   id,file,group,group_id,source_nr,exhibitor,title,category
// groups.csv:   group_id,group,start,count  (photos are sorted per group, so a group is the
//               range start .. start + count - 1 of photo ids; the shader relies on that)
// concepts.csv: id,concept,groups,keywords,concept_orig  (id = photo id; concept = the short
//               wall name; groups and keywords are lists separated by |; exported from the
//               "concepts" table of Particle_Web_Final)
// colors.csv:   id,r,g,b,sat,lum,need  (0..1; table_photo_colors of Particle_Web_Final)
// The cut-out photos (photos/cutout/NNN.webp) and depth maps (photos/depth/NNN.webp,
// NNN = photo id) belong to the same ids.

import { parseCsv } from './csv.js';

export const PHOTO_FOLDER = 'photos/';

// Turn the two CSV texts into { photos, groups }, sorted by id. Rows with the wrong
// number of fields are skipped instead of shifting every column.
export function parseLibrary(photosCsv, groupsCsv) {
	const photos = toObjects(photosCsv)
		.map((p) => ({
			id: Number(p.id),
			file: p.file,
			groupId: Number(p.group_id),
			group: p.group ?? '',
			exhibitor: p.exhibitor ?? '',
			title: p.title ?? '',
			category: p.category ?? '',
		}))
		.sort((a, b) => a.id - b.id);
	const groups = toObjects(groupsCsv)
		.map((g) => ({
			id: Number(g.group_id),
			name: g.group,
			start: Number(g.start),
			count: Number(g.count),
		}))
		.sort((a, b) => a.id - b.id);
	return { photos, groups };
}

// concepts.csv -> [{ id, name, groups: Set, keys: [] }], index = id
export function parseConcepts(conceptsCsv) {
	const list = (s) => (s ?? '').split('|').filter(Boolean);
	return toObjects(conceptsCsv)
		.map((c) => ({ id: Number(c.id), name: c.concept, groups: new Set(list(c.groups)), keys: list(c.keywords) }))
		.sort((a, b) => a.id - b.id);
}

// Browser (and Node 18+) version: fetch both files relative to the page.
export async function fetchLibrary(folder = PHOTO_FOLDER) {
	const [photosCsv, groupsCsv] = await Promise.all([
		fetchText(folder + 'photos.csv'),
		fetchText(folder + 'groups.csv'),
	]);
	return parseLibrary(photosCsv, groupsCsv);
}

// The innovation names (wall only).
export async function fetchConcepts(folder = PHOTO_FOLDER) {
	return parseConcepts(await fetchText(folder + 'concepts.csv'));
}

// The products' own colours (wall only): [{ id, r, g, b, sat, lum }]
export async function fetchColours(folder = PHOTO_FOLDER) {
	return toObjects(await fetchText(folder + 'colors.csv'))
		.map((c) => Object.fromEntries(['id', 'r', 'g', 'b', 'sat', 'lum'].map((k) => [k, Number(c[k])])));
}

async function fetchText(url) {
	const res = await fetch(url);
	if (!res.ok) throw new Error(`Could not load ${url} (${res.status})`);
	return res.text();
}

function toObjects(text) {
	const [header = [], ...rows] = parseCsv(text);
	return rows
		.filter((r) => r.length === header.length)
		.map((r) => Object.fromEntries(header.map((h, i) => [h, r[i]])));
}
