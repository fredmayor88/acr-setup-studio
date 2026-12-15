// Drive round 146: the Setups page's store (js/setups/store.js), the part that needs no browser: which run kept in the
// browser a tab takes when it starts, and which kept runs go. Each tab keeps its run under 'replay:' + its id; the
// page before this round kept one run under 'replay'.
import test from 'node:test';
import assert from 'node:assert/strict';
import { REPLAY_KEY, tabKey, tabId, claimRun, LEFT_RUN_DAYS } from '../js/setups/store.js';

const CAR = 'lancia_stratos';
const run = (id, carModel, keptAt) => ({ key: id === null ? 'replay' : `replay:${id}`, carModel, keptAt });
// fix round 1: a left run is removed by its age, so the rule gets the present time; `ago(n)`: kept n days before it
const NOW = Date.UTC(2026, 11, 12, 12);
const DAY = 24 * 60 * 60 * 1000;
const ago = days => NOW - days * DAY;
const claim = (kept, held, id = null) => claimRun({ kept, held, carModel: CAR, id, now: NOW });

test('drive round 146: the keys: one per tab, and the one key of before', () => {
  assert.equal(REPLAY_KEY, 'replay');
  assert.equal(tabKey('a1'), 'replay:a1');
  assert.equal(tabId('replay:a1'), 'a1');
  assert.equal(tabId('replay'), null, 'the key of before is no tab\'s');
  assert.equal(tabId('save'), null, 'the save file is no run');
  assert.equal(tabId('replayx'), null);
});

test('drive round 146: no kept run: a new id, nothing removed', () => {
  assert.deepEqual(claim([], []), { take: null, copy: null, remove: [] });
});

test('drive round 146: one left run of this car: the tab takes its id, no copy, nothing removed', () => {
  assert.deepEqual(claim([run('a', CAR, ago(1))], []), { take: 'a', copy: null, remove: [] });
});

test('drive round 146: one left run of another car stays, not taken', () => {
  assert.deepEqual(claim([run('a', 'mini', ago(1))], []), { take: null, copy: null, remove: [] });
});

test('drive round 146 fix 1: two recent left runs of this car: the newest taken, the other stays (its tab may be asleep)', () => {
  const r = claim([run('new', CAR, ago(1)), run('old', CAR, ago(3))], []);
  assert.deepEqual(r, { take: 'new', copy: null, remove: [] });
  // in either order
  assert.deepEqual(claim([run('old', CAR, ago(3)), run('new', CAR, ago(1))], []), r);
});

test('drive round 146 fix 1: recent left runs of three other cars all stay, however many; a run of this car is taken all the same', () => {
  const kept = [run('m1', 'mini', ago(5)), run('f1', 'fulvia', ago(2)), run('m2', 'mini', ago(4)), run('a1', 'alpine', ago(13))];
  assert.deepEqual(claim(kept, []), { take: null, copy: null, remove: [] });
  assert.deepEqual(claim([...kept, run('s', CAR, ago(6))], []), { take: 's', copy: null, remove: [] });
});

test('drive round 146 fix 1: a left run is removed once it is more than LEFT_RUN_DAYS (14) days old', () => {
  assert.equal(LEFT_RUN_DAYS, 14);
  assert.deepEqual(claim([run('old', 'mini', ago(15))], []), { take: null, copy: null, remove: ['replay:old'] }, '15 days old: removed');
  assert.deepEqual(claim([run('young', 'mini', ago(13))], []), { take: null, copy: null, remove: [] }, '13 days old: stays');
  assert.deepEqual(claim([run('edge', 'mini', ago(14))], []), { take: null, copy: null, remove: [] }, 'exactly 14 days: not more, stays');
  // of this car too, when it is not the one taken
  assert.deepEqual(claim([run('new', CAR, ago(1)), run('old', CAR, ago(20)), run('m', 'mini', ago(13))], []),
    { take: 'new', copy: null, remove: ['replay:old'] });
});

test('drive round 146 fix 1: the only left run of this car, 15 days old: taken, not removed', () => {
  assert.deepEqual(claim([run('a', CAR, ago(15))], []), { take: 'a', copy: null, remove: [] });
  // the newest of this car is taken however old it is; an older one of this car goes
  assert.deepEqual(claim([run('a', CAR, ago(30)), run('b', CAR, ago(40))], []), { take: 'a', copy: null, remove: ['replay:b'] });
});

test('drive round 146 fix 1: a run under a tab\'s key with no usable time is removed, unless it is the one taken', () => {
  assert.deepEqual(claim([run('a', 'mini')], []), { take: null, copy: null, remove: ['replay:a'] });
  assert.deepEqual(claim([run('a', 'mini', 'yesterday'), run('b', 'mini', NaN)], []), { take: null, copy: null, remove: ['replay:a', 'replay:b'] });
  // the only run of this car, with no time: taken, not removed
  assert.deepEqual(claim([run('a', CAR)], []), { take: 'a', copy: null, remove: [] });
});

test('drive round 146: a run of an open tab is never taken or removed, however old', () => {
  const kept = [run('open1', CAR, ago(1)), run('open2', 'mini', ago(15)), run('open3', 'mini'), run('gone', 'fulvia', ago(5))];
  const r = claim(kept, ['open1', 'open2', 'open3']);
  assert.deepEqual(r, { take: null, copy: null, remove: [] });
  // the left one of this car is taken, the open tab's newer one is not
  assert.deepEqual(claim([...kept, run('left', CAR, ago(2))], ['open1', 'open2', 'open3']), { take: 'left', copy: null, remove: [] });
  // keys that are no run are never touched
  assert.deepEqual(claim([{ key: 'save' }, run('a', 'mini', ago(20)), run('b', 'mini', ago(2))], []), { take: null, copy: null, remove: ['replay:a'] });
});

test('drive round 146: the run under the old key \'replay\' is a left run, the oldest; taken over by a copy, then gone', () => {
  // of this car, alone: copied under the new id, then the old key removed
  assert.deepEqual(claim([run(null, CAR)], []), { take: null, copy: 'replay', remove: ['replay'] });
  // of this car, with a newer one of this car: the newer is taken, the old key removed
  assert.deepEqual(claim([run(null, CAR), run('a', CAR, ago(1))], []), { take: 'a', copy: null, remove: ['replay'] });
  // of another car, alone: it stays for a visit to its car's page
  assert.deepEqual(claim([run(null, 'mini')], []), { take: null, copy: null, remove: [] });
  // fix 1: of another car, beside a newer left run of a third car: it stays all the same (it has no time; there is one)
  assert.deepEqual(claim([run(null, 'mini'), run('f', 'fulvia', ago(1))], []), { take: null, copy: null, remove: [] });
  assert.deepEqual(claim([run(null, 'mini'), run('f', 'fulvia', ago(1)), run('s', CAR, ago(2))], []), { take: 's', copy: null, remove: [] });
  // a run kept before this round under a tab's key has no time either: the oldest
  assert.deepEqual(claim([run('a', CAR), run('b', CAR, 0)], []), { take: 'b', copy: null, remove: ['replay:a'] });
});

test('drive round 146: a tab that has an id: its own, when no other open tab holds it; nothing else looked at', () => {
  const kept = [run('mine', 'mini', ago(1)), run('left', CAR, ago(1)), run(null, CAR), run('old', 'mini', ago(30))];
  assert.deepEqual(claim(kept, ['other'], 'mine'), { take: 'mine', copy: null, remove: [] });
});

test('drive round 146: a duplicate id (held by another open tab, as "Duplicate tab" copies it): a new id, with a copy of that tab\'s run', () => {
  const kept = [run('orig', CAR, ago(1)), run('left', CAR, ago(1))];
  assert.deepEqual(claim(kept, ['orig'], 'orig'), { take: null, copy: 'replay:orig', remove: [] });
});

test('drive round 146 fix 1: a tab that slept while a new tab took its id wakes as a tab whose id another open tab holds: a new id and a copy', () => {
  // tabs B and C asleep (no lock); a new tab on this car takes C's run, the newer, and B's stays
  const kept = [run('b', CAR, ago(2)), run('c', CAR, ago(1))];
  assert.deepEqual(claim(kept, []), { take: 'c', copy: null, remove: [] });
  // B wakes: its id is its own, its run is still there
  assert.deepEqual(claim(kept, ['c'], 'b'), { take: 'b', copy: null, remove: [] });
  // C wakes: the new tab holds its id: a new id, with a copy of the run, so both tabs show it
  assert.deepEqual(claim(kept, ['c', 'b'], 'c'), { take: null, copy: 'replay:c', remove: [] });
});
