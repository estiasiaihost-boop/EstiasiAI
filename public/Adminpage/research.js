// Helper page: paste one phase of a research topic. Checked first, any Fix locks Add. The token is typed here, never stored.
const $ = (id) => document.getElementById(id);
const out = $('out');
const say = (t, bad = false) => { out.textContent = t; out.className = bad ? 'error' : 'muted'; };
const headers = () => ({ 'Content-Type': 'application/json', 'x-admin-token': $('token').value });
async function call(method, url, body) {
  try {
    const res = await fetch(url, { method, headers: headers(), body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, data: await res.json().catch(() => ({})) };
  } catch { say('Could not reach the server.', true); return null; }
}
const NAMES = ['Artificial Intelligence & Future Technologies', 'Space Science & Cosmology', 'Neuroscience, Psychology & Intelligence', 'Environmental Science & Climate Change', 'Genetics & Biotechnology', 'History, Archaeology & Civilizations', 'Economics, Finance & Entrepreneurship', 'Cybersecurity & Digital Society', 'Advanced Science & Innovation', 'Philosophy, Ethics & Future of Humanity'];
let topics = [];
function fillTopics(list) {
  const sel = $('topic'); const keep = sel.value; sel.replaceChildren();
  for (const t of list) { const o = document.createElement('option'); o.value = t.n; o.textContent = `${t.n}. ${t.en}${topics.length ? ` (${t.count}/52)` : ''}`; sel.append(o); }
  if (keep) sel.value = keep;
}
function showReports(reports) {
  const pv = $('pv'); pv.replaceChildren();
  for (const r of reports || []) {
    const head = document.createElement('li'); head.className = 'rep head'; head.textContent = `Week ${r.n} · ${r.title || '(no name)'}${r.replaces ? ' · Replace' : ' · New'}`; pv.append(head);
    for (const [tag, cls, list] of [['Fix', 'bad', r.errors], ['Check', 'warn', r.warnings], ['OK', 'good', r.good]]) {
      for (const m of list || []) { const li = document.createElement('li'); li.className = `rep ${cls}`; const b = document.createElement('b'); b.textContent = tag; li.append(b, ` ${m}`); pv.append(li); }
    }
  }
}
function drawBoard() {
  const root = $('board'); root.replaceChildren();
  for (const t of topics) {
    const box = document.createElement('div'); box.className = 'cov';
    const h = document.createElement('h3'); h.textContent = `${t.n}. ${t.en} — ${t.count}/52${t.published ? ' · PUBLISHED' : ''}`; box.append(h);
    const grid = document.createElement('div'); grid.className = 'covgrid';
    t.board.forEach((on, i) => {
      const c = document.createElement('span'); c.className = on ? 'on' : ''; c.textContent = String(i + 1); c.title = on ? (t.weeks.find((w) => w.n === i + 1)?.title || '') : 'Missing';
      if (on) c.addEventListener('click', async () => { if (!confirm(`Delete week ${i + 1} of this topic? The topic will be unpublished.`)) return; await call('DELETE', `/api/admin/research/${t.n}-${i + 1}`); refresh(); });
      grid.append(c);
    });
    box.append(grid);
    const p = document.createElement('p'); p.className = 'muted'; p.textContent = t.complete ? 'All 52 weeks are there.' : `Missing: ${t.missing.join(', ')}`; box.append(p);
    const b = document.createElement('button'); b.type = 'button'; b.textContent = t.published ? 'Unpublish' : 'Publish'; b.disabled = !t.published && !t.complete;
    b.addEventListener('click', async () => { const r = await call('POST', '/api/admin/research/publish', { topic: t.n, published: !t.published }); if (r && r.status !== 200) say('Cannot publish yet: all 52 weeks are needed.', true); refresh(); });
    box.append(b); root.append(box);
  }
}
async function refresh() {
  const r = await call('GET', '/api/admin/research');
  if (!r) return;
  if (r.status === 401) return say('Wrong token.', true);
  topics = r.data.topics || []; fillTopics(topics); drawBoard(); loadRequests();
}
async function loadRequests() {
  const r = await call('GET', '/api/admin/research/requests');
  const ul = $('reqs'); ul.replaceChildren();
  if (!r || r.status !== 200) return;
  for (const q of r.data.requests || []) {
    const li = document.createElement('li');
    const label = document.createElement('span'); label.textContent = `${q.name || q.uid} · topic ${q.topic} · ${q.days} days done · "${q.reason}"`;
    const ok = document.createElement('button'); ok.type = 'button'; ok.textContent = 'Approve';
    const no = document.createElement('button'); no.type = 'button'; no.textContent = 'Reject';
    for (const [b, approve] of [[ok, true], [no, false]]) b.addEventListener('click', async () => { await call('POST', '/api/admin/research/decide', { uid: q.uid, approve }); loadRequests(); });
    li.append(label, ok, no); ul.append(li);
  }
  if (!(r.data.requests || []).length) { const li = document.createElement('li'); li.textContent = 'No requests waiting.'; ul.append(li); }
}
let checkedKey = '';
const keyNow = () => `${$('topic').value}|${$('text').value}`;
$('text').addEventListener('input', () => { $('add').disabled = true; });
$('topic').addEventListener('change', () => { $('add').disabled = true; });
$('preview').addEventListener('click', async () => {
  if (!$('text').value.trim()) return say('Paste the weeks first.', true);
  say('Reading...');
  const r = await call('POST', '/api/admin/research', { topic: $('topic').value, text: $('text').value, dryRun: true });
  if (!r) return;
  if (r.status === 401) return say('Wrong token.', true);
  showReports(r.data.reports);
  const errs = (r.data.errors || []).join(' ');
  $('add').disabled = !r.data.ok; checkedKey = r.data.ok ? keyNow() : '';
  say(r.data.ok ? `${r.data.reports.length} week(s) look good. Press Add weeks.` : errs || 'Nothing found.', !r.data.ok);
});
$('add').addEventListener('click', async () => {
  if (checkedKey !== keyNow()) { $('add').disabled = true; return say('Press Check first.', true); }
  say('Saving...');
  const r = await call('POST', '/api/admin/research', { topic: $('topic').value, text: $('text').value });
  if (!r) return;
  if (r.status === 401) return say('Wrong token.', true);
  showReports(r.data.reports);
  if (!(r.data.added || []).length) return say((r.data.errors || []).join(' ') || 'Nothing was added.', true);
  say(`Saved week ${r.data.added.join(', ')}.`);
  $('text').value = ''; $('add').disabled = true; refresh();
});
$('refresh').addEventListener('click', refresh);
fillTopics(NAMES.map((en, i) => ({ n: i + 1, en, count: 0 }))); // the list shows at once; the counts arrive after Refresh
