// Checks for server/hub.js, the phone API shared by the local server and the Worker (npm test).

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createHub } from '../server/hub.js';

const library = { photos: [{ groupId: 0 }, { groupId: 1 }], groups: [{}, {}] };
const params = (o) => new URLSearchParams(o);

test('rejects bad session ids, numbers and routes', () => {
	const hub = createHub(library);
	assert.equal(hub.request('select', params({ sid: 'a b', g: '0' }))[0], 400);
	assert.equal(hub.request('select', params({ sid: '<x>', g: '0' }))[0], 400);
	assert.equal(hub.request('nope', params({ sid: 'a' }))[0], 404);
	// "1e0" and "0x1" are not plain whole numbers: treated as no choice (clear)
	assert.deepEqual(hub.request('select', params({ sid: 'a', g: '1e0' })), [200, { slot: null, group: null, product: -1, walls: 0 }]);
	assert.deepEqual(hub.request('select', params({ sid: 'a', g: '1' })), [200, { slot: 0, group: 1, product: -1, walls: 0 }]);
});

test('a wall gets the zones at once, then only changes', () => {
	const hub = createHub(library);
	const events = [];
	const remove = hub.addWall((text) => events.push(text));
	assert.equal(events.length, 1);
	hub.request('select', params({ sid: 'a', g: '0' }));
	hub.request('ping', params({ sid: 'a' })); // nothing changed
	hub.tick();
	assert.equal(events.length, 2);
	assert.match(events[1], /^event: zones\ndata: \[\{"sid":"a","group":0,"product":-1,"tilt":\[0,0\]\}/);
	remove();
	assert.equal(hub.wallCount, 0);
});

test('a tilt reaches the wall; bad numbers are ignored', () => {
	const hub = createHub(library);
	const events = [];
	hub.addWall((text) => events.push(text));
	hub.request('product', params({ sid: 'a', p: '1' }));
	assert.equal(hub.request('tilt', params({ sid: 'a', x: '40', y: '-250' }))[0], 200);
	assert.match(events.at(-1), /"tilt":\[40,-100\]/);
	hub.request('tilt', params({ sid: 'a', x: '0.5', y: '3' }));
	assert.match(events.at(-1), /"tilt":\[40,-100\]/);
});

test('a phone hears whether a wall is listening', () => {
	const hub = createHub(library);
	assert.equal(hub.request('select', params({ sid: 'a', g: '0' }))[1].walls, 0);
	const remove = hub.addWall(() => {});
	assert.equal(hub.request('ping', params({ sid: 'a' }))[1].walls, 1);
	remove();
	assert.equal(hub.request('ping', params({ sid: 'a' }))[1].walls, 0);
});
