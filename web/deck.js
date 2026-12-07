// Meeting deck (mic, speakers, recording, hide screen, lock) and Quick capture (typed or spoken notes).
// Like extras.js, each widget only works while its page is on screen, so idle pages cost nothing.
export function mountDeck({ api, $, el, icon, pageHas, getIdx }) {
  const on = id => pageHas(getIdx(), id);

  // ============================================================ meeting deck
  let mic = null, obs = null, meetMsgT = null;       // mic: { none, muted } | null; obs: the OBS status | null
  const meetMsg = t => { $('mt-msg').textContent = t; clearTimeout(meetMsgT); meetMsgT = setTimeout(() => { $('mt-msg').textContent = ''; }, 4000); };
  const post = async (path, body) => { try { const r = await api(path, { method: 'POST', body: JSON.stringify(body) }); if (r.error) meetMsg(r.error); return r; } catch (e) { if (e.message !== 'unauthorized') meetMsg('Could not reach your computer'); return null; } };
  function tile(ic, label, cls, fn, disabled) {
    const b = el('button', 'tile' + (cls ? ' ' + cls : '')); b.append(icon(ic), document.createTextNode(label)); b.disabled = Boolean(disabled);
    b.addEventListener('click', fn); return b;
  }
  function renderMeeting() {
    if (!$('mt-tiles')) return;
    const micOk = mic && !mic.none, recOk = Boolean(obs && obs.up);
    $('mt-tiles').replaceChildren(
      micOk ? tile(mic.muted ? 'mic-off' : 'mic', mic.muted ? 'Mic muted' : 'Mic live', mic.muted ? 'mic-muted' : 'on', async () => { const r = await post('/api/action', { action: 'mic' }); if (r && r.muted !== undefined) { mic = { none: false, muted: r.muted }; renderMeeting(); } })
        : tile('mic-off', mic?.none ? 'No mic found' : 'Mic', '', () => {}, true),
      tile('volume-x', 'Mute speakers', '', () => post('/api/action', { action: 'mute' })),
      recOk ? tile(obs.recording ? 'stop' : 'record', obs.recording ? `Stop ${obs.recTime || ''}`.trim() : 'Record', obs.recording ? 'mic-muted' : '', async () => { await post('/api/obs', { action: obs.recording ? 'record-stop' : 'record-start' }); setTimeout(pollMeeting, 500); })
        : tile('record', 'OBS off', '', () => {}, true),
      tile('moon', 'Hide screen', '', () => post('/api/action', { action: 'sleep' })),
      tile('lock', 'Lock', '', () => post('/api/ctl', { action: 'lock' })),
    );
    $('mt-sub').textContent = micOk ? (mic.muted ? 'you are muted' : 'you are live') : '';
  }
  async function pollMeeting() {
    if (!on('meeting')) return;
    try { mic = (await api('/api/mic')).mic; } catch { mic = null; }
    try { obs = (await api('/api/obs')).obs; } catch { obs = null; }
    renderMeeting();
  }

  // ============================================================ quick capture
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const voiceOk = Boolean(SR) && window.isSecureContext;
  let items = [], rec = null, armClear = null;
  const when = ts => new Date(ts).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  const md = list => list.slice().reverse().map(c => `- ${new Date(c.ts).toISOString().slice(0, 16)}Z ${c.src === 'voice' ? '(voice) ' : ''}${c.text.replace(/\r?\n/g, '\n  ')}`).join('\n') + (list.length ? '\n' : '');
  const capMsg = t => { $('cap-msg').textContent = t; setTimeout(() => { if ($('cap-msg').textContent === t) $('cap-msg').textContent = ''; }, 3500); };
  function renderCaptures() {
    $('cap-sub').textContent = items.length ? `${items.length} saved` : '';
    for (const id of ['cap-copy', 'cap-dl', 'cap-clear']) $(id).disabled = !items.length;
    if (!items.length) { $('cap-list').replaceChildren(el('p', 'muted empty', 'Nothing captured yet.')); return; }
    $('cap-list').replaceChildren(...items.map(c => {
      const li = el('li', 'cap-item'), body = el('div', 'cap-body');
      const meta = el('small', 'muted', when(c.ts) + (c.src === 'voice' ? ' · voice' : ''));
      body.append(el('span', 'cap-text', c.text), meta);
      const x = el('button', 'btn btn-outline btn-sm cap-x'); x.append(icon('x')); x.setAttribute('aria-label', 'Delete this note');
      x.addEventListener('click', async () => { await api('/api/captures?id=' + encodeURIComponent(c.id), { method: 'DELETE' }); loadCaptures(); });
      li.append(body, x); return li;
    }));
  }
  async function loadCaptures() {
    if (!on('capture')) return;
    try { items = (await api('/api/captures')).items || []; renderCaptures(); } catch {}
  }
  let lastSrc = 'text';
  async function saveCapture() {
    const text = $('cap-input').value.trim(); if (!text) return;
    $('cap-save').disabled = true;
    try {
      const r = await api('/api/captures', { method: 'POST', body: JSON.stringify({ text, src: lastSrc }) });
      if (r.error) capMsg(r.error); else { $('cap-input').value = ''; lastSrc = 'text'; capMsg('Saved'); await loadCaptures(); }
    } catch (e) { if (e.message !== 'unauthorized') capMsg('Could not save: no connection'); }
    $('cap-save').disabled = false; $('cap-input').focus();
  }
  function copyText(text) {                          // navigator.clipboard needs HTTPS; plain http on a LAN needs the old way
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text).then(() => true, () => false);
    const t = document.createElement('textarea'); t.value = text; t.style.cssText = 'position:fixed;opacity:0'; document.body.append(t); t.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch {} t.remove(); return Promise.resolve(ok);
  }
  function toggleVoice() {
    if (rec) { rec.stop(); return; }
    rec = new SR(); rec.lang = navigator.language || 'en-US'; rec.interimResults = false; rec.continuous = false;
    const base = $('cap-input').value;
    rec.onresult = e => { const said = [...e.results].map(r => r[0].transcript).join(' ').trim(); $('cap-input').value = (base ? base.replace(/\s*$/, ' ') : '') + said; lastSrc = 'voice'; };
    rec.onerror = e => capMsg(e.error === 'not-allowed' ? 'Microphone permission was denied' : e.error === 'no-speech' ? 'Heard nothing' : `Voice input failed (${e.error})`);
    rec.onend = () => { rec = null; $('cap-voice').classList.remove('rec'); $('cap-voice').setAttribute('aria-label', 'Dictate a note'); };
    $('cap-voice').classList.add('rec'); $('cap-voice').setAttribute('aria-label', 'Stop dictating');
    try { rec.start(); } catch { rec = null; $('cap-voice').classList.remove('rec'); }
  }
  if ($('cap-input')) {
    $('cap-save').addEventListener('click', saveCapture);
    $('cap-input').addEventListener('keydown', e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); saveCapture(); } });
    $('cap-voice').append(icon('mic')); $('cap-voice').hidden = !voiceOk;
    $('cap-hint').hidden = voiceOk;
    if (voiceOk) $('cap-voice').addEventListener('click', toggleVoice);
    $('cap-copy').addEventListener('click', async () => capMsg((await copyText(md(items))) ? 'Copied as Markdown' : 'Copy was blocked by the browser'));
    $('cap-dl').addEventListener('click', () => {
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([md(items)], { type: 'text/markdown' }));
      a.download = `captures-${new Date().toISOString().slice(0, 10)}.md`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    });
    $('cap-clear').addEventListener('click', async () => {      // clearing everything asks for a second tap
      if (!armClear) { $('cap-clear').textContent = 'Tap again to clear all'; armClear = setTimeout(() => { armClear = null; $('cap-clear').textContent = 'Clear all'; }, 4000); return; }
      clearTimeout(armClear); armClear = null; $('cap-clear').textContent = 'Clear all';
      await api('/api/captures?id=all', { method: 'DELETE' }); loadCaptures();
    });
  }

  return {
    refresh() { pollMeeting(); loadCaptures(); },
    timers: [[pollMeeting, 3000], [loadCaptures, 30_000]],
  };
}
