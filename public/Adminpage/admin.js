import { prepare, prepareStructured } from '/Adminpage/merge.js';
import { inspectPaper } from '/Adminpage/paperrules.js';
// Owner-only upload page. The token is typed here, sent once in a header, and never stored.
const out = document.getElementById('out');
const say = (text, bad = false) => { out.textContent = text; out.className = bad ? 'error' : 'muted'; };
const notesBox = document.getElementById('notes');
const reportBox = document.getElementById('report');
// The inspection report: red = locks the upload, amber = can be uploaded, green = checked and fine.
function showReport(rep) {
  if (!reportBox) return;
  if (!rep) { reportBox.replaceChildren(); return; }
  const rows = [...rep.errors.map((t) => ['bad', 'Fix', t]), ...rep.warnings.map((t) => ['warn', 'Check', t]), ...rep.good.map((t) => ['good', 'OK', t])];
  reportBox.replaceChildren(...rows.map(([cls, tag, t]) => { const li = document.createElement('li'); li.className = `rep ${cls}`; const b = document.createElement('b'); b.textContent = tag; li.append(b, ' ', t); return li; }));
}
const showNotes = (items) => { if (!notesBox) return; notesBox.replaceChildren(...items.map((t) => { const li = document.createElement('li'); li.textContent = t; return li; })); };
// Merge the pasted parts with the answer key. Returns the clean paper or null (and says why).
function build() {
  const text = document.getElementById('json').value;
  const r = prepareStructured(text) || prepare(text, document.getElementById('key')?.value || ''); // a Paper II (structured/essay) paper or an MCQ paper
  showNotes(r.notes);
  if (r.errors.length) { say(r.errors.join(' '), true); showReport(null); return null; }
  // The inspection: any problem locks the upload.
  const rep = inspectPaper(r.paper);
  showReport(rep);
  if (rep.errors.length) { say(`Locked: ${rep.errors.length} problem${rep.errors.length === 1 ? '' : 's'} to fix. Fix the JSON, then press Check again.`, true); return null; }
  return { ...r.paper, strict: true };
}
document.getElementById('check')?.addEventListener('click', () => {
  const paper = build();
  if (!paper) return;
  document.getElementById('json').value = JSON.stringify(paper, null, 1);
  const keyBox = document.getElementById('key'); if (keyBox) keyBox.value = '';
  say(`Checked: ${paper.questions.length} questions${paper.type === 'structured' ? ' (Paper II)' : ''}. Read the report below, then press Upload.`);
});
document.getElementById('send').addEventListener('click', async () => {
  const body = build();
  if (!body) return;
  say('Uploading...');
  try {
    const res = await fetch('/api/admin/papers', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-admin-token': document.getElementById('token').value }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) return say('Wrong admin token.', true);
    if (res.status === 413) return say('That paper is too large.', true);
    if (!res.ok) return say((data.errors || [{ message: 'Upload failed.' }]).map((e) => e.message).join(' '), true);
    say(`Saved: ${data.paper.id} (${data.paper.questionCount} questions, ${data.paper.lessons.length} lessons).`);
  } catch { say('Could not reach the server.', true); }
});

// ---- list and delete uploaded papers
const list = document.getElementById('list');
const token = () => document.getElementById('token').value;
async function loadList() {
  list.replaceChildren();
  const res = await fetch('/api/admin/papers', { headers: { 'x-admin-token': token() } }).catch(() => null);
  if (!res) return say('Could not reach the server.', true);
  if (res.status === 401) return say('Wrong admin token.', true);
  const data = await res.json().catch(() => ({}));
  if (!data.papers?.length) { const li = document.createElement('li'); li.textContent = 'No papers uploaded.'; list.append(li); return; }
  for (const p of data.papers) {
    const li = document.createElement('li');
    const label = document.createElement('span');
    label.textContent = `${p.subject} ${p.year} ${p.medium} ${p.type === 'structured' ? 'Paper II' : 'MCQ'} (${p.questionCount} questions) `;
    const btn = document.createElement('button');
    btn.type = 'button'; btn.textContent = 'Delete';
    let sure = false;
    btn.addEventListener('click', async () => {
      if (!sure) { sure = true; btn.textContent = 'Press again to delete'; return; }
      const r = await fetch(`/api/admin/papers/${encodeURIComponent(p.id)}`, { method: 'DELETE', headers: { 'x-admin-token': token() } }).catch(() => null);
      if (r?.ok) { say(`Deleted ${p.id}.`); loadList(); } else say('Delete failed.', true);
    });
    li.append(label, btn); list.append(li);
  }
}
document.getElementById('refresh').addEventListener('click', loadList);
