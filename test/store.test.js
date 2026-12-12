// Drive round 146: the Setups page's store (js/setups/store.js), the part that needs no browser: which drive kept in the
// browser a tab takes when it starts, and which kept drives go. Each tab keeps its drive under 'replay:' + its id; the
// page before this round kept one drive under 'replay'.
import test from 'node:test';
import assert from 'node:assert/strict';
import { REPLAY_KEY, tabKey, tabId, claimDrive } from '../js/setups/store.js';

const CAR = 'lancia_stratos';
const drive = (id, carModel, keptAt) => ({ key: id === null ? 'replay' : `replay:${id}`, carModel, keptAt });

test('drive round 146: the keys: one per tab, and the one key of before', () => {
  assert.equal(REPLAY_KEY, 'replay');
  assert.equal(tabKey('a1'), 'replay:a1');
  assert.equal(tabId('replay:a1'), 'a1');
  assert.equal(tabId('replay'), null, 'the key of before is no tab\'s');
  assert.equal(tabId('save'), null, 'the save file is no drive');
  assert.equal(tabId('replayx'), null);
});

test('drive round 146: no kept drive: a new id, nothing removed', () => {
  assert.deepEqual(claimDrive({ kept: [], held: [], carModel: CAR, id: null }), { take: null, copy: null, remove: [] });
});

test('drive round 146: one left drive of this car: the tab takes its id, no copy, nothing removed', () => {
  assert.deepEqual(claimDrive({ kept: [drive('a', CAR, 5)], held: [], carModel: CAR, id: null }), { take: 'a', copy: null, remove: [] });
});

test('drive round 146: one left drive of another car stays, not taken', () => {
  assert.deepEqual(claimDrive({ kept: [drive('a', 'mini', 5)], held: [], carModel: CAR, id: null }), { take: null, copy: null, remove: [] });
});

test('drive round 146: two left drives of this car: the newest taken, the other removed', () => {
  const r = claimDrive({ kept: [drive('new', CAR, 9), drive('old', CAR, 5)], held: [], carModel: CAR, id: null });
  assert.deepEqual(r, { take: 'new', copy: null, remove: ['replay:old'] });
  // in either order
  assert.deepEqual(claimDrive({ kept: [drive('old', CAR, 5), drive('new', CAR, 9)], held: [], carModel: CAR, id: null }), r);
});

test('drive round 146: left drives of two other cars: the newest stays, the rest removed; a drive of this car is taken all the same', () => {
  const kept = [drive('m1', 'mini', 3), drive('f1', 'fulvia', 8), drive('m2', 'mini', 6)];
  assert.deepEqual(claimDrive({ kept, held: [], carModel: CAR, id: null }), { take: null, copy: null, remove: ['replay:m1', 'replay:m2'] });
  assert.deepEqual(claimDrive({ kept: [...kept, drive('s', CAR, 1)], held: [], carModel: CAR, id: null }),
    { take: 's', copy: null, remove: ['replay:m1', 'replay:m2'] }, 'at most one left beside the ones of open tabs');
});

test('drive round 146: a drive of an open tab is never taken or removed', () => {
  const kept = [drive('open1', CAR, 9), drive('open2', 'mini', 1), drive('open3', 'mini', 2), drive('gone', 'fulvia', 5)];
  const r = claimDrive({ kept, held: ['open1', 'open2', 'open3'], carModel: CAR, id: null });
  assert.deepEqual(r, { take: null, copy: null, remove: [] });
  // the left one of this car is taken, the open tab's newer one is not
  assert.deepEqual(claimDrive({ kept: [...kept, drive('left', CAR, 2)], held: ['open1', 'open2', 'open3'], carModel: CAR, id: null }),
    { take: 'left', copy: null, remove: [] });
  // keys that are no drive are never touched
  assert.deepEqual(claimDrive({ kept: [{ key: 'save' }, drive('a', 'mini', 1), drive('b', 'mini', 2)], held: [], carModel: CAR, id: null }),
    { take: null, copy: null, remove: ['replay:a'] });
});

test('drive round 146: the drive under the old key \'replay\' is a left drive, the oldest; taken over by a copy, then gone', () => {
  // of this car, alone: copied under the new id, then the old key removed
  assert.deepEqual(claimDrive({ kept: [drive(null, CAR)], held: [], carModel: CAR, id: null }), { take: null, copy: 'replay', remove: ['replay'] });
  // of this car, with a newer one of this car: the newer is taken, the old key removed
  assert.deepEqual(claimDrive({ kept: [drive(null, CAR), drive('a', CAR, 1)], held: [], carModel: CAR, id: null }),
    { take: 'a', copy: null, remove: ['replay'] });
  // of another car, alone: it stays for a visit to its car's page
  assert.deepEqual(claimDrive({ kept: [drive(null, 'mini')], held: [], carModel: CAR, id: null }), { take: null, copy: null, remove: [] });
  // of another car, with a left drive of a third car: the old one is the oldest, removed
  assert.deepEqual(claimDrive({ kept: [drive(null, 'mini'), drive('f', 'fulvia', 1)], held: [], carModel: CAR, id: null }),
    { take: null, copy: null, remove: ['replay'] });
  // a drive kept before this round under a tab's key has no time either: the oldest
  assert.deepEqual(claimDrive({ kept: [drive('a', CAR), drive('b', CAR, 0)], held: [], carModel: CAR, id: null }),
    { take: 'b', copy: null, remove: ['replay:a'] });
});

test('drive round 146: a tab that has an id: its own, when no other open tab holds it; nothing else looked at', () => {
  const kept = [drive('mine', 'mini', 1), drive('left', CAR, 9), drive(null, CAR)];
  assert.deepEqual(claimDrive({ kept, held: ['other'], carModel: CAR, id: 'mine' }), { take: 'mine', copy: null, remove: [] });
});

test('drive round 146: a duplicate id (held by another open tab, as "Duplicate tab" copies it): a new id, with a copy of that tab\'s drive', () => {
  const kept = [drive('orig', CAR, 4), drive('left', CAR, 9)];
  assert.deepEqual(claimDrive({ kept, held: ['orig'], carModel: CAR, id: 'orig' }), { take: null, copy: 'replay:orig', remove: [] });
});
