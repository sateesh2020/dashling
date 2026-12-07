// The day/night theme schedule: which period a moment falls in, and when a manual choice stops applying.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const win = {}; vm.runInNewContext(readFileSync('web/schedule.js', 'utf8'), { window: win });
const S = win.DLSchedule, at = (h, m = 0, d = 7) => new Date(2026, 11, d, h, m);
const cfg = { on: true, day: 'light', night: 'cyber', dayAt: '07:00', nightAt: '19:00' };

test('day and night periods follow the times', () => {
  assert.equal(S.current(cfg, at(12)).theme, 'light');
  assert.equal(S.current(cfg, at(19, 0)).theme, 'cyber');
  assert.equal(S.current(cfg, at(18, 59)).theme, 'light');
  assert.equal(S.current(cfg, at(23, 30)).theme, 'cyber');
  assert.equal(S.current(cfg, at(3)).theme, 'cyber');          // after midnight is still last evening's night
  assert.equal(S.current(cfg, at(7, 0)).theme, 'light');
});

test('the key is stable inside a period and changes at the next switch', () => {
  assert.equal(S.current(cfg, at(23)).key, S.current(cfg, at(3, 0, 8)).key);   // one night, across midnight
  assert.notEqual(S.current(cfg, at(12)).key, S.current(cfg, at(20)).key);
  assert.notEqual(S.current(cfg, at(12)).key, S.current(cfg, at(12, 0, 8)).key);   // the same hour on another day
});

test('a day period that crosses midnight (night first) works', () => {
  const odd = { ...cfg, dayAt: '22:00', nightAt: '06:00' };
  assert.equal(S.current(odd, at(23)).theme, 'light');
  assert.equal(S.current(odd, at(3)).theme, 'light');
  assert.equal(S.current(odd, at(12)).theme, 'cyber');
});

test('bad input is repaired, never thrown on', () => {
  const c = S.clean({ on: 'yes', dayAt: '25:99', nightAt: 'x' });
  assert.equal(c.on, false); assert.equal(c.dayAt, '07:00'); assert.equal(c.nightAt, '19:00');
  assert.notEqual(S.clean({ dayAt: '08:00', nightAt: '08:00' }).nightAt, '08:00');
  assert.equal(S.valid({ dayAt: '08:00', nightAt: '08:00' }), false);
});
