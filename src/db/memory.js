// In-memory database with the same interface as the MongoDB one. For tests and demos only: data is lost on restart.
export function createMemoryDb() {
  const users = new Map();
  const tasks = [];
  const posts = [];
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
    async listPosts() { return posts.map(copy); },
    async insertPost(post) { n += 1; const row = { id: `p${n}`, ...post }; posts.push(row); return { ...row }; },
  };
}
