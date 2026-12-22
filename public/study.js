// Study Session: 25 minutes of study on a black screen, then 5 minutes explaining it by voice.
// The server turns what was said into a lesson name and a short summary. The recording itself stays on this device (IndexedDB).
import { h } from './dom.js';

const STUDY_SEC = 25 * 60;
const EXPLAIN_SEC = 5 * 60;
const pad = (n) => String(n).padStart(2, '0');
const mmss = (s) => `${pad(Math.floor(Math.max(0, s) / 60))}:${pad(Math.max(0, s) % 60)}`;
const localDate = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const SPEECH = { si: 'si-LK', en: 'en-US', ta: 'ta-IN' };
const LANG_NAME = { si: 'සිංහල', en: 'English', ta: 'தமிழ்' };
const LANG_KEY = 'estiasi_study_lang';

// ---------------------------------------------------------------- recordings kept on this device only
function idb() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open('estiasi-study', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('audio');
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function audioDo(mode, fn) {
  try {
    const db = await idb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('audio', mode);
      const req = fn(tx.objectStore('audio'));
      tx.oncomplete = () => resolve(req?.result);
      tx.onerror = () => reject(tx.error);
    });
  } catch { return undefined; }
}
const saveAudio = (id, blob) => audioDo('readwrite', (s) => s.put(blob, id));
const loadAudio = (id) => audioDo('readonly', (s) => s.get(id));
const dropAudio = (id) => audioDo('readwrite', (s) => s.delete(id));

function beep() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const o = ctx.createOscillator(); const g = ctx.createGain();
    o.connect(g); g.connect(ctx.destination); o.frequency.value = 880; g.gain.value = 0.15;
    o.start(); setTimeout(() => { o.stop(); ctx.close(); }, 600);
  } catch { /* no sound is fine */ }
  try { navigator.vibrate?.([300, 150, 300]); } catch { /* ignore */ }
}

export function studyCard({ session }) {
  const box = h('section', { class: 'card wide study' });
  const errorBox = h('div', { class: 'error', role: 'alert', hidden: true });
  const showError = (m) => { errorBox.hidden = !m; errorBox.textContent = m || ''; };
  let subjects = []; let sessions = []; let busy = false;
  let lang = 'si'; try { lang = localStorage.getItem(LANG_KEY) || 'si'; } catch { /* ignore */ }
  const subjectSel = h('select', { 'aria-label': 'Subject' });
  const hint = h('input', { type: 'text', maxlength: 80, placeholder: 'e.g. s block (you can leave this empty, AI will name it)', 'aria-label': 'What are you studying' });
  const langSel = h('select', { 'aria-label': 'Language you will speak' }, Object.keys(LANG_NAME).map((k) => h('option', { value: k, selected: k === lang }, LANG_NAME[k])));
  langSel.addEventListener('change', () => { lang = langSel.value; try { localStorage.setItem(LANG_KEY, lang); } catch { /* ignore */ } });
  const startBtn = h('button', { type: 'button', class: 'primary big' }, 'Start 25 minutes');
  const result = h('div', {});
  const listEl = h('div', { class: 'study-list' });

  box.append(
    h('h2', {}, 'Study session'),
    h('ol', { class: 'study-steps' }, h('li', {}, 'Study 25 minutes. The screen goes black.'), h('li', {}, 'Explain it out loud for 5 minutes. The app records you.'), h('li', {}, 'AI names the lesson and writes a summary. Repeat.')),
    errorBox,
    h('div', { class: 'study-form' },
      h('div', {}, h('label', {}, 'Subject'), subjectSel),
      h('div', {}, h('label', {}, 'What are you studying? (optional)'), hint),
      h('div', {}, h('label', {}, 'I will explain in'), langSel)),
    h('div', { class: 'actions' }, startBtn),
    result, listEl);

  // ---------------------------------------------------------------- the black screens
  function overlay(kids) {
    const screen = h('div', { class: 'focus-screen study-screen', role: 'dialog', 'aria-modal': 'true' }, kids);
    document.body.append(screen);
    try { screen.requestFullscreen?.().catch(() => {}); } catch { /* the black page still covers the screen */ }
    return { el: screen, close() { screen.remove(); try { if (document.fullscreenElement) document.exitFullscreen(); } catch { /* ignore */ } } };
  }

  function runStudy() {
    const info = { subject: subjectSel.value, hint: hint.value.trim(), lang };
    const end = Date.now() + STUDY_SEC * 1000;
    const clock = h('div', { class: 'focus-clock study-clock', role: 'timer' }, mmss(STUDY_SEC));
    const early = h('button', { type: 'button', class: 'primary' }, 'I finished, explain now');
    const give = h('button', { type: 'button' }, 'Give up');
    const scr = overlay([h('p', { class: 'muted' }, 'Study'), clock, h('h2', {}, info.hint ? `${info.subject}: ${info.hint}` : info.subject), h('p', { class: 'muted' }, 'Stay on this page. Study now, explain after.'), h('div', { class: 'actions' }, early, give)]);
    let over = false;
    const finish = (explain, studiedSec) => { if (over) return; over = true; clearInterval(tick); scr.close(); if (explain) runExplain({ ...info, studyMin: Math.min(25, Math.round(studiedSec / 60)) }); };
    const tick = setInterval(() => {
      const left = Math.ceil((end - Date.now()) / 1000);
      clock.textContent = mmss(left);
      if (left <= 0) { beep(); finish(true, STUDY_SEC); }
    }, 500);
    early.addEventListener('click', () => finish(true, STUDY_SEC - Math.max(0, Math.ceil((end - Date.now()) / 1000))));
    give.addEventListener('click', () => finish(false, 0));
  }

  function runExplain(info) {
    const end = Date.now() + EXPLAIN_SEC * 1000;
    const startedAt = Date.now();
    const clock = h('div', { class: 'focus-clock study-clock', role: 'timer' }, mmss(EXPLAIN_SEC));
    const note = h('p', { class: 'muted' }, 'Explain what you studied, as if you teach a friend. Press the mic and speak.');
    const text = h('textarea', { rows: 5, maxlength: 4000, class: 'study-text', 'aria-label': 'What you said', placeholder: 'Your words appear here. You can fix them or type if the mic does not work.' });
    const mic = h('button', { type: 'button', class: 'primary big' }, 'Start recording');
    const done = h('button', { type: 'button' }, 'Done, save my lesson');
    const give = h('button', { type: 'button' }, 'Cancel');
    const err = h('div', { class: 'error', role: 'alert', hidden: true });
    const scr = overlay([h('p', { class: 'muted' }, 'Explain'), clock, note, text, err, h('div', { class: 'actions' }, mic, done, give)]);
    let recorder = null; let chunks = []; let stream = null; let rec = null; let recording = false; let over = false; let base = '';
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;

    function stopRec() {
      recording = false; mic.textContent = 'Start recording';
      try { rec?.stop(); } catch { /* ignore */ }
      try { if (recorder && recorder.state !== 'inactive') recorder.stop(); } catch { /* ignore */ }
      stream?.getTracks().forEach((t) => t.stop());
    }
    async function startRec() {
      err.hidden = true;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      } catch {
        err.hidden = false; err.textContent = 'The microphone is blocked. Allow it in the browser, or type what you studied below.'; return;
      }
      chunks = [];
      try { recorder = new MediaRecorder(stream); recorder.ondataavailable = (e) => { if (e.data?.size) chunks.push(e.data); }; recorder.start(1000); } catch { recorder = null; }
      base = text.value ? `${text.value.trim()} ` : '';
      if (SR) {
        rec = new SR(); rec.lang = SPEECH[info.lang] || 'en-US'; rec.continuous = true; rec.interimResults = true;
        rec.onresult = (e) => { let t = ''; for (let i = 0; i < e.results.length; i += 1) t += `${e.results[i][0].transcript} `; text.value = (base + t).trim(); };
        rec.onend = () => { if (recording && !over) { base = text.value ? `${text.value.trim()} ` : ''; try { rec.start(); } catch { /* ignore */ } } };
        rec.onerror = () => {};
        try { rec.start(); } catch { /* ignore */ }
      } else {
        err.hidden = false; err.textContent = 'This browser cannot turn speech into text. Your voice is recorded; please type a short version below.';
      }
      recording = true; mic.textContent = 'Stop recording';
    }
    mic.addEventListener('click', () => (recording ? stopRec() : startRec()));
    const tick = setInterval(() => {
      const left = Math.ceil((end - Date.now()) / 1000);
      clock.textContent = mmss(left);
      if (left <= 0) { clearInterval(tick); if (recording) stopRec(); beep(); note.textContent = 'Time is up. Check your words and save.'; }
    }, 500);
    const leave = () => { over = true; clearInterval(tick); if (recording) stopRec(); scr.close(); };
    give.addEventListener('click', leave);
    done.addEventListener('click', async () => {
      if (text.value.trim().length < 15) { err.hidden = false; err.textContent = 'Say or write a little more (at least a sentence).'; return; }
      if (recording) stopRec();
      done.disabled = true;
      const blob = chunks.length ? new Blob(chunks, { type: recorder?.mimeType || 'audio/webm' }) : null;
      const ok = await save({ ...info, transcript: text.value.trim(), explainSec: Math.round((Date.now() - startedAt) / 1000) }, blob, (m) => { err.hidden = false; err.textContent = m; });
      done.disabled = false;
      if (ok) leave();
    });
    text.focus();
  }

  // ---------------------------------------------------------------- saving and showing lessons
  async function save(x, blob, fail) {
    const { status, data } = await session.call('POST', '/api/study', { ...x, date: localDate() });
    if (status !== 201) { fail(data?.errors?.[0]?.message || 'Could not save. Please try again.'); return false; }
    if (blob) await saveAudio(data.session.id, blob);
    window.dispatchEvent(new Event('estiasi-streak'));
    sessions = [data.session, ...sessions];
    result.replaceChildren(h('div', { class: 'study-done' }, h('b', {}, 'Saved'), lessonCard(data.session, true)));
    drawList();
    return true;
  }

  function lessonCard(s, open = false) {
    const body = h('div', { class: 'study-sum', hidden: !open },
      h('ul', {}, s.summary.map((p) => h('li', { 'data-notranslate': '' }, p))),
      s.gaps?.length ? h('div', {}, h('b', {}, 'Not mentioned yet'), h('ul', {}, s.gaps.map((p) => h('li', { 'data-notranslate': '' }, p)))) : null);
    const sumBtn = h('button', { type: 'button', class: 'mini', 'aria-expanded': String(open) }, 'Summary');
    sumBtn.addEventListener('click', () => { body.hidden = !body.hidden; sumBtn.setAttribute('aria-expanded', String(!body.hidden)); });
    const player = h('audio', { controls: true, hidden: true });
    const listen = h('button', { type: 'button', class: 'mini' }, 'Listen');
    const msg = h('small', { class: 'muted', hidden: true });
    listen.addEventListener('click', async () => {
      if (!player.hidden) { player.pause(); player.hidden = true; return; }
      const blob = await loadAudio(s.id);
      if (!blob) { msg.hidden = false; msg.textContent = 'This recording is not on this device. It is saved only where you recorded it.'; return; }
      msg.hidden = true;
      player.src = URL.createObjectURL(blob); player.hidden = false; player.play().catch(() => {});
    });
    const del = h('button', { type: 'button', class: 'mini' }, 'Delete');
    del.addEventListener('click', async () => {
      const r = await session.call('DELETE', `/api/study/${encodeURIComponent(s.id)}`);
      if (r.status !== 200) { showError('Could not delete.'); return; }
      await dropAudio(s.id);
      sessions = sessions.filter((x) => x.id !== s.id);
      drawList();
    });
    return h('div', { class: 'study-lesson' },
      h('div', { class: 'study-lhead' }, h('b', {}, `Lesson ${pad(s.lesson)}`), h('span', { class: 'muted' }, s.subject), h('span', { 'data-notranslate': '' }, s.title)),
      h('div', { class: 'actions' }, sumBtn, listen, del), msg, player, body);
  }

  function drawList() {
    if (!sessions.length) { listEl.replaceChildren(h('p', { class: 'muted' }, 'Your lessons will appear here after your first session.')); return; }
    const days = new Map();
    for (const s of sessions) { if (!days.has(s.day)) days.set(s.day, []); days.get(s.day).push(s); }
    listEl.replaceChildren(...[...days.entries()].map(([day, list]) => h('div', { class: 'study-day' },
      h('h3', {}, `Day ${pad(day)}`, h('small', { class: 'muted' }, ` · ${new Date(`${list[0].date}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`)),
      [...list].sort((a, b) => a.lesson - b.lesson).map((s) => lessonCard(s)))));
  }

  startBtn.addEventListener('click', () => {
    if (busy) return;
    if (!subjectSel.value) { showError('Choose the subject first.'); return; }
    showError(''); result.replaceChildren(); runStudy();
  });

  (async () => {
    const { status, data } = await session.call('GET', '/api/study');
    if (status !== 200) { showError('Could not load your lessons.'); return; }
    subjects = data.subjects; sessions = data.sessions;
    subjectSel.replaceChildren(...subjects.map((s) => h('option', { value: s }, s)));
    drawList();
  })();
  return box;
}
