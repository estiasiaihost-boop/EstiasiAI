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
