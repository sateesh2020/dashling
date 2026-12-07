// Configurable alert rules. Pure logic only (no I/O), so it is easy to test: index.js gathers the numbers and posts the result
// to the notification inbox.
//
// A rule watches one metric. It FIRES once when the metric has been past the threshold for `forMin` minutes in a row, stays quiet
// while it remains past it (unless `repeatMin` asks for a reminder), and re-arms when the metric returns to normal.

export const METRICS = {
  cpu:          { label: 'CPU use', unit: '%', needs: 'stats' },
  mem:          { label: 'Memory use', unit: '%', needs: 'stats' },
  disk:         { label: 'Disk use', unit: '%', needs: 'stats' },
  batt:         { label: 'Battery level (only while on battery)', unit: '%', needs: 'stats' },
  load:         { label: 'Load average (1 min)', unit: '', needs: 'stats' },
  temp:         { label: 'Hottest core', unit: '°C', needs: 'temps' },
  docker_down:  { label: 'Containers not running (optionally one by name)', unit: '', needs: 'docker' },
  host_offline: { label: 'Computer unreachable (1 = yes)', unit: '', needs: 'stats' },
  print_done:   { label: '3D print finished (1 = yes)', unit: '', needs: 'printer' },
};
export const LEVELS = ['info', 'warn', 'error'];
export const MAX_RULES = 20;

const num = (v, lo, hi, dflt) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt; };

export function cleanAlerts(input) {
  const rules = input?.rules;
  if (!Array.isArray(rules) || rules.length > MAX_RULES) throw new Error(`up to ${MAX_RULES} rules`);
  const ids = new Set();
  return {
    rules: rules.map((r, i) => {
      const metric = String(r?.metric ?? '');
      if (!METRICS[metric]) throw new Error(`rule ${i + 1}: unknown metric`);
      const threshold = Number(r?.value);
      if (!Number.isFinite(threshold) || Math.abs(threshold) > 1e6) throw new Error(`rule ${i + 1}: the threshold must be a number`);
      let id = /^[a-z0-9]{4,16}$/.test(r?.id || '') ? r.id : Math.random().toString(36).slice(2, 10);
      if (ids.has(id)) id = Math.random().toString(36).slice(2, 10);
      ids.add(id);
      const target = String(r?.target ?? '').trim();
      if (target && !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,62}$/.test(target)) throw new Error(`rule ${i + 1}: bad container name`);
      return {
        id, enabled: r?.enabled !== false,
        name: String(r?.name ?? '').trim().slice(0, 40) || METRICS[metric].label.replace(/ \(.*/, ''),
        metric, op: r?.op === '<' ? '<' : '>', value: threshold,
        target: metric === 'docker_down' ? target : '',
        forMin: Math.round(num(r?.forMin, 0, 120, 0)), repeatMin: Math.round(num(r?.repeatMin, 0, 1440, 0)),
        level: LEVELS.includes(r?.level) ? r.level : 'warn', notifyResolved: r?.notifyResolved === true,
      };
    }),
  };
}

const fmt = (v, unit) => `${Math.round(v * 10) / 10}${unit}`;

// Decide what a rule does for one reading. `st` is that rule's memory ({ since, active, last }) and is updated in place.
// Returns { fire } or { resolved } with a ready-to-show message, or null for "nothing to say".
export function step(rule, value, st, now) {
  if (value == null || !Number.isFinite(value)) return null;               // unknown reading: change nothing
  const unit = METRICS[rule.metric].unit, breach = rule.op === '<' ? value < rule.value : value > rule.value;
  if (!breach) {
    const was = st.active; st.since = null; st.active = false;
    return was && rule.notifyResolved ? { resolved: true, message: `${rule.name}: back to normal (${fmt(value, unit)})` } : null;
  }
  st.since ??= now;
  if (now - st.since < rule.forMin * 60_000) return null;
  const msg = `${rule.name}: ${METRICS[rule.metric].label.replace(/ \(.*/, '')} is ${fmt(value, unit)} (alert when ${rule.op} ${fmt(rule.value, unit)}${rule.forMin ? ` for ${rule.forMin} min` : ''})`;
  if (!st.active) { st.active = true; st.last = now; return { fire: true, message: msg }; }
  if (rule.repeatMin > 0 && now - st.last >= rule.repeatMin * 60_000) { st.last = now; return { fire: true, message: msg + ' (still)' }; }
  return null;
}

// Which sources the enabled rules need, so nothing is fetched that no rule reads.
export const sourcesNeeded = rules => new Set(rules.filter(r => r.enabled).map(r => METRICS[r.metric].needs));

// Turn raw readings from the host into the metric numbers (null = could not be read).
export function readings({ stats, statsFailed, temps, docker, printer }) {
  const v = {};
  if (statsFailed) v.host_offline = 1;
  if (stats) {
    v.host_offline = 0;
    if (stats.cpu?.idle != null) v.cpu = Math.round((100 - stats.cpu.idle) * 10) / 10;
    if (stats.mem?.total) v.mem = Math.round(stats.mem.used / stats.mem.total * 1000) / 10;
    if (stats.disk?.total) v.disk = Math.round(stats.disk.used / stats.disk.total * 1000) / 10;
    if (stats.battery?.pct != null && !/^(charging|charged|finishing|full|ac)/i.test(stats.battery.state || '')) v.batt = stats.battery.pct;
    if (stats.load?.[0] != null && Number.isFinite(stats.load[0])) v.load = stats.load[0];
  }
  if (temps && !temps.none && !temps.setup) { const all = [...temps.p, ...temps.e, temps.gpu].filter(Number.isFinite); if (all.length) v.temp = Math.max(...all); }
  if (docker && !docker.down) {
    const list = docker.containers.filter(c => !c.self);
    // a rule can name one container; the same reading is computed per rule in index.js through `dockerDown`
    v.docker_down = list.filter(c => c.state !== 'running').length;
    v._docker = list;
  }
  if (printer) v.print_done = printer.state === 'done' ? 1 : 0;
  return v;
}

export const dockerDown = (list, target) => target ? (list.some(c => c.name === target && c.state === 'running') ? 0 : 1) : list.filter(c => c.state !== 'running').length;
