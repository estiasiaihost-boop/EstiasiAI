// Owner-only upload page. The token is typed here, sent once in a header, and never stored.
const out = document.getElementById('out');
const say = (text, bad = false) => { out.textContent = text; out.className = bad ? 'error' : 'muted'; };
document.getElementById('send').addEventListener('click', async () => {
  let body;
  try { body = JSON.parse(document.getElementById('json').value); } catch { return say('That is not valid JSON. Check for a missing comma or quote.', true); }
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
    label.textContent = `${p.subject} ${p.year} ${p.medium} (${p.questionCount} questions) `;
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
