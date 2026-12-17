const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const fs = require('fs');
const path = require('path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'eclair-test-'));
const { server } = require('../src/server');
const { scoreAnswer } = require('../src/game');
const { io: ioc } = require('socket.io-client');

const q = (correct, time = 20, points = 1) => ({
  time,
  points,
  answers: [0, 1, 2, 3].map((i) => ({ text: String(i), correct: correct.includes(i) })),
});

test('points : bonne réponse instantanée = 1000, à la dernière seconde = 500', () => {
  assert.strictEqual(scoreAnswer(q([1]), [1], 0).points, 1000);
  assert.strictEqual(scoreAnswer(q([1]), [1], 20000).points, 500);
  assert.strictEqual(scoreAnswer(q([1]), [0], 0).points, 0);
  assert.strictEqual(scoreAnswer(q([1], 20, 2), [1], 0).points, 2000);
  assert.strictEqual(scoreAnswer(q([1], 20, 0), [1], 0).points, 0);
});

test('points : plusieurs bonnes réponses, crédit partiel', () => {
  assert.strictEqual(scoreAnswer(q([0, 2]), [0, 2], 0).points, 1000);
  assert.strictEqual(scoreAnswer(q([0, 2]), [0], 0).points, 500);
  assert.ok(scoreAnswer(q([0, 2]), [0], 0).partial);
  assert.strictEqual(scoreAnswer(q([0, 2]), [0, 1], 0).points, 0);
  assert.strictEqual(scoreAnswer(q([0, 2]), [0, 1, 2, 3], 0).points, 0);
});

test('partie complète : inscription, quiz, QR, joueurs, podium', async (t) => {
  await new Promise((r) => server.listen(0, r));
  const base = `http://localhost:${server.address().port}`;
  t.after(() => server.close());

  let cookie = '';
  const call = async (url, method = 'GET', body) => {
    const res = await fetch(base + url, {
      method,
      headers: { 'content-type': 'application/json', cookie },
      body: body && JSON.stringify(body),
    });
    const set = res.headers.getSetCookie();
    if (set.length) cookie = set.map((c) => c.split(';')[0]).join('; ');
    return { status: res.status, data: await res.json() };
  };

  assert.strictEqual((await call('/api/quizzes')).status, 401);
  const reg = await call('/api/register', 'POST', { name: 'Admin', email: 'a@b.fr', password: 'motdepasse' });
  assert.strictEqual(reg.status, 200);
  assert.strictEqual((await call('/api/register', 'POST', { name: 'X', email: 'a@b.fr', password: 'motdepasse' })).status, 409);

  const draft = await call('/api/quizzes', 'POST', { title: 'Brouillon', questions: [{ text: '' }] });
  assert.strictEqual(draft.status, 200);
  assert.strictEqual((await call(`/api/quizzes/${draft.data.quiz.id}/launch`, 'POST')).status, 400);

  const created = await call('/api/quizzes', 'POST', {
    title: 'Test',
    questions: [
      { text: '2 + 2 ?', time: 5, answers: [{ text: '3' }, { text: '4', correct: true }] },
      { text: 'Nombres pairs ?', time: 5, answers: [{ text: '2', correct: true }, { text: '3' }, { text: '8', correct: true }] },
    ],
  });
  const quizId = created.data.quiz.id;
  const { data: launch } = await call(`/api/quizzes/${quizId}/launch`, 'POST');
  assert.match(launch.pin, /^\d{6}$/);
  const { data: info } = await call(`/api/games/${launch.pin}/join-info`);
  assert.ok(info.qr.startsWith('data:image/png;base64,'));
  assert.ok(info.joinUrl.endsWith(`/jouer?pin=${launch.pin}`));

  const connect = (opts) => new Promise((r) => { const s = ioc(base, { transports: ['websocket'], ...opts }); s.on('connect', () => r(s)); });
  const once = (s, ev) => new Promise((r) => s.once(ev, r));
  const emit = (s, ev, data) => new Promise((r) => s.emit(ev, data, r));

  const host = await connect({ extraHeaders: { cookie } });
  const intruder = await connect();
  t.after(() => [host, intruder].forEach((s) => s.close()));
  assert.ok((await emit(intruder, 'host:join', { pin: launch.pin })).error, 'un inconnu ne peut pas animer');
  assert.ok((await emit(host, 'host:join', { pin: launch.pin })).ok);

  const alice = await connect();
  const bob = await connect();
  t.after(() => [alice, bob].forEach((s) => s.close()));
  assert.ok((await emit(alice, 'player:join', { pin: launch.pin, name: 'Alice' })).ok);
  assert.strictEqual((await emit(bob, 'player:join', { pin: launch.pin, name: 'alice' })).error, 'Ce pseudo est déjà pris.');
  assert.ok((await emit(bob, 'player:join', { pin: launch.pin, name: 'Bob', avatar: { color: 3, hat: 2 } })).ok);

  // Mascottes : l'animateur voit les changements en direct.
  const changed = once(host, 'game:avatar');
  assert.ok((await emit(alice, 'player:avatar', { color: 5, hat: 4, face: 99 })).ok);
  const ev = await changed;
  assert.strictEqual(ev.avatar.hat, 4);
  assert.strictEqual(ev.avatar.face, 0, 'valeur hors limites remise à zéro');

  // Génération IA sans clé : message clair.
  const gen = await call('/api/generate', 'POST', { theme: 'Les volcans' });
  assert.strictEqual(gen.status, 400);
  assert.ok(gen.data.needsKey);
  assert.strictEqual((await call('/api/settings', 'PUT', { apiKey: 'pas-une-cle' })).status, 400);
  assert.strictEqual((await call('/api/settings', 'PUT', { apiKey: 'sk-ant-api03-abcdefghijklmnop' })).status, 200);
  assert.strictEqual((await call('/api/settings')).data.keyHint, '…mnop');

  // Question 1 : Alice juste, Bob faux.
  let qa = once(alice, 'game:question');
  host.emit('host:start');
  const q1 = await qa;
  assert.strictEqual(q1.answers.length, 2);
  assert.strictEqual(q1.multiple, false);
  assert.ok(!('correct' in q1), 'les bonnes réponses ne sont pas envoyées aux joueurs');
  const reveal = once(host, 'game:reveal');
  const resA = once(alice, 'game:result');
  await emit(alice, 'player:answer', { selected: [1] });
  assert.strictEqual((await emit(alice, 'player:answer', { selected: [1] })).error, 'Déjà répondu.');
  await emit(bob, 'player:answer', { selected: [0] });
  const r1 = await reveal; // fin anticipée : tout le monde a répondu
  assert.deepStrictEqual(r1.counts, [1, 1]);
  const a1 = await resA;
  assert.ok(a1.correct && a1.points > 900 && a1.rank === 1);

  // Classement puis question 2 (choix multiples).
  const lb = once(host, 'game:leaderboard');
  host.emit('host:next');
  assert.strictEqual((await lb).top[0].name, 'Alice');
  qa = once(bob, 'game:question');
  host.emit('host:next');
  const q2 = await qa;
  assert.strictEqual(q2.multiple, true);
  const rev2 = once(host, 'game:reveal');
  await emit(bob, 'player:answer', { selected: [0, 2] });
  await emit(alice, 'player:answer', { selected: [0] });
  const r2 = await rev2;
  assert.ok(r2.isLast);

  const podium = once(host, 'game:podium');
  const podA = once(alice, 'game:podium');
  host.emit('host:next');
  const { ranking } = await podium;
  assert.strictEqual(ranking.length, 2);
  assert.strictEqual(ranking.find((p) => p.name === 'Bob').avatar.color, 3);
  assert.ok(ranking[0].score >= ranking[1].score);
  assert.ok((await podA).rank >= 1);
});
