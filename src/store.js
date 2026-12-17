// Stockage simple dans un fichier JSON (aucune base de données à installer).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const { DEFAULT_DATA_DIR, legacyDirs } = require('./runtime');
const DATA_DIR = path.resolve(process.env.DATA_DIR || DEFAULT_DATA_DIR);
const DB_FILE = path.join(DATA_DIR, 'db.json');
const BACKUP_FILE = path.join(DATA_DIR, 'db.backup.json');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');

fs.mkdirSync(UPLOAD_DIR, { recursive: true });

function readJson(file) {
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (data && Array.isArray(data.users) && Array.isArray(data.quizzes)) return data;
  } catch {
    // fichier absent ou abîmé
  }
  return null;
}

/** Charge la base ; si le fichier principal est abîmé, repart de la sauvegarde au lieu de tout perdre. */
function load() {
  const main = readJson(DB_FILE);
  if (main) return main;
  if (fs.existsSync(DB_FILE)) {
    const broken = path.join(DATA_DIR, `db.abime-${Date.now()}.json`);
    try { fs.copyFileSync(DB_FILE, broken); } catch {}
    console.error(`⚠️  ${DB_FILE} est illisible (copie gardée dans ${broken}).`);
  }
  for (const file of [DB_FILE + '.tmp', BACKUP_FILE]) {
    const data = readJson(file);
    if (data) {
      console.error(`   Données récupérées depuis ${file}.`);
      return data;
    }
  }
  return { users: [], quizzes: [] };
}

let db = load();

const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** Écrit la base sur le disque. Sous Windows, un antivirus peut bloquer un instant le fichier : on réessaie. */
function flush() {
  const json = JSON.stringify(db, null, 2);
  const tmp = DB_FILE + '.tmp';
  try {
    fs.writeFileSync(tmp, json);
    if (fs.existsSync(DB_FILE)) {
      try { fs.copyFileSync(DB_FILE, BACKUP_FILE); } catch {}
    }
    for (let attempt = 0; ; attempt++) {
      try {
        fs.renameSync(tmp, DB_FILE);
        return true;
      } catch (err) {
        if (attempt >= 5 || !['EPERM', 'EBUSY', 'EACCES'].includes(err.code)) throw err;
        pause(50 * (attempt + 1));
      }
    }
  } catch (err) {
    try {
      fs.writeFileSync(DB_FILE, json); // dernier recours : écriture directe
      return true;
    } catch {
      console.error('❌ Impossible d’enregistrer les données :', err.message);
      return false;
    }
  }
}

let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, 30);
}

function flushNow() {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
    flush();
  }
}
process.on('exit', flushNow);

/** Récupère les comptes et quiz d'anciens dossiers « eclair-data » (versions précédentes de l'exe). */
function importLegacy() {
  const imported = [];
  for (const dir of legacyDirs()) {
    if (path.resolve(dir) === DATA_DIR) continue;
    const marker = path.join(dir, 'DEPLACE.txt');
    const old = readJson(path.join(dir, 'db.json'));
    if (!old || fs.existsSync(marker)) continue;
    const idMap = new Map(); // ancien id de compte -> id ici
    for (const u of old.users) {
      const same = db.users.find((x) => x.id === u.id) || db.users.find((x) => x.email === u.email);
      if (same) idMap.set(u.id, same.id);
      else {
        db.users.push(u);
        idMap.set(u.id, u.id);
      }
    }
    for (const q of old.quizzes) {
      if (db.quizzes.some((x) => x.id === q.id)) continue;
      db.quizzes.push({ ...q, ownerId: idMap.get(q.ownerId) || q.ownerId });
    }
    const oldUploads = path.join(dir, 'uploads');
    if (fs.existsSync(oldUploads)) {
      for (const f of fs.readdirSync(oldUploads)) {
        const target = path.join(UPLOAD_DIR, f);
        if (!fs.existsSync(target)) {
          try { fs.copyFileSync(path.join(oldUploads, f), target); } catch {}
        }
      }
    }
    try {
      fs.writeFileSync(marker, `Ces données ont été copiées dans ${DATA_DIR} le ${new Date().toLocaleString('fr-FR')}.\nÉclair les lit désormais depuis ce dossier. Tu peux supprimer celui-ci.\n`);
    } catch {}
    imported.push({ dir, users: old.users.length, quizzes: old.quizzes.length });
  }
  if (imported.length) flush();
  return imported;
}
const imported = importLegacy();

const id = () => crypto.randomBytes(8).toString('hex');

function getSecret() {
  const file = path.join(DATA_DIR, 'secret');
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  if (!fs.existsSync(file)) fs.writeFileSync(file, crypto.randomBytes(32).toString('hex'));
  return fs.readFileSync(file, 'utf8').trim();
}

module.exports = {
  DATA_DIR,
  imported,
  flushNow,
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
      flush(); // un nouveau compte est écrit tout de suite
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
      flush();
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
