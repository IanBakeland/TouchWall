// Checks for the CSV parser in src/shared/csv.js (npm test).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { parseCsv } from '../src/shared/csv.js';

test('quoted fields, commas inside quotes, "" escapes and CRLF line ends', () => {
	const rows = parseCsv('id,title\r\n0,"A, B"\r\n1,"NEW ""ROMERO"""\r\n\r\n');
	assert.deepEqual(rows, [['id', 'title'], ['0', 'A, B'], ['1', 'NEW "ROMERO"']]);
});

test('the real photos.csv: 213 photos, every row as wide as the header', () => {
	const [header, ...rows] = parseCsv(readFileSync(new URL('../public/photos/photos.csv', import.meta.url), 'utf8'));
	assert.equal(rows.length, 213);
	for (const row of rows) assert.equal(row.length, header.length);
});
