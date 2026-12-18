// Helper page: paste stories, they are saved in the database. The token is typed here, sent in a header, never stored.
const $ = (id) => document.getElementById(id);
const out = $('out');
const say = (t, bad = false) => { out.textContent = t; out.className = bad ? 'error' : 'muted'; };
const headers = () => ({ 'Content-Type': 'application/json', 'x-admin-token': $('token').value });
async function call(method, url, body) {
  try {
    const res = await fetch(url, { method, headers: headers(), body: body ? JSON.stringify(body) : undefined });
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data };
  } catch { say('Could not reach the server.', true); return null; }
}
// 6-section inspection report: one block per story, a row per finding (Fix = locked, Check = warning, OK).
function showReports(reports) {
  const pv = $('pv'); pv.replaceChildren();
  for (const r of reports || []) {
    const head = document.createElement('li'); head.className = 'rep head'; head.textContent = `${r.lang.toUpperCase()} · ${r.n ? `${r.n}. ` : ''}${r.title || '(no name)'}`; pv.append(head);
    for (const [tag, cls, list] of [['Fix', 'bad', r.errors], ['Check', 'warn', r.warnings], ['OK', 'good', r.good]]) {
      for (const m of list || []) { const li = document.createElement('li'); li.className = `rep ${cls}`; const b = document.createElement('b'); b.textContent = tag; li.append(b, ` ${m}`); pv.append(li); }
    }
  }
}
async function refresh() {
  const r = await call('GET', '/api/admin/stories');
  if (!r) return;
  if (r.status === 401) return say('Wrong token.', true);
  const list = $('list'); list.replaceChildren();
  for (const s of r.data.stories || []) {
    const li = document.createElement('li');
    const label = document.createElement('span'); label.textContent = `${s.lang.toUpperCase()} · ${s.book || '?'} · ${s.n ? `${s.n}. ` : ''}${s.title}`;
    const del = document.createElement('button'); del.type = 'button'; del.textContent = 'Delete';
    del.addEventListener('click', async () => { if (!confirm('Delete this story?')) return; await call('DELETE', `/api/admin/stories/${encodeURIComponent(s.id)}`); refresh(); });
    li.append(label, del); list.append(li);
  }
  if (!(r.data.stories || []).length) say('No stories saved yet.');
}
$('add').addEventListener('click', async () => {
  if (!$('text').value.trim()) return say('Paste the stories first.', true);
  say('Saving...');
  const r = await call('POST', '/api/admin/stories', { lang: $('lang').value, book: $('book').value, text: $('text').value });
  if (!r) return;
  if (r.status === 401) return say('Wrong token.', true);
  if (r.data.reports) showReports(r.data.reports);
  const added = r.data.added || [];
  const problems = (r.data.errors || []).join(' ');
  if (!added.length) return say(problems || 'Nothing was added.', true);
  say(`Added ${added.length} stor${added.length === 1 ? 'y' : 'ies'}: ${added.join(', ')}.${problems ? ` Skipped: ${problems}` : ''}`);
  $('text').value = '';
  refresh();
});
$('refresh').addEventListener('click', refresh);

// Preview: show what was read (language, title, size) and any warning, without saving.
$('preview').addEventListener('click', async () => {
  const pv = $('pv'); pv.replaceChildren();
  if (!$('text').value.trim()) return say('Paste the stories first.', true);
  say('Reading...');
  const r = await call('POST', '/api/admin/stories', { lang: $('lang').value, book: $('book').value, text: $('text').value, dryRun: true });
  if (!r) return;
  if (r.status === 401) return say('Wrong token.', true);
  if (r.data.reports) { showReports(r.data.reports); const errs6 = (r.data.errors || []).join(' '); return say(errs6 || 'All 6 sections found. Read the report, then press Add stories.', !!errs6); }
  for (const p of r.data.preview || []) {
    const li = document.createElement('li');
    li.textContent = `${p.lang.toUpperCase()} · ${p.n ? `${p.n}. ` : ''}${p.title} · ${p.lines} lines${p.warnings.length ? ` · WARNING: ${p.warnings.join(', ')}` : ' · looks good'}`;
    pv.append(li);
  }
  const errs = (r.data.errors || []).join(' ');
  say(r.data.preview?.length ? `Read ${r.data.preview.length} stor${r.data.preview.length === 1 ? 'y' : 'ies'}. Nothing is saved yet. ${errs}`.trim() : errs || 'Could not read any story.', !r.data.preview?.length || !!errs);
});
