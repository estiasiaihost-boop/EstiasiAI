// MongoDB (Atlas or local) adapter. Needs the official driver: npm install mongodb.
// Every task query is filtered by uid, so one user can never read or change another user's tasks.
export async function createMongoDb({ uri, dbName = 'estiasiai' }) {
  if (!uri) throw new Error('MONGODB_URI is not set');
  const { MongoClient, ObjectId } = await import('mongodb');
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 10000 });
  await client.connect();
  const db = client.db(dbName);
  const users = db.collection('users');
  const tasks = db.collection('tasks');
  const posts = db.collection('posts');
  const stories = db.collection('stories');
  const research = db.collection('research');
  const pdfs = db.collection('paper_pdfs');
  const paperRequests = db.collection('paper_requests');
  const pdfPapers = db.collection('pdf_papers');
  const papers = db.collection('papers');
  const questions = db.collection('questions');
  const attempts = db.collection('attempts');
  const progress = db.collection('question_progress');
  const structured = db.collection('structured_marks');
  await tasks.createIndex({ uid: 1, date: 1 });
  await questions.createIndex({ paperId: 1, number: 1 });
  await attempts.createIndex({ uid: 1, createdAt: -1 });
  await progress.createIndex({ uid: 1, paperId: 1 });
  await progress.createIndex({ subject: 1 });
  await structured.createIndex({ uid: 1 });

  const oid = (id) => (typeof id === 'string' && /^[a-f0-9]{24}$/i.test(id) ? new ObjectId(id) : null);
  const toTask = (d) => d && { id: String(d._id), title: d.title, date: d.date, minutes: d.minutes, start: typeof d.start === 'string' ? d.start : null, category: d.category, onGoal: typeof d.onGoal === 'boolean' ? d.onGoal : null, status: d.status };
  const toPost = (d) => { const { _id, ...rest } = d; return { id: String(_id), ...rest }; };

  return {
    kind: 'mongodb',
    async getUser(uid) {
      return (await users.findOne({ _id: uid })) || null;
    },
    async saveUser(uid, patch) {
      await users.updateOne({ _id: uid }, { $set: patch, $setOnInsert: { createdAt: new Date().toISOString() } }, { upsert: true });
    },
    async listTasks(uid, from, to) {
      const rows = await tasks.find({ uid, date: { $gte: from, $lte: to } }).sort({ date: 1, _id: 1 }).limit(5000).toArray();
      return rows.map(toTask);
    },
    countTasksOnDate: (uid, date) => tasks.countDocuments({ uid, date }),
    async insertTask(uid, task) {
      const r = await tasks.insertOne({ uid, ...task });
      return toTask({ _id: r.insertedId, ...task });
    },
    async updateTask(uid, id, patch) {
      const _id = oid(id);
      if (!_id) return null;
      const r = await tasks.findOneAndUpdate({ _id, uid }, { $set: patch }, { returnDocument: 'after' });
      return toTask(r && r.value !== undefined ? r.value : r); // driver v5 wraps the document in {value}
    },
    async deleteTask(uid, id) {
      const _id = oid(id);
      if (!_id) return false;
      return (await tasks.deleteOne({ _id, uid })).deletedCount === 1;
    },
    // ---- past papers (_id of a paper is its readable id, e.g. biology-2024-english-mcq)
    async upsertPaper(paper, qs) {
      const { id, ...rest } = paper;
      await papers.replaceOne({ _id: id }, rest, { upsert: true });
      await questions.deleteMany({ paperId: id });
      await pdfs.deleteMany({ paperId: id });
      if (qs.length) await questions.insertMany(qs.map((q) => ({ _id: `${id}-${q.number}`, paperId: id, ...q })));
      return paper;
    },
    // _id = uid|questionId. A correct answer overwrites; a wrong one is only written when nothing is stored yet.
    async saveProgress(uid, entries, subject) {
      if (!entries.length) return;
      await progress.bulkWrite(entries.map((e) => {
        const doc = { uid, questionId: e.questionId, paperId: e.paperId, subject, lesson: e.lesson, status: e.correct ? 'correct' : 'wrong', updatedAt: new Date() };
        return e.correct
          ? { updateOne: { filter: { _id: `${uid}|${e.questionId}` }, update: { $set: doc }, upsert: true } }
          : { updateOne: { filter: { _id: `${uid}|${e.questionId}` }, update: { $setOnInsert: doc }, upsert: true } };
      }), { ordered: false });
    },
    async listProgress(uid) {
      return (await progress.find({ uid }).limit(20000).toArray()).map(({ _id, uid: _u, ...x }) => x);
    },
    // One document per student, paper and question: the latest self-marking (_id = uid|paperId|number)
    async saveStructuredMark(uid, row) {
      await structured.replaceOne({ _id: `${uid}|${row.paperId}|${row.number}` }, { uid, ...row }, { upsert: true });
    },
    async listStructuredMarks(uid) {
      return (await structured.find({ uid }).limit(2000).toArray()).map(({ _id, uid: _u, ...x }) => x);
    },
    // Totals per student, for "compared to other students". Numbers only, no names.
    async peerTotals() {
      const rows = await attempts.aggregate([{ $group: { _id: '$uid', total: { $sum: '$total' }, correct: { $sum: '$correct' } } }, { $limit: 20000 }]).toArray();
      return rows.map((r) => ({ uid: r._id, total: r.total, correct: r.correct }));
    },
    async peerLessonProgress(subject) {
      const rows = await progress.aggregate([
        { $match: { subject } },
        { $group: { _id: { uid: '$uid', lesson: '$lesson', status: '$status' }, n: { $sum: 1 } } },
        { $limit: 200000 },
      ]).toArray();
      const by = new Map();
      for (const r of rows) {
        const k = `${r._id.uid}|${r._id.lesson}`;
        const x = by.get(k) || { uid: r._id.uid, lesson: r._id.lesson, correct: 0, wrong: 0 };
        x[r._id.status === 'correct' ? 'correct' : 'wrong'] += r.n;
        by.set(k, x);
      }
      return [...by.values()];
    },
    async deletePaper(id) {
      const r = await papers.deleteOne({ _id: id });
      await questions.deleteMany({ paperId: id });
      return r.deletedCount > 0;
    },
    async listPapers({ subject, year, medium, type } = {}) {
      const f = {};
      if (subject) f.subject = String(subject).slice(0, 40);
      if (year) f.year = Number(year);
      if (medium) f.medium = medium;
      if (type) f.type = type;
      return (await papers.find(f).collation({ locale: 'en', strength: 2 }).sort({ year: -1, subject: 1 }).limit(500).toArray()).map(({ _id, ...p }) => ({ id: _id, ...p }));
    },
    async getPaper(id) {
      const p = await papers.findOne({ _id: id });
      if (!p) return null;
      const { _id, ...rest } = p;
      return { id: _id, ...rest };
    },
    async listQuestions(paperId) {
      return (await questions.find({ paperId }).sort({ number: 1 }).limit(200).toArray()).map(({ _id, ...q }) => ({ id: _id, ...q }));
    },
    async saveAttempt(uid, attempt) {
      const r = await attempts.insertOne({ uid, ...attempt });
      return { id: String(r.insertedId) };
    },
    async listAttempts(uid) {
      return (await attempts.find({ uid }).sort({ createdAt: -1 }).limit(300).toArray()).map(({ _id, uid: _u, ...a }) => ({ id: String(_id), ...a }));
    },
    async listPosts() {
      return (await posts.find({}).limit(500).toArray()).map(toPost);
    },
    async removePost(id) { const k = oid(id); return k ? (await posts.deleteOne({ _id: k })).deletedCount > 0 : false; },
    async insertPost(post) {
      const r = await posts.insertOne({ ...post });
      return { id: String(r.insertedId), ...post };
    },
    async upsertStory(story) {
      const { id, ...rest } = story;
      await stories.updateOne({ _id: id }, { $set: rest, $setOnInsert: { addedAt: new Date().toISOString() } }, { upsert: true });
    },
    async listStories() { return (await stories.find({}).limit(1000).toArray()).map(({ _id, ...r }) => ({ id: String(_id), ...r })); },
    async deleteStory(id) { return (await stories.deleteOne({ _id: id })).deletedCount > 0; },
    async listResearchRequests() { return (await users.find({ 'research.request.status': 'waiting' }).limit(500).toArray()).map((u) => ({ uid: String(u._id), name: u.profile?.name || '', research: u.research })); },
    async addPaperRequest(key, meta, uid) { await paperRequests.updateOne({ _id: key }, { $set: meta, $addToSet: { uids: uid } }, { upsert: true }); },
    async listPaperRequests() { return (await paperRequests.find({}).limit(5000).toArray()).map(({ _id, ...r }) => ({ key: String(_id), ...r, uids: r.uids || [] })); },
    async upsertPdfPaper(e) { const { id, ...rest } = e; await pdfPapers.updateOne({ _id: id }, { $set: { ...rest, at: new Date().toISOString() } }, { upsert: true }); },
    async listPdfPapers({ subject } = {}) { return (await pdfPapers.find(subject ? { subject } : {}).limit(3000).toArray()).map(({ _id, ...r }) => ({ id: String(_id), ...r })); },
    async deletePdfPaper(id) { return (await pdfPapers.deleteOne({ _id: id })).deletedCount > 0; },
    async savePaperPdf(paperId, kind, file) { await pdfs.updateOne({ _id: `${paperId}|${kind}` }, { $set: { paperId, kind, ...file, at: new Date().toISOString() } }, { upsert: true }); },
    async getPaperPdf(paperId, kind) { const f = await pdfs.findOne({ _id: `${paperId}|${kind}` }); return f ? { ...f, data: Buffer.from(f.data.buffer ?? f.data) } : null; },
    async listPaperPdfs() { return (await pdfs.find({}, { projection: { data: 0 } }).limit(5000).toArray()).map(({ _id, ...m }) => m); },
    async deletePaperPdf(paperId, kind) { return (await pdfs.deleteOne({ _id: `${paperId}|${kind}` })).deletedCount > 0; },
    async upsertResearch(doc) { const { id, ...rest } = doc; await research.updateOne({ _id: id }, { $set: rest }, { upsert: true }); },
    async listResearch() { return (await research.find({}).limit(1000).toArray()).map(({ _id, ...r }) => ({ id: String(_id), ...r })); },
    async deleteResearch(id) { return (await research.deleteOne({ _id: id })).deletedCount > 0; },
    close: () => client.close(),
  };
}
