// In-memory database with the same interface as the MongoDB one. For tests and demos only: data is lost on restart.
export function createMemoryDb() {
  const users = new Map();
  const tasks = [];
  const posts = [];
  const stories = new Map();
  const research = new Map();
  const pdfs = new Map();
  const paperRequests = new Map();
  const pdfPapers = new Map();
  const papers = new Map();
  const paperQuestions = [];
  const attempts = [];
  const progress = new Map(); // `${uid}|${questionId}` -> { questionId, paperId, subject, lesson, status }
  const structured = new Map(); // `${uid}|${paperId}|${number}` -> one student's latest self-marking of a structured/essay question
  let n = 0;
  const copy = (x) => (x ? { ...x } : x);
  return {
    kind: 'memory',
    async getUser(uid) { return copy(users.get(uid)) || null; },
    async saveUser(uid, patch) { users.set(uid, { ...(users.get(uid) || { createdAt: new Date().toISOString() }), ...patch }); },
    async listTasks(uid, from, to) {
      return tasks.filter((t) => t.uid === uid && t.date >= from && t.date <= to).map(({ uid: _u, ...t }) => ({ ...t }))
        .sort((a, b) => (a.date === b.date ? a.seq - b.seq : a.date < b.date ? -1 : 1));
    },
    async countTasksOnDate(uid, date) { return tasks.filter((t) => t.uid === uid && t.date === date).length; },
    async insertTask(uid, task) {
      n += 1;
      const row = { id: `t${n}`, seq: n, uid, ...task };
      tasks.push(row);
      const { uid: _u, ...out } = row;
      return out;
    },
    async updateTask(uid, id, patch) {
      const t = tasks.find((x) => x.uid === uid && x.id === id);
      if (!t) return null;
      Object.assign(t, patch);
      const { uid: _u, ...out } = t;
      return { ...out };
    },
    async deleteTask(uid, id) {
      const i = tasks.findIndex((x) => x.uid === uid && x.id === id);
      if (i < 0) return false;
      tasks.splice(i, 1);
      return true;
    },
    // ---- past papers
    async upsertPaper(paper, questions) {
      papers.set(paper.id, { ...paper });
      for (let i = paperQuestions.length - 1; i >= 0; i -= 1) if (paperQuestions[i].paperId === paper.id) paperQuestions.splice(i, 1);
      questions.forEach((q) => paperQuestions.push({ ...q, id: `${paper.id}-${q.number}`, paperId: paper.id }));
      return { ...paper };
    },
    async listPapers({ subject, year, medium, type } = {}) {
      return [...papers.values()].filter((p) => (!subject || p.subject.toLowerCase() === String(subject).toLowerCase())
        && (!year || p.year === Number(year)) && (!medium || p.medium === medium) && (!type || p.type === type))
        .sort((a, b) => b.year - a.year || a.subject.localeCompare(b.subject)).map(copy);
    },
    async saveProgress(uid, entries, subject) {
      for (const e of entries) {
        const key = `${uid}|${e.questionId}`;
        const old = progress.get(key);
        if (e.correct) progress.set(key, { questionId: e.questionId, paperId: e.paperId, subject, lesson: e.lesson, status: 'correct' });
        else if (!old) progress.set(key, { questionId: e.questionId, paperId: e.paperId, subject, lesson: e.lesson, status: 'wrong' });
      }
    },
    async listProgress(uid) { return [...progress.entries()].filter(([k]) => k.startsWith(`${uid}|`)).map(([, v]) => ({ ...v })); },
    async saveStructuredMark(uid, row) { structured.set(`${uid}|${row.paperId}|${row.number}`, { ...row }); },
    async listStructuredMarks(uid) { return [...structured.entries()].filter(([k]) => k.startsWith(`${uid}|`)).map(([, v]) => ({ ...v })); },
    // Totals per student, for "compared to other students". Numbers only, no names.
    async peerTotals() {
      const by = new Map();
      for (const a of attempts) {
        const x = by.get(a.uid) || { uid: a.uid, total: 0, correct: 0 };
        x.total += a.total || 0; x.correct += a.correct || 0;
        by.set(a.uid, x);
      }
      return [...by.values()];
    },
    async peerLessonProgress(subject) {
      const by = new Map();
      for (const [key, v] of progress.entries()) {
        if (v.subject !== subject) continue;
        const uid = key.slice(0, key.lastIndexOf('|'));
        const k = `${uid}|${v.lesson}`;
        const x = by.get(k) || { uid, lesson: v.lesson, correct: 0, wrong: 0 };
        x[v.status === 'correct' ? 'correct' : 'wrong'] += 1;
        by.set(k, x);
      }
      return [...by.values()];
    },
    async deletePaper(id) {
      const had = papers.delete(id);
      pdfs.delete(`${id}|paper`); pdfs.delete(`${id}|scheme`);
      for (let i = paperQuestions.length - 1; i >= 0; i -= 1) if (paperQuestions[i].paperId === id) paperQuestions.splice(i, 1);
      return had;
    },
    async getPaper(id) { return copy(papers.get(id)) || null; },
    async listQuestions(paperId) { return paperQuestions.filter((q) => q.paperId === paperId).sort((a, b) => a.number - b.number).map(copy); },
    async saveAttempt(uid, attempt) { n += 1; attempts.push({ id: `a${n}`, uid, ...attempt }); return { id: `a${n}` }; },
    async listAttempts(uid) { return attempts.filter((a) => a.uid === uid).slice(-300).map(({ uid: _u, ...a }) => ({ ...a })); },
    async upsertStory(story) { stories.set(story.id, { ...story, addedAt: stories.get(story.id)?.addedAt || new Date().toISOString() }); },
    async listStories() { return [...stories.values()].map(copy); },
    async deleteStory(id) { return stories.delete(id); },
    async listResearchRequests() { return [...users.entries()].filter(([, u]) => u.research?.request?.status === 'waiting').map(([uid, u]) => ({ uid, name: u.profile?.name || '', research: copy(u.research) })); },
    async addPaperRequest(key, meta, uid) { const r = paperRequests.get(key) || { key, ...meta, uids: [] }; if (!r.uids.includes(uid)) r.uids.push(uid); paperRequests.set(key, r); },
    async listPaperRequests() { return [...paperRequests.values()].map((r) => ({ ...r, uids: [...r.uids] })); },
    async upsertPdfPaper(e) { pdfPapers.set(e.id, { ...e, at: new Date().toISOString() }); },
    async listPdfPapers({ subject } = {}) { return [...pdfPapers.values()].filter((e) => !subject || e.subject === subject).map((e) => ({ ...e })); },
    async deletePdfPaper(id) { return pdfPapers.delete(id); },
    async savePaperPdf(paperId, kind, file) { pdfs.set(`${paperId}|${kind}`, { paperId, kind, ...file, at: new Date().toISOString() }); },
    async getPaperPdf(paperId, kind) { const f = pdfs.get(`${paperId}|${kind}`); return f ? { ...f } : null; },
    async listPaperPdfs() { return [...pdfs.values()].map(({ data: _d, ...m }) => ({ ...m })); },
    async deletePaperPdf(paperId, kind) { return pdfs.delete(`${paperId}|${kind}`); },
    async upsertResearch(doc) { research.set(doc.id, { ...doc }); },
    async listResearch() { return [...research.values()].map(copy); },
    async deleteResearch(id) { return research.delete(id); },
    async listPosts() { return posts.map(copy); },
    async removePost(id) { const i = posts.findIndex((p) => p.id === id); if (i < 0) return false; posts.splice(i, 1); return true; },
    async insertPost(post) { n += 1; const row = { id: `p${n}`, ...post }; posts.push(row); return { ...row }; },
  };
}
