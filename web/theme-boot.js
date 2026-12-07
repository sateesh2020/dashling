// Runs before first paint so the saved theme never flashes. (Separate file: the CSP forbids inline scripts.)
// With a schedule on, a new day/night period applies its theme here too; within a period a manual choice stays.
try {
  var t = localStorage.getItem('dl_theme') || localStorage.getItem('pb_theme');
  var sch = window.DLSchedule && JSON.parse(localStorage.getItem('dl_theme_sched') || 'null');
  if (sch && sch.on) { var c = window.DLSchedule.current(sch); if (localStorage.getItem('dl_sched_key') !== c.key) { t = c.theme; localStorage.setItem('dl_theme', t); localStorage.setItem('dl_sched_key', c.key); } }
  if (t) document.documentElement.setAttribute('data-theme', t);
} catch (e) {}
