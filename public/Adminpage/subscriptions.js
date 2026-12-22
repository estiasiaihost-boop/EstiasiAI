// Helper page: look up a student and add paid days. The token is typed here, sent in a header, never stored.
const $ = (id) => document.getElementById(id);
const out = $('out');
const say = (t, bad = false) => { out.textContent = t; out.className = bad ? 'error' : 'muted'; };
const headers = () => ({ 'Content-Type': 'application/json', 'x-admin-token': $('token').value });
const describe = (d) => {
  const when = d.paidUntil ? ` Paid until ${new Date(d.paidUntil).toLocaleDateString()}.` : '';
  const who = d.name ? `${d.name} (${d.uid})` : d.uid;
  return `${who}: ${d.state}, ${d.daysLeft} day(s) left.${when}`;
};
async function call(method, url, body) {
  try {
    const res = await fetch(url, { method, headers: headers(), body: body ? JSON.stringify(body) : undefined });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) { say('Wrong token.', true); return null; }
    if (res.status === 404) { say('No student with that ID.', true); return null; }
    if (!res.ok) { say('That did not work. Check the ID.', true); return null; }
    return data;
  } catch { say('Could not reach the server.', true); return null; }
}
$('look').addEventListener('click', async () => {
  const uid = $('uid').value.trim();
  if (!uid) return say('Enter the student ID.', true);
  const d = await call('GET', `/api/admin/subscription?uid=${encodeURIComponent(uid)}`);
  if (d) say(describe(d));
});
$('grant').addEventListener('click', async () => {
  const uid = $('uid').value.trim();
  if (!uid) return say('Enter the student ID.', true);
  const days = Number($('days').value) || 30;
  const d = await call('POST', '/api/admin/subscription', { uid, days });
  if (d) say(`Done. ${describe({ ...d, uid })}`);
});
