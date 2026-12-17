// Redémarrages du serveur : les comptes et les quiz doivent toujours être là.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const MAIN = path.join(__dirname, '..', 'src', 'main.js');
let port = 4700 + Math.floor(Math.random() * 200);

function startServer(env) {
  const p = port++;
  const child = spawn(process.execPath, [MAIN], { env: { ...process.env, PORT: String(p), ECLAIR_LEGACY_DIRS: '', ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  child.stdout.on('data', (d) => (out += d));
  child.stderr.on('data', (d) => (out += d));
  return new Promise((resolve, reject) => {
    const t = setInterval(() => {
      if (out.includes('lancé')) {
        clearInterval(t);
        resolve({ child, base: `http://localhost:${p}`, output: () => out });
      }
    }, 50);
    child.on('exit', (code) => {
      clearInterval(t);
      reject(new Error(`serveur arrêté (${code}) : ${out}`));
    });
  });
}

const stop = (srv, signal = 'SIGTERM') => new Promise((r) => { srv.child.once('exit', r); srv.child.kill(signal); });

function client(base) {
  let cookie = '';
  const call = async (url, method = 'GET', body) => {
    const res = await fetch(call.base + url, { method, headers: { 'content-type': 'application/json', cookie }, body: body && JSON.stringify(body) });
    const set = res.headers.getSetCookie();
    if (set.length) cookie = set.map((c) => c.split(';')[0]).join('; ');
    return { status: res.status, data: await res.json() };
  };
  call.base = base;
  return call;
}

const quiz = (title) => ({ title, questions: [{ text: '1 + 1 ?', answers: [{ text: '2', correct: true }, { text: '3' }] }] });
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'eclair-persist-'));

test('compte et quiz conservés après un arrêt normal', async () => {
  const DATA_DIR = tmp();
  let srv = await startServer({ DATA_DIR });
  let call = client(srv.base);
  assert.strictEqual((await call('/api/register', 'POST', { name: 'Théo', email: 'Theo@Ecole.fr', password: 'motdepasse' })).status, 200);
  const { data } = await call('/api/quizzes', 'POST', quiz('Avant'));
  await call(`/api/quizzes/${data.quiz.id}`, 'PUT', quiz('Modifié'));
  await stop(srv);

  srv = await startServer({ DATA_DIR });
  call.base = srv.base;
  const again = await call('/api/me'); // même cookie : toujours connecté
  assert.strictEqual(again.status, 200);
  call = client(srv.base);
  assert.strictEqual((await call('/api/login', 'POST', { email: 'theo@ecole.fr', password: 'motdepasse' })).status, 200);
  const list = await call('/api/quizzes');
  assert.deepStrictEqual(list.data.quizzes.map((q) => q.title), ['Modifié']);
  await stop(srv);
});

test('compte et quiz conservés même si le serveur est tué brutalement', async () => {
  const DATA_DIR = tmp();
  let srv = await startServer({ DATA_DIR });
  let call = client(srv.base);
  await call('/api/register', 'POST', { name: 'A', email: 'a@b.fr', password: 'motdepasse' });
  await call('/api/quizzes', 'POST', quiz('Mon quiz'));
  await stop(srv, 'SIGKILL');

  srv = await startServer({ DATA_DIR });
  call = client(srv.base);
  assert.strictEqual((await call('/api/login', 'POST', { email: 'a@b.fr', password: 'motdepasse' })).status, 200);
  assert.strictEqual((await call('/api/quizzes')).data.quizzes.length, 1);
  const wrong = await call('/api/login', 'POST', { email: 'a@b.fr', password: 'mauvais!!' });
  assert.strictEqual(wrong.data.error, 'Mot de passe incorrect.');
  await stop(srv);
});

test('un fichier de données abîmé est récupéré depuis la sauvegarde', async () => {
  const DATA_DIR = tmp();
  let srv = await startServer({ DATA_DIR });
  const call = client(srv.base);
  await call('/api/register', 'POST', { name: 'A', email: 'a@b.fr', password: 'motdepasse' });
  await call('/api/quizzes', 'POST', quiz('Q1')); // la 2e écriture crée la sauvegarde
  await stop(srv);
  fs.writeFileSync(path.join(DATA_DIR, 'db.json'), '{"users": [ tronqué');

  srv = await startServer({ DATA_DIR });
  const call2 = client(srv.base);
  assert.strictEqual((await call2('/api/login', 'POST', { email: 'a@b.fr', password: 'motdepasse' })).status, 200);
  await stop(srv);
});

test('les données d’un ancien dossier « eclair-data » sont récupérées une seule fois', async () => {
  // Ancienne version : données à côté de l'exe.
  const legacy = path.join(tmp(), 'eclair-data');
  let srv = await startServer({ DATA_DIR: legacy });
  let call = client(srv.base);
  await call('/api/register', 'POST', { name: 'Ancien', email: 'old@b.fr', password: 'motdepasse' });
  await call('/api/quizzes', 'POST', quiz('Ancien quiz'));
  await stop(srv);

  const DATA_DIR = tmp();
  srv = await startServer({ DATA_DIR, ECLAIR_LEGACY_DIRS: legacy });
  assert.match(srv.output(), /Récupéré depuis/);
  call = client(srv.base);
  assert.strictEqual((await call('/api/login', 'POST', { email: 'old@b.fr', password: 'motdepasse' })).status, 200);
  const { data } = await call('/api/quizzes');
  assert.deepStrictEqual(data.quizzes.map((q) => q.title), ['Ancien quiz']);
  await call(`/api/quizzes/${data.quizzes[0].id}`, 'DELETE');
  await stop(srv);
  assert.ok(fs.existsSync(path.join(legacy, 'DEPLACE.txt')));

  srv = await startServer({ DATA_DIR, ECLAIR_LEGACY_DIRS: legacy });
  call = client(srv.base);
  await call('/api/login', 'POST', { email: 'old@b.fr', password: 'motdepasse' });
  assert.strictEqual((await call('/api/quizzes')).data.quizzes.length, 0, 'un quiz supprimé ne revient pas');
  await stop(srv);
});
