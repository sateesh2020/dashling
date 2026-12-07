// Alert rules: validation, "past the threshold for N minutes", fire once, remind, resolve, and turning raw readings into numbers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanAlerts, step, readings, dockerDown, sourcesNeeded } from '../server/alerts.js';

const rule = (o = {}) => cleanAlerts({ rules: [{ metric: 'cpu', op: '>', value: 90, forMin: 5, ...o }] }).rules[0];
const MIN = 60_000;

test('rules are validated and tidied', () => {
  const r = rule({ name: '  Hot  ', level: 'nonsense', forMin: 9999, repeatMin: -4, target: 'ignored' });
  assert.equal(r.name, 'Hot'); assert.equal(r.level, 'warn'); assert.equal(r.forMin, 120); assert.equal(r.repeatMin, 0); assert.equal(r.target, '');
  assert.throws(() => cleanAlerts({ rules: [{ metric: 'cpu', value: 'abc' }] }), /threshold/);
  assert.throws(() => cleanAlerts({ rules: [{ metric: 'bogus', value: 1 }] }), /unknown metric/);
  assert.throws(() => cleanAlerts({ rules: Array(21).fill({ metric: 'cpu', value: 1 }) }), /up to 20/);
  assert.throws(() => cleanAlerts({ rules: [{ metric: 'docker_down', value: 0, target: 'a b; rm -rf' }] }), /container name/);
  assert.equal(cleanAlerts({ rules: [{ metric: 'docker_down', value: 0, target: 'plex' }] }).rules[0].target, 'plex');
  assert.equal(new Set(cleanAlerts({ rules: [{ metric: 'cpu', value: 1, id: 'abcd1234' }, { metric: 'cpu', value: 1, id: 'abcd1234' }] }).rules.map(x => x.id)).size, 2);
});

test('fires only after the metric has stayed past the threshold long enough, and only once', () => {
  const r = rule(), st = {};
  assert.equal(step(r, 95, st, 0), null);                       // just crossed: wait
  assert.equal(step(r, 95, st, 4 * MIN), null);
  assert.match(step(r, 95, st, 5 * MIN).message, /CPU use is 95%/);
  assert.equal(step(r, 99, st, 6 * MIN), null);                 // still high: quiet
});

test('a dip back to normal restarts the wait, and re-arms the rule', () => {
  const r = rule(), st = {};
  step(r, 95, st, 0); step(r, 50, st, 3 * MIN);                 // recovered before 5 min
  assert.equal(step(r, 95, st, 4 * MIN), null);
  assert.equal(step(r, 95, st, 8 * MIN), null);                 // only 4 min since the new start
  assert.ok(step(r, 95, st, 9 * MIN).fire);
  step(r, 10, st, 10 * MIN);
  assert.equal(step(r, 95, st, 11 * MIN), null);                // a new episode waits again
  assert.ok(step(r, 95, st, 16 * MIN).fire);
});

test('reminders repeat while it stays bad, and "resolved" is optional', () => {
  const r = rule({ forMin: 0, repeatMin: 10, notifyResolved: true }), st = {};
  assert.ok(step(r, 95, st, 0).fire);
  assert.equal(step(r, 95, st, 5 * MIN), null);
  assert.match(step(r, 95, st, 10 * MIN).message, /\(still\)/);
  assert.ok(step(r, 20, st, 11 * MIN).resolved);
  assert.equal(step(r, 20, st, 12 * MIN), null);
  const quiet = rule({ forMin: 0 }), s2 = {};
  step(quiet, 95, s2, 0); assert.equal(step(quiet, 20, s2, MIN), null);
});

test('"drops below" works, and an unknown reading changes nothing', () => {
  const r = rule({ metric: 'batt', op: '<', value: 15, forMin: 0 }), st = {};
  assert.equal(step(r, 40, st, 0), null);
  assert.equal(step(r, null, st, MIN), null);
  assert.ok(step(r, 10, st, 2 * MIN).fire);
  assert.equal(step(r, null, st, 3 * MIN), null);
  assert.equal(st.active, true);                                // not cleared by a missing reading
});

test('readings turn host data into metric numbers', () => {
  const stats = { cpu: { idle: 25 }, mem: { used: 8, total: 16 }, disk: { used: 90, total: 100 }, battery: { pct: 12, state: 'discharging' }, load: [3.5, 2, 1] };
  const v = readings({ stats });
  assert.deepEqual([v.cpu, v.mem, v.disk, v.batt, v.load, v.host_offline], [75, 50, 90, 12, 3.5, 0]);
  assert.equal(readings({ stats: { ...stats, battery: { pct: 12, state: 'charging' } } }).batt, undefined);   // plugged in: no low-battery alert
  assert.equal(readings({ statsFailed: true }).host_offline, 1);
  assert.equal(readings({ temps: { none: false, setup: false, p: [60, 88], e: [50], gpu: 70 } }).temp, 88);
  assert.equal(readings({ temps: { none: true, setup: false, p: [], e: [], gpu: null } }).temp, undefined);
  assert.equal(readings({ printer: { state: 'done' } }).print_done, 1);
  assert.equal(readings({ docker: { down: true, containers: [] } }).docker_down, undefined);   // docker itself is off: unknown
});

test('docker: any container down, or one named container', () => {
  const list = [{ name: 'a', state: 'running' }, { name: 'b', state: 'exited' }];
  assert.equal(dockerDown(list, ''), 1);
  assert.equal(dockerDown(list, 'a'), 0);
  assert.equal(dockerDown(list, 'b'), 1);
  assert.equal(dockerDown(list, 'missing'), 1);
});

test('only the sources that enabled rules read are fetched', () => {
  const rules = cleanAlerts({ rules: [{ metric: 'cpu', value: 1 }, { metric: 'temp', value: 1, enabled: false }] }).rules;
  assert.deepEqual([...sourcesNeeded(rules)], ['stats']);
  assert.equal(sourcesNeeded([]).size, 0);
});
