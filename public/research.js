// Research programme (student page): choose ONE topic per account, then 7 days a week, 30 minutes a day.
// The text of every week comes from the server as text nodes only. Free for everyone.
import { h } from './dom.js';
import { loader } from './loader.js';

const STATE = { live: '', preview: 'Preview', soon: 'Coming soon' };

export function renderResearch(root, { session }) {
  let alive = true;
  const box = h('section', { class: 'card wide res' });
  root.replaceChildren(box);
  let data = null; let weekNo = null; let weekData = null; let dayNo = 1; let msg = '';

  async function load() {
    box.replaceChildren(loader());
    const r = await session.call('GET', '/api/research');
    if (!alive) return;
    if (r.status !== 200) { box.replaceChildren(h('p', { class: 'error' }, 'Could not load. Please try again.')); return; }
    data = r.data;
    if (data.mine) {
      const done = new Set(data.mine.done);
      const next = data.mine.weeks.find((w) => [1, 2, 3, 4, 5, 6, 7].some((d) => !done.has(`${w}-${d}`)));
      weekNo = weekNo && data.mine.weeks.includes(weekNo) ? weekNo : (next ?? data.mine.weeks[0] ?? null);
      if (weekNo) await loadWeek(weekNo, !next || next !== weekNo ? null : [1, 2, 3, 4, 5, 6, 7].find((d) => !done.has(`${weekNo}-${d}`)));
    }
    draw();
  }
  async function loadWeek(n, firstOpenDay) {
    weekNo = n;
    const r = await session.call('GET', `/api/research/week/${n}`);
    weekData = r.status === 200 ? r.data.week : null;
    if (firstOpenDay) dayNo = firstOpenDay;
  }

  function pick() {
    return [h('h1', {}, 'Research'),
      h('p', { class: 'muted' }, 'Pick one big topic and work on it 30 minutes a day, 7 days a week. It is free. One account can follow one research at a time, so choose the one you love.'),
      msg ? h('p', { class: 'error' }, msg) : null,
      h('div', { class: 'res-topics' }, data.topics.map((t) => h('div', { class: 'res-topic' },
        h('h3', {}, t.en), h('p', { class: 'muted' }, t.si),
        h('p', { class: 'muted' }, t.count ? `${t.count} of 52 weeks ready` : 'No weeks yet'),
        t.state === 'soon' ? h('span', { class: 'chip' }, STATE.soon) : h('button', { type: 'button', class: 'primary', onclick: async () => {
          if (!confirm(`Start "${t.en}"? You can follow only one research. Changing later needs a request that the admin approves.`)) return;
          const r = await session.call('POST', '/api/research/choose', { topic: t.n });
          msg = r.status === 200 ? '' : 'Could not start this topic.'; load();
        } }, t.state === 'preview' ? 'Start (preview)' : 'Start'))))];
  }

  function mine() {
    const t = data.topics.find((x) => x.n === data.mine.topic);
    const done = new Set(data.mine.done);
    const total = data.mine.weeks.length * 7;
    const count = data.mine.done.filter((k) => data.mine.weeks.includes(Number(k.split('-')[0]))).length;
    const out = [h('h1', {}, t.en), h('p', { class: 'muted' }, t.si),
      h('p', { class: 'muted' }, `${count} of ${total || 0} days done (${t.count} of 52 weeks ready)`),
      h('div', { class: 'res-bar' }, h('i', { style: `width:${total ? Math.round((count / total) * 100) : 0}%` }))];
    if (!data.mine.weeks.length) { out.push(h('p', {}, 'The weeks for this topic are not ready yet. Please come back soon.')); }
    else {
      out.push(h('div', { class: 'res-weeks', role: 'tablist' }, data.mine.weeks.map((n) => {
        const all = [1, 2, 3, 4, 5, 6, 7].every((d) => done.has(`${n}-${d}`));
        return h('button', { type: 'button', role: 'tab', class: `mini${n === weekNo ? ' on' : ''}`, 'aria-selected': String(n === weekNo), onclick: async () => { await loadWeek(n, 1); draw(); } }, `${all ? '\u2713 ' : ''}Week ${n}`);
      })));
      if (weekData) out.push(h('div', { 'data-notranslate': '' }, ...weekView(done)));
    }
    out.push(requestView());
    return out;
  }

  function weekView(done) {
    const w = weekData; const d = w.days.find((x) => x.n === dayNo) || w.days[0];
    const isDone = done.has(`${w.n}-${d.n}`);
    const list = [h('h2', {}, `Week ${w.n} \u2013 ${w.title}`), h('p', {}, w.goal), h('p', { class: 'res-q' }, h('b', {}, 'Main question: '), w.question),
      h('div', { class: 'res-days', role: 'tablist' }, w.days.map((x) => h('button', { type: 'button', role: 'tab', class: `mini${x.n === d.n ? ' on' : ''}`, 'aria-selected': String(x.n === d.n), onclick: () => { dayNo = x.n; draw(); } }, `${done.has(`${w.n}-${x.n}`) ? '\u2713 ' : ''}Day ${x.n}`))),
      h('div', { class: 'res-day' }, h('h3', {}, `Day ${d.n} \u2013 ${d.title}`), h('p', { class: 'muted' }, '30 minutes'),
        d.parts.map((p) => h('div', { class: 'res-part' }, h('h4', {}, `${p.minutes} min${p.label ? ` \u2013 ${p.label}` : ''}`), p.items.length ? h('ul', {}, p.items.map((i) => h('li', {}, i))) : null)),
        d.output.length ? h('div', { class: 'res-out' }, h('b', {}, 'Output today'), d.output.map((o) => h('p', {}, o))) : null,
        h('div', { class: 'actions' }, h('button', { type: 'button', class: isDone ? '' : 'primary', onclick: async () => {
          await session.call('POST', '/api/research/done', { week: w.n, day: d.n, done: !isDone });
          if (!isDone && d.n < 7) dayNo = d.n + 1;
          load();
        } }, isDone ? 'Undo done' : 'Done for today')))];
    if (d.n === 7) list.push(h('div', { class: 'res-day' }, h('h3', {}, 'Final hand-in'), h('ul', {}, w.handIn.map((i) => h('li', {}, i))), h('p', {}, h('b', {}, 'Skill you gain: '), w.skill)));
    return list;
  }

  function requestView() {
    const r = data.mine.request;
    if (r?.status === 'waiting') return h('p', { class: 'muted' }, 'Your request to change the research is waiting for the admin.');
    const reason = h('textarea', { rows: 3, maxlength: '500', placeholder: 'Why do you want to change? (at least 10 letters)' });
    const note = h('p', { class: 'muted' });
    return h('details', { class: 'res-change' }, h('summary', {}, 'Change my research'),
      h('p', { class: 'muted' }, 'You can follow only one research. Send a request. After the admin approves, you can pick another one. Your progress here is kept.'),
      reason, note, h('button', { type: 'button', onclick: async () => {
        const x = await session.call('POST', '/api/research/request', { reason: reason.value });
        if (x.status === 200) load(); else note.textContent = 'Please write at least 10 letters.';
      } }, 'Send request'));
  }

  function draw() { box.replaceChildren(...(data.mine ? mine() : pick())); }
  load();
  return () => { alive = false; };
}
