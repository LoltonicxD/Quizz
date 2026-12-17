// Gestion des parties en direct (Socket.IO).
const crypto = require('crypto');
const Mascot = require('../public/js/mascot.js');

const BASE_POINTS = 1000;
const COUNTDOWN_MS = 3000;
const GAME_TTL_MS = 4 * 60 * 60 * 1000; // une partie est oubliée après 4 h
const MAX_PLAYERS = 300;

const games = new Map(); // pin -> game

function newPin() {
  let pin;
  do pin = String(crypto.randomInt(100000, 1000000));
  while (games.has(pin));
  return pin;
}

/** Points d'une réponse : justesse × (100 % si instantanée … 50 % à la dernière seconde). */
function scoreAnswer(question, selected, elapsedMs) {
  const correctIdx = question.answers.map((a, i) => (a.correct ? i : -1)).filter((i) => i >= 0);
  const good = selected.filter((i) => correctIdx.includes(i)).length;
  const bad = selected.length - good;
  const ratio = Math.max(0, (good - bad) / correctIdx.length);
  const limit = question.time * 1000;
  const speed = 1 - Math.min(1, Math.max(0, elapsedMs / limit)) / 2;
  const points = Math.round(BASE_POINTS * question.points * ratio * speed);
  return { ratio, points, correct: ratio === 1, partial: ratio > 0 && ratio < 1 };
}

function createGame(quiz, hostId) {
  const pin = newPin();
  const game = {
    pin,
    hostId,
    quiz: JSON.parse(JSON.stringify(quiz)), // copie figée au lancement
    players: new Map(), // id -> { id, token, name, score, streak, socketId, answers: [] }
    state: 'lobby', // lobby | countdown | question | reveal | leaderboard | podium
    qIndex: -1,
    questionStartedAt: 0,
    timer: null,
    createdAt: Date.now(),
  };
  games.set(pin, game);
  return game;
}

function ranking(game) {
  return [...game.players.values()]
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
    .map((p, i) => ({ rank: i + 1, id: p.id, name: p.name, score: p.score, avatar: p.avatar }));
}

function setup(io) {
  const hostRoom = (pin) => `host:${pin}`;
  const playersRoom = (pin) => `players:${pin}`;

  setInterval(() => {
    const now = Date.now();
    for (const [pin, g] of games) {
      if (now - g.createdAt > GAME_TTL_MS) {
        clearTimeout(g.timer);
        games.delete(pin);
      }
    }
  }, 10 * 60 * 1000).unref();

  /** Envoie un événement à l'écran animateur et le garde pour une éventuelle reconnexion. */
  function emitHost(game, event, payload) {
    game.lastHostEvent = [event, payload];
    io.to(hostRoom(game.pin)).emit(event, payload);
  }

  function lobbyPayload(game) {
    return {
      pin: game.pin,
      title: game.quiz.title,
      players: [...game.players.values()].map((p) => ({ id: p.id, name: p.name, online: !!p.socketId, avatar: p.avatar })),
    };
  }

  function publicQuestion(game) {
    const q = game.quiz.questions[game.qIndex];
    return {
      index: game.qIndex,
      total: game.quiz.questions.length,
      text: q.text,
      image: q.image,
      answers: q.answers.map((a) => a.text),
      multiple: q.answers.filter((a) => a.correct).length > 1,
      time: q.time,
      points: q.points,
    };
  }

  function answeredCount(game) {
    let n = 0;
    for (const p of game.players.values()) if (p.answers[game.qIndex]) n++;
    return n;
  }

  /** État complet envoyé à un joueur qui (re)arrive en cours de partie. */
  function playerState(game, player) {
    const base = { state: game.state, name: player.name, score: player.score, title: game.quiz.title, avatar: player.avatar };
    if (game.state === 'question') {
      const remaining = game.quiz.questions[game.qIndex].time * 1000 - (Date.now() - game.questionStartedAt);
      return { ...base, question: publicQuestion(game), remainingMs: remaining, answered: !!player.answers[game.qIndex] };
    }
    if (game.state === 'reveal') return { ...base, result: playerResult(game, player) };
    if (game.state === 'podium' || game.state === 'leaderboard') {
      const r = ranking(game);
      return { ...base, rank: r.find((x) => x.id === player.id)?.rank, podium: game.state === 'podium' ? r.slice(0, 3) : null };
    }
    return base;
  }

  function playerResult(game, player) {
    const a = player.answers[game.qIndex];
    const r = ranking(game);
    const me = r.find((x) => x.id === player.id);
    const ahead = me && me.rank > 1 ? r[me.rank - 2] : null;
    return {
      answered: !!a,
      correct: a?.correct || false,
      partial: a?.partial || false,
      points: a?.points || 0,
      score: player.score,
      streak: player.streak,
      rank: me?.rank,
      totalPlayers: r.length,
      behind: ahead ? { name: ahead.name, gap: ahead.score - player.score } : null,
    };
  }

  function startQuestion(game) {
    game.qIndex++;
    game.state = 'countdown';
    const q = publicQuestion(game);
    emitHost(game, 'game:countdown', { index: q.index, total: q.total, text: q.text, ms: COUNTDOWN_MS });
    io.to(playersRoom(game.pin)).emit('game:countdown', { index: q.index, total: q.total, ms: COUNTDOWN_MS });
    clearTimeout(game.timer);
    game.timer = setTimeout(() => {
      game.state = 'question';
      game.questionStartedAt = Date.now();
      const payload = { ...publicQuestion(game), remainingMs: q.time * 1000 };
      emitHost(game, 'game:question', { ...payload, answered: 0, playerCount: game.players.size });
      io.to(playersRoom(game.pin)).emit('game:question', payload);
      game.timer = setTimeout(() => endQuestion(game), q.time * 1000 + 300);
    }, COUNTDOWN_MS);
  }

  function endQuestion(game) {
    if (game.state !== 'question') return;
    clearTimeout(game.timer);
    game.state = 'reveal';
    const q = game.quiz.questions[game.qIndex];
    for (const p of game.players.values()) {
      const a = p.answers[game.qIndex];
      if (a?.correct) p.streak++;
      else p.streak = 0;
    }
    const counts = q.answers.map(() => 0);
    for (const p of game.players.values()) for (const i of p.answers[game.qIndex]?.selected || []) counts[i]++;
    emitHost(game, 'game:reveal', {
      index: game.qIndex,
      total: game.quiz.questions.length,
      text: q.text,
      image: q.image,
      answers: q.answers,
      counts,
      answered: answeredCount(game),
      playerCount: game.players.size,
      isLast: game.qIndex === game.quiz.questions.length - 1,
    });
    for (const p of game.players.values()) {
      if (p.socketId) io.to(p.socketId).emit('game:result', playerResult(game, p));
    }
  }

  function showLeaderboard(game) {
    game.state = 'leaderboard';
    const r = ranking(game);
    emitHost(game, 'game:leaderboard', {
      top: r.slice(0, 5),
      index: game.qIndex,
      total: game.quiz.questions.length,
    });
    for (const p of game.players.values()) {
      if (p.socketId) io.to(p.socketId).emit('game:leaderboard', { rank: r.find((x) => x.id === p.id).rank, score: p.score });
    }
  }

  function showPodium(game) {
    clearTimeout(game.timer);
    game.state = 'podium';
    const r = ranking(game);
    emitHost(game, 'game:podium', { ranking: r, title: game.quiz.title });
    for (const p of game.players.values()) {
      if (p.socketId) {
        io.to(p.socketId).emit('game:podium', { podium: r.slice(0, 3), rank: r.find((x) => x.id === p.id).rank, score: p.score, totalPlayers: r.length, avatar: p.avatar });
      }
    }
  }

  io.on('connection', (socket) => {
    const session = socket.request.session;

    // ---------- Animateur ----------
    socket.on('host:join', ({ pin } = {}, ack) => {
      const game = games.get(String(pin));
      if (!game || !session?.userId || session.userId !== game.hostId) return ack?.({ error: 'Partie introuvable.' });
      socket.join(hostRoom(game.pin));
      socket.data.hostPin = game.pin;
      ack?.({ ok: true, lobby: lobbyPayload(game), state: game.state, questionCount: game.quiz.questions.length });
      if (game.state !== 'lobby' && game.lastHostEvent) {
        const [event, payload] = game.lastHostEvent;
        if (event === 'game:question') {
          const q = game.quiz.questions[game.qIndex];
          const remainingMs = Math.max(0, q.time * 1000 - (Date.now() - game.questionStartedAt));
          socket.emit(event, { ...payload, remainingMs, answered: answeredCount(game), playerCount: game.players.size });
        } else socket.emit(event, payload);
      }
    });

    const hostGame = () => {
      const g = games.get(socket.data.hostPin);
      return g && session?.userId === g.hostId ? g : null;
    };

    socket.on('host:start', () => {
      const game = hostGame();
      if (game && game.state === 'lobby' && game.players.size > 0) startQuestion(game);
    });

    socket.on('host:skip', () => {
      const game = hostGame();
      if (game && game.state === 'question') endQuestion(game);
    });

    socket.on('host:next', () => {
      const game = hostGame();
      if (!game) return;
      const isLast = game.qIndex >= game.quiz.questions.length - 1;
      if (game.state === 'reveal') isLast ? showPodium(game) : showLeaderboard(game);
      else if (game.state === 'leaderboard') startQuestion(game);
    });

    socket.on('host:kick', ({ playerId } = {}) => {
      const game = hostGame();
      const p = game?.players.get(playerId);
      if (!p) return;
      game.players.delete(playerId);
      if (p.socketId) {
        io.to(p.socketId).emit('game:kicked');
        io.sockets.sockets.get(p.socketId)?.leave(playersRoom(game.pin));
      }
      io.to(hostRoom(game.pin)).emit('game:lobby', lobbyPayload(game));
    });

    socket.on('host:end', () => {
      const game = hostGame();
      if (!game) return;
      clearTimeout(game.timer);
      io.to(playersRoom(game.pin)).emit('game:ended');
      games.delete(game.pin);
    });

    // ---------- Joueurs ----------
    socket.on('player:check', ({ pin } = {}, ack) => {
      const game = games.get(String(pin || '').trim());
      ack?.(game ? { ok: true, title: game.quiz.title } : { error: 'Aucune partie avec ce code.' });
    });

    socket.on('player:join', ({ pin, name, avatar } = {}, ack) => {
      const game = games.get(String(pin || '').trim());
      if (!game) return ack?.({ error: 'Aucune partie avec ce code.' });
      if (game.state !== 'lobby') return ack?.({ error: 'La partie a déjà commencé.' });
      const clean = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 20);
      if (!clean) return ack?.({ error: 'Choisis un pseudo.' });
      if (game.players.size >= MAX_PLAYERS) return ack?.({ error: 'La partie est complète.' });
      const taken = [...game.players.values()].some((p) => p.name.toLowerCase() === clean.toLowerCase());
      if (taken) return ack?.({ error: 'Ce pseudo est déjà pris.' });
      const player = {
        id: crypto.randomBytes(6).toString('hex'),
        token: crypto.randomBytes(16).toString('hex'),
        name: clean,
        score: 0,
        streak: 0,
        avatar: avatar ? Mascot.clean(avatar) : Mascot.random(),
        socketId: socket.id,
        answers: [],
      };
      game.players.set(player.id, player);
      socket.join(playersRoom(game.pin));
      socket.data.player = { pin: game.pin, id: player.id };
      io.to(hostRoom(game.pin)).emit('game:lobby', lobbyPayload(game));
      ack?.({ ok: true, token: player.token, playerId: player.id, state: playerState(game, player) });
    });

    socket.on('player:rejoin', ({ pin, token } = {}, ack) => {
      const game = games.get(String(pin || ''));
      const player = game && [...game.players.values()].find((p) => p.token === token);
      if (!player) return ack?.({ error: 'Session expirée.' });
      player.socketId = socket.id;
      socket.join(playersRoom(game.pin));
      socket.data.player = { pin: game.pin, id: player.id };
      io.to(hostRoom(game.pin)).emit('game:lobby', lobbyPayload(game));
      ack?.({ ok: true, playerId: player.id, state: playerState(game, player) });
    });

    // Personnalisation de la mascotte (possible tant que le quiz n'a pas commencé).
    socket.on('player:avatar', (avatar, ack) => {
      const ref = socket.data.player;
      const game = ref && games.get(ref.pin);
      const player = game?.players.get(ref.id);
      if (!player || game.state !== 'lobby') return ack?.({ error: 'Le quiz a commencé.' });
      player.avatar = Mascot.clean(avatar);
      io.to(hostRoom(game.pin)).emit('game:avatar', { id: player.id, avatar: player.avatar });
      ack?.({ ok: true, avatar: player.avatar });
    });

    socket.on('player:answer', ({ selected } = {}, ack) => {
      const ref = socket.data.player;
      const game = ref && games.get(ref.pin);
      const player = game?.players.get(ref.id);
      if (!player || game.state !== 'question') return ack?.({ error: 'Trop tard !' });
      if (player.answers[game.qIndex]) return ack?.({ error: 'Déjà répondu.' });
      const q = game.quiz.questions[game.qIndex];
      const sel = [...new Set((Array.isArray(selected) ? selected : [selected]).map(Number))].filter(
        (i) => Number.isInteger(i) && i >= 0 && i < q.answers.length,
      );
      if (!sel.length) return ack?.({ error: 'Choisis une réponse.' });
      const elapsed = Date.now() - game.questionStartedAt;
      const result = scoreAnswer(q, sel, elapsed);
      player.answers[game.qIndex] = { selected: sel, ...result, elapsed };
      player.score += result.points;
      ack?.({ ok: true });
      const answered = answeredCount(game);
      io.to(hostRoom(game.pin)).emit('game:answered', { answered, playerCount: game.players.size });
      const online = [...game.players.values()].filter((p) => p.socketId);
      if (online.every((p) => p.answers[game.qIndex])) endQuestion(game);
    });

    socket.on('disconnect', () => {
      const ref = socket.data.player;
      const game = ref && games.get(ref.pin);
      const player = game?.players.get(ref.id);
      if (player && player.socketId === socket.id) {
        player.socketId = null;
        io.to(hostRoom(game.pin)).emit('game:lobby', lobbyPayload(game));
      }
    });
  });
}

module.exports = { setup, createGame, games, scoreAnswer };
