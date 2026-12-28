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
// ---- original PDFs (paper and marking scheme)
const MAX_PDF = 8 * 1024 * 1024;
const fileOf = (id) => document.getElementById(id)?.files?.[0] || null;
const toBase64 = (file) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result).split(',')[1] || '');
  r.onerror = () => reject(new Error('read'));
  r.readAsDataURL(file);
});
const mb = (n) => `${(n / 1024 / 1024).toFixed(1)} MB`;
// Problems with the chosen PDFs, before anything is sent.
function pdfProblems() {
  const bad = [];
  for (const [id, label] of [['pdfPaper', 'Original paper'], ['pdfScheme', 'Marking scheme']]) {
    const f = fileOf(id);
    if (!f) continue;
    if (!/\.pdf$/i.test(f.name) && f.type !== 'application/pdf') bad.push(`${label}: choose a PDF file.`);
    else if (f.size > MAX_PDF) bad.push(`${label}: ${mb(f.size)} is too big (limit ${mb(MAX_PDF)}). Compress the PDF.`);
    else if (!f.size) bad.push(`${label}: the file is empty.`);
  }
  return bad;
}
async function sendPdf(paperId, kind, file) {
  const r = await fetch(`/api/admin/papers/${encodeURIComponent(paperId)}/pdf`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-admin-token': token() }, body: JSON.stringify({ kind, name: file.name, data: await toBase64(file) }) }).catch(() => null);
  const d = await r?.json().catch(() => ({}));
  return r?.ok ? '' : (d?.errors?.[0]?.message || (r?.status === 413 ? 'The PDF is too big.' : 'The PDF upload failed.'));
}
document.getElementById('openPdfs')?.addEventListener('click', () => {
  const files = [fileOf('pdfPaper'), fileOf('pdfScheme')].filter(Boolean);
  if (!files.length) return say('Choose the PDF files first.', true);
  for (const f of files) window.open(URL.createObjectURL(f), '_blank');
});
document.getElementById('send').addEventListener('click', async () => {
  const body = build();
  if (!body) return;
  const wantPdf = [fileOf('pdfPaper'), fileOf('pdfScheme')].some(Boolean);
  const pdfBad = pdfProblems();
  if (pdfBad.length) return say(pdfBad.join(' '), true);
  if (wantPdf && !document.getElementById('compared')?.checked) return say('Open the PDFs, compare them with the JSON and the answer key, then tick "I compared the PDFs".', true);
  say('Uploading...');
  try {
    const res = await fetch('/api/admin/papers', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-admin-token': document.getElementById('token').value }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) return say('Wrong admin token.', true);
    if (res.status === 413) return say('That paper is too large.', true);
    if (!res.ok) return say((data.errors || [{ message: 'Upload failed.' }]).map((e) => e.message).join(' '), true);
    let pdfNote = '';
    for (const [id, kind, label] of [['pdfPaper', 'paper', 'Paper PDF'], ['pdfScheme', 'scheme', 'Marking PDF']]) {
      const f = fileOf(id);
      if (!f) continue;
      say(`Saved the paper. Uploading ${label}...`);
      const bad = await sendPdf(data.paper.id, kind, f);
      pdfNote += bad ? ` ${label} FAILED: ${bad}` : ` ${label} saved.`;
    }
    say(`Saved: ${data.paper.id} (${data.paper.questionCount} questions, ${data.paper.lessons.length} lessons).${pdfNote}`, /FAILED/.test(pdfNote));
    if (!/FAILED/.test(pdfNote)) { for (const id of ['pdfPaper', 'pdfScheme']) { const e = document.getElementById(id); if (e) e.value = ''; } const c = document.getElementById('compared'); if (c) c.checked = false; }
    loadList();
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
    li.append(label);
    for (const [kind, text] of [['paper', 'Paper PDF'], ['scheme', 'Marking PDF']]) {
      const has = p.pdfs?.[kind];
      const pick = document.createElement('input'); pick.type = 'file'; pick.accept = 'application/pdf,.pdf'; pick.hidden = true;
      const b = document.createElement('button'); b.type = 'button'; b.textContent = has ? `${text} \u2713 (replace)` : `Add ${text}`;
      b.addEventListener('click', () => pick.click());
      pick.addEventListener('change', async () => {
        const f = pick.files[0]; if (!f) return;
        if (f.size > MAX_PDF) return say(`${text}: ${mb(f.size)} is too big (limit ${mb(MAX_PDF)}).`, true);
        say(`Uploading ${text}...`);
        const bad = await sendPdf(p.id, kind, f);
        say(bad ? `${text} FAILED: ${bad}` : `${text} saved for ${p.id}.`, !!bad); loadList();
      });
      li.append(' ', b, pick);
    }
    li.append(' ', btn); list.append(li);
  }
}
document.getElementById('refresh').addEventListener('click', loadList);

// Papers that students asked for, most wanted first.
async function loadAsked() {
  const ul = document.getElementById('asked'); if (!ul) return;
  const r = await fetch('/api/admin/paper-requests', { headers: { 'x-admin-token': token() } }).catch(() => null);
  ul.replaceChildren();
  if (!r || !r.ok) return;
  const d = await r.json().catch(() => ({}));
  for (const q of d.requests || []) { const li = document.createElement('li'); li.textContent = `${q.count} student${q.count > 1 ? 's' : ''} \u00b7 ${q.subject} ${q.year} ${q.kind === 'mcq' ? 'MCQ' : 'Paper II'} (${q.medium})`; ul.append(li); }
  if (!(d.requests || []).length) { const li = document.createElement('li'); li.textContent = 'No requests yet.'; ul.append(li); }
}
document.getElementById('refresh')?.addEventListener('click', loadAsked);

// PDF-only papers: links to PDFs kept in the R2 bucket (no questions, no JSON).
const pdSubjects = ['Biology', 'Physics', 'Chemistry', 'Combined Maths', 'SFT', 'ET', 'ICT', 'Accounting', 'Business Studies', 'Economics'];
const pdSel = document.getElementById('pdSubject');
if (pdSel) for (const sName of pdSubjects) { const o = document.createElement('option'); o.textContent = sName; o.value = sName; pdSel.append(o); }
const pdOut = document.getElementById('pdOut');
const pdSay = (t, bad = false) => { if (pdOut) { pdOut.textContent = t; pdOut.className = bad ? 'error' : 'muted'; } };
async function loadPdfPapers() {
  const ul = document.getElementById('pdList'); if (!ul) return;
  const r = await fetch('/api/admin/pdf-papers', { headers: { 'x-admin-token': token() } }).catch(() => null);
  ul.replaceChildren();
  if (!r || !r.ok) { pdSay('Could not load. Check the token.', true); return; }
  const d = await r.json().catch(() => ({}));
  for (const e of d.papers || []) {
    const li = document.createElement('li');
    li.textContent = `${e.subject} ${e.year} ${e.medium} ${e.kind === 'mcq' ? 'MCQ' : 'Paper II'} \u00b7 ${e.paperUrl ? 'paper' : ''}${e.paperUrl && e.schemeUrl ? ' + ' : ''}${e.schemeUrl ? 'marking' : ''} `;
    const del = document.createElement('button'); del.type = 'button'; del.textContent = 'Delete';
    del.addEventListener('click', async () => {
      if (!window.confirm('Remove this PDF-only paper?')) return;
      await fetch(`/api/admin/pdf-papers/${encodeURIComponent(e.id)}`, { method: 'DELETE', headers: { 'x-admin-token': token() } }).catch(() => null);
      loadPdfPapers();
    });
    li.append(del); ul.append(li);
  }
  if (!(d.papers || []).length) { const li = document.createElement('li'); li.textContent = 'No PDF-only papers yet.'; ul.append(li); }
}
document.getElementById('pdRefresh')?.addEventListener('click', loadPdfPapers);
document.getElementById('pdSave')?.addEventListener('click', async () => {
  const body = { subject: pdSel.value, year: Number(document.getElementById('pdYear').value), medium: document.getElementById('pdMedium').value, kind: document.getElementById('pdKind').value, paperUrl: document.getElementById('pdPaper').value.trim(), schemeUrl: document.getElementById('pdScheme').value.trim() };
  const r = await fetch('/api/admin/pdf-papers', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-admin-token': token() }, body: JSON.stringify(body) }).catch(() => null);
  const d = r ? await r.json().catch(() => ({})) : {};
  if (r && r.ok) { pdSay('Saved.'); document.getElementById('pdPaper').value = ''; document.getElementById('pdScheme').value = ''; loadPdfPapers(); } else pdSay(d.errors?.map((e) => e.message).join(' ') || 'Could not save. Check the token and the links.', true);
});
