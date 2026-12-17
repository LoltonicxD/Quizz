// Stockage simple dans un fichier JSON (aucune base de données à installer).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const { DEFAULT_DATA_DIR } = require('./runtime');
const DATA_DIR = process.env.DATA_DIR || DEFAULT_DATA_DIR;
const DB_FILE = path.join(DATA_DIR, 'db.json');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');

fs.mkdirSync(UPLOAD_DIR, { recursive: true });

let db = { users: [], quizzes: [] };
if (fs.existsSync(DB_FILE)) {
  db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  db.users ||= [];
  db.quizzes ||= [];
}

let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, 50);
}
function flush() {
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, DB_FILE);
}
process.on('exit', () => { clearTimeout(saveTimer); flush(); });

const id = () => crypto.randomBytes(8).toString('hex');

function getSecret() {
  const file = path.join(DATA_DIR, 'secret');
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  if (!fs.existsSync(file)) fs.writeFileSync(file, crypto.randomBytes(32).toString('hex'));
  return fs.readFileSync(file, 'utf8').trim();
}

module.exports = {
  DATA_DIR,
  UPLOAD_DIR,
  getSecret,
  users: {
    byEmail: (email) => db.users.find((u) => u.email === email),
    byId: (uid) => db.users.find((u) => u.id === uid),
    update(uid, data) {
      const user = db.users.find((u) => u.id === uid);
      if (!user) return null;
      Object.assign(user, data);
      save();
      return user;
    },
    create(data) {
      const user = { id: id(), createdAt: Date.now(), ...data };
      db.users.push(user);
      save();
      return user;
    },
  },
  quizzes: {
    listByOwner: (ownerId) =>
      db.quizzes.filter((q) => q.ownerId === ownerId).sort((a, b) => b.updatedAt - a.updatedAt),
    get: (qid) => db.quizzes.find((q) => q.id === qid),
    create(ownerId, data) {
      const now = Date.now();
      const quiz = { id: id(), ownerId, createdAt: now, updatedAt: now, ...data };
      db.quizzes.push(quiz);
      save();
      return quiz;
    },
    update(qid, data) {
      const quiz = db.quizzes.find((q) => q.id === qid);
      if (!quiz) return null;
      Object.assign(quiz, data, { updatedAt: Date.now() });
      save();
      return quiz;
    },
    remove(qid) {
      db.quizzes = db.quizzes.filter((q) => q.id !== qid);
      save();
    },
  },
};
