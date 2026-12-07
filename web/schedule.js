// Scheduled themes: a day theme and a night theme that switch at set times. Per device, kept in localStorage.
// A classic script (not a module) so theme-boot.js can use it before first paint; app.js reads window.DLSchedule.
(function (g) {
  var DEFAULTS = { on: false, day: 'light', night: 'cyber', dayAt: '07:00', nightAt: '19:00' };
  var HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;
  function mins(t) { var m = HHMM.exec(t); return m ? Number(m[1]) * 60 + Number(m[2]) : null; }
  function clean(s) {
    var o = {}, k; for (k in DEFAULTS) o[k] = s && s[k] != null ? s[k] : DEFAULTS[k];
    o.on = o.on === true;
    if (mins(o.dayAt) == null) o.dayAt = DEFAULTS.dayAt;
    if (mins(o.nightAt) == null || o.nightAt === o.dayAt) o.nightAt = o.dayAt === DEFAULTS.nightAt ? '20:00' : DEFAULTS.nightAt;
    return o;
  }
  // The period we are in right now: { period: 'day'|'night', key } where key identifies this particular stretch
  // (it changes at every switch), so a manual theme choice can last until the next switch and no longer.
  function current(s, now) {
    s = clean(s); now = now || new Date();
    var best = null, d, t, at, when;
    for (d = 0; d >= -1; d--) {
      for (t = 0; t < 2; t++) {
        at = mins(t ? s.nightAt : s.dayAt);
        when = new Date(now.getFullYear(), now.getMonth(), now.getDate() + d, Math.floor(at / 60), at % 60, 0, 0);
        if (when <= now && (!best || when > best.when)) best = { when: when, period: t ? 'night' : 'day' };
      }
    }
    return { period: best.period, key: best.period + '@' + best.when.getTime(), theme: best.period === 'night' ? s.night : s.day };
  }
  g.DLSchedule = { DEFAULTS: DEFAULTS, clean: clean, current: current, valid: function (s) { return mins(s.dayAt) != null && mins(s.nightAt) != null && s.dayAt !== s.nightAt; } };
})(typeof window !== 'undefined' ? window : globalThis);
