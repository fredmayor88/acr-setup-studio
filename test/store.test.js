// Drive round 146: the Setups page's store (js/setups/store.js), the part that needs no browser: which drive kept in the
// browser a tab takes when it starts, and which kept drives go. Each tab keeps its drive under 'replay:' + its id; the
// page before this round kept one drive under 'replay'.
import test from 'node:test';
import assert from 'node:assert/strict';
import { REPLAY_KEY, tabKey, tabId, claimDrive, LEFT_DRIVE_DAYS } from '../js/setups/store.js';

const CAR = 'lancia_stratos';
const drive = (id, carModel, keptAt) => ({ key: id === null ? 'replay' : `replay:${id}`, carModel, keptAt });
// fix round 1: a left drive is removed by its age, so the rule gets the present time; `ago(n)`: kept n days before it
const NOW = Date.UTC(2026, 11, 12, 12);
const DAY = 24 * 60 * 60 * 1000;
const ago = days => NOW - days * DAY;
const claim = (kept, held, id = null) => claimDrive({ kept, held, carModel: CAR, id, now: NOW });

test('drive round 146: the keys: one per tab, and the one key of before', () => {
  assert.equal(REPLAY_KEY, 'replay');
  assert.equal(tabKey('a1'), 'replay:a1');
  assert.equal(tabId('replay:a1'), 'a1');
  assert.equal(tabId('replay'), null, 'the key of before is no tab\'s');
  assert.equal(tabId('save'), null, 'the save file is no drive');
  assert.equal(tabId('replayx'), null);
});

test('drive round 146: no kept drive: a new id, nothing removed', () => {
  assert.deepEqual(claim([], []), { take: null, copy: null, remove: [] });
});

test('drive round 146: one left drive of this car: the tab takes its id, no copy, nothing removed', () => {
  assert.deepEqual(claim([drive('a', CAR, ago(1))], []), { take: 'a', copy: null, remove: [] });
});

test('drive round 146: one left drive of another car stays, not taken', () => {
  assert.deepEqual(claim([drive('a', 'mini', ago(1))], []), { take: null, copy: null, remove: [] });
});

test('drive round 146 fix 1: two recent left drives of this car: the newest taken, the other stays (its tab may be asleep)', () => {
  const r = claim([drive('new', CAR, ago(1)), drive('old', CAR, ago(3))], []);
  assert.deepEqual(r, { take: 'new', copy: null, remove: [] });
  // in either order
  assert.deepEqual(claim([drive('old', CAR, ago(3)), drive('new', CAR, ago(1))], []), r);
});

test('drive round 146 fix 1: recent left drives of three other cars all stay, however many; a drive of this car is taken all the same', () => {
  const kept = [drive('m1', 'mini', ago(5)), drive('f1', 'fulvia', ago(2)), drive('m2', 'mini', ago(4)), drive('a1', 'alpine', ago(13))];
  assert.deepEqual(claim(kept, []), { take: null, copy: null, remove: [] });
  assert.deepEqual(claim([...kept, drive('s', CAR, ago(6))], []), { take: 's', copy: null, remove: [] });
});

test('drive round 146 fix 1: a left drive is removed once it is more than LEFT_DRIVE_DAYS (14) days old', () => {
  assert.equal(LEFT_DRIVE_DAYS, 14);
  assert.deepEqual(claim([drive('old', 'mini', ago(15))], []), { take: null, copy: null, remove: ['replay:old'] }, '15 days old: removed');
  assert.deepEqual(claim([drive('young', 'mini', ago(13))], []), { take: null, copy: null, remove: [] }, '13 days old: stays');
  assert.deepEqual(claim([drive('edge', 'mini', ago(14))], []), { take: null, copy: null, remove: [] }, 'exactly 14 days: not more, stays');
  // of this car too, when it is not the one taken
  assert.deepEqual(claim([drive('new', CAR, ago(1)), drive('old', CAR, ago(20)), drive('m', 'mini', ago(13))], []),
    { take: 'new', copy: null, remove: ['replay:old'] });
});

test('drive round 146 fix 1: the only left drive of this car, 15 days old: taken, not removed', () => {
  assert.deepEqual(claim([drive('a', CAR, ago(15))], []), { take: 'a', copy: null, remove: [] });
  // the newest of this car is taken however old it is; an older one of this car goes
  assert.deepEqual(claim([drive('a', CAR, ago(30)), drive('b', CAR, ago(40))], []), { take: 'a', copy: null, remove: ['replay:b'] });
});

test('drive round 146 fix 1: a drive under a tab\'s key with no usable time is removed, unless it is the one taken', () => {
  assert.deepEqual(claim([drive('a', 'mini')], []), { take: null, copy: null, remove: ['replay:a'] });
  assert.deepEqual(claim([drive('a', 'mini', 'yesterday'), drive('b', 'mini', NaN)], []), { take: null, copy: null, remove: ['replay:a', 'replay:b'] });
  // the only drive of this car, with no time: taken, not removed
  assert.deepEqual(claim([drive('a', CAR)], []), { take: 'a', copy: null, remove: [] });
});

test('drive round 146: a drive of an open tab is never taken or removed, however old', () => {
  const kept = [drive('open1', CAR, ago(1)), drive('open2', 'mini', ago(15)), drive('open3', 'mini'), drive('gone', 'fulvia', ago(5))];
  const r = claim(kept, ['open1', 'open2', 'open3']);
  assert.deepEqual(r, { take: null, copy: null, remove: [] });
  // the left one of this car is taken, the open tab's newer one is not
  assert.deepEqual(claim([...kept, drive('left', CAR, ago(2))], ['open1', 'open2', 'open3']), { take: 'left', copy: null, remove: [] });
  // keys that are no drive are never touched
  assert.deepEqual(claim([{ key: 'save' }, drive('a', 'mini', ago(20)), drive('b', 'mini', ago(2))], []), { take: null, copy: null, remove: ['replay:a'] });
});

test('drive round 146: the drive under the old key \'replay\' is a left drive, the oldest; taken over by a copy, then gone', () => {
  // of this car, alone: copied under the new id, then the old key removed
  assert.deepEqual(claim([drive(null, CAR)], []), { take: null, copy: 'replay', remove: ['replay'] });
  // of this car, with a newer one of this car: the newer is taken, the old key removed
  assert.deepEqual(claim([drive(null, CAR), drive('a', CAR, ago(1))], []), { take: 'a', copy: null, remove: ['replay'] });
  // of another car, alone: it stays for a visit to its car's page
  assert.deepEqual(claim([drive(null, 'mini')], []), { take: null, copy: null, remove: [] });
  // fix 1: of another car, beside a newer left drive of a third car: it stays all the same (it has no time; there is one)
  assert.deepEqual(claim([drive(null, 'mini'), drive('f', 'fulvia', ago(1))], []), { take: null, copy: null, remove: [] });
  assert.deepEqual(claim([drive(null, 'mini'), drive('f', 'fulvia', ago(1)), drive('s', CAR, ago(2))], []), { take: 's', copy: null, remove: [] });
  // a drive kept before this round under a tab's key has no time either: the oldest
  assert.deepEqual(claim([drive('a', CAR), drive('b', CAR, 0)], []), { take: 'b', copy: null, remove: ['replay:a'] });
});

test('drive round 146: a tab that has an id: its own, when no other open tab holds it; nothing else looked at', () => {
  const kept = [drive('mine', 'mini', ago(1)), drive('left', CAR, ago(1)), drive(null, CAR), drive('old', 'mini', ago(30))];
  assert.deepEqual(claim(kept, ['other'], 'mine'), { take: 'mine', copy: null, remove: [] });
});

test('drive round 146: a duplicate id (held by another open tab, as "Duplicate tab" copies it): a new id, with a copy of that tab\'s drive', () => {
  const kept = [drive('orig', CAR, ago(1)), drive('left', CAR, ago(1))];
  assert.deepEqual(claim(kept, ['orig'], 'orig'), { take: null, copy: 'replay:orig', remove: [] });
});

test('drive round 146 fix 1: a tab that slept while a new tab took its id wakes as a tab whose id another open tab holds: a new id and a copy', () => {
  // tabs B and C asleep (no lock); a new tab on this car takes C's drive, the newer, and B's stays
  const kept = [drive('b', CAR, ago(2)), drive('c', CAR, ago(1))];
  assert.deepEqual(claim(kept, []), { take: 'c', copy: null, remove: [] });
  // B wakes: its id is its own, its drive is still there
  assert.deepEqual(claim(kept, ['c'], 'b'), { take: 'b', copy: null, remove: [] });
  // C wakes: the new tab holds its id: a new id, with a copy of the drive, so both tabs show it
  assert.deepEqual(claim(kept, ['c', 'b'], 'c'), { take: null, copy: 'replay:c', remove: [] });
});
