// The product library: photos.csv (one row per photo) + groups.csv (25 subcategories).
// Used by the wall (photo texture, zone labels), the phone page (categories and products)
// and the server (checking phone requests), so all three agree on ids and names.
//
// photos.csv: id,file,group,group_id,source_nr,exhibitor,title,category
// groups.csv: group_id,group,start,count  (photos are sorted per group, so a group is the
//             range start .. start + count - 1 of photo ids; the shader relies on that)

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
			exhibitor: p.exhibitor ?? '',
			title: p.title ?? '',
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

// Browser (and Node 18+) version: fetch both files relative to the page.
export async function fetchLibrary(folder = PHOTO_FOLDER) {
	const [photosCsv, groupsCsv] = await Promise.all([
		fetchText(folder + 'photos.csv'),
		fetchText(folder + 'groups.csv'),
	]);
	return parseLibrary(photosCsv, groupsCsv);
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
