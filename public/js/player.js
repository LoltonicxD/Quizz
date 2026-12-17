const view = document.getElementById('view');
const topBar = document.getElementById('top');
const socket = io();
let pin = (qs('pin') || '').replace(/\D/g, '');
let me = null; // { name, score }
let currentQ = null;
let selected = new Set();
let timerInt = null;

const storeKey = () => 'eclair:' + pin;

function setTop(info) {
  topBar.classList.toggle('hidden', !me);
  if (!me) return;
  document.getElementById('top-name').textContent = me.name;
  document.getElementById('top-score').textContent = formatPoints(me.score) + ' pts';
  if (info !== undefined) document.getElementById('top-info').textContent = info;
}

function screen(html) {
  clearInterval(timerInt);
  view.innerHTML = html;
}

// ---------- Rejoindre ----------
function showPinForm(error = '') {
  me = null;
  setTop();
  screen(`
    <div class="center">
      ${brandHtml()}
      <form class="join-box" id="f">
        <input id="pin" type="text" inputmode="numeric" maxlength="6" placeholder="Code de la partie" autocomplete="off" />
        <button class="btn primary big">Valider</button>
      </form>
      <div class="error" style="color:#ffb3c1">${esc(error)}</div>
    </div>`);
  document.getElementById('f').onsubmit = (e) => {
    e.preventDefault();
    pin = document.getElementById('pin').value.replace(/\D/g, '');
    checkPin();
  };
}

function showNameForm(title, error = '') {
  screen(`
    <div class="center">
      ${brandHtml()}
      <div class="pill">${esc(title)}</div>
      <form class="join-box" id="f">
        <input id="name" type="text" maxlength="20" placeholder="Ton pseudo" autocomplete="nickname" autofocus />
        <button class="btn primary big" id="go">C'est parti !</button>
      </form>
      <div class="error" style="color:#ffb3c1" id="err">${esc(error)}</div>
      <a href="/jouer" style="opacity:.8">Changer de code</a>
    </div>`);
  document.getElementById('f').onsubmit = (e) => {
    e.preventDefault();
    const name = document.getElementById('name').value.trim();
    if (!name) return;
    document.getElementById('go').disabled = true;
    socket.emit('player:join', { pin, name }, (res) => {
      if (res.error) {
        document.getElementById('go').disabled = false;
        document.getElementById('err').textContent = res.error;
        return;
      }
      localStorage.setItem(storeKey(), res.token);
      history.replaceState(null, '', '/jouer?pin=' + pin);
      applyState(res.state);
    });
  };
}

function checkPin() {
  if (pin.length !== 6) return showPinForm(pin ? 'Le code fait 6 chiffres.' : '');
  const token = localStorage.getItem(storeKey());
  if (token) {
    socket.emit('player:rejoin', { pin, token }, (res) => {
      if (res.ok) return applyState(res.state);
      localStorage.removeItem(storeKey());
      checkPin();
    });
    return;
  }
  socket.emit('player:check', { pin }, (res) => {
    if (res.error) return showPinForm(res.error);
    showNameForm(res.title);
  });
}

socket.on('connect', () => {
  // Reconnexion automatique si on était déjà dans la partie.
  if (me && localStorage.getItem(storeKey())) {
    socket.emit('player:rejoin', { pin, token: localStorage.getItem(storeKey()) }, (res) => {
      if (res.ok) applyState(res.state);
      else showPinForm('La partie n’existe plus.');
    });
  } else if (!me) checkPin();
});

// ---------- États ----------
function applyState(s) {
  me = { name: s.name, score: s.score };
  setTop('');
  if (s.state === 'lobby') return showWaiting();
  if (s.state === 'countdown') return screen('<div class="center"><div class="spinner"></div><h2>Prépare-toi…</h2></div>');
  if (s.state === 'question') {
    if (s.answered) return showAnswered();
    return showQuestion({ ...s.question, remainingMs: s.remainingMs });
  }
  if (s.state === 'reveal') return showResult(s.result);
  if (s.state === 'leaderboard') return showRank({ rank: s.rank, score: s.score });
  if (s.state === 'podium') return showPodium({ podium: s.podium, rank: s.rank, score: s.score });
}

function showWaiting() {
  screen(`
    <div class="center">
      <div class="result-icon ok">✓</div>
      <h2 class="result-title">Tu es dans la partie !</h2>
      <p>Ton pseudo s’affiche sur l’écran.<br/>Le quiz va bientôt commencer…</p>
      <div class="spinner"></div>
    </div>`);
}

socket.on('game:countdown', ({ index, total }) => {
  setTop(`Question ${index + 1}/${total}`);
  screen(`<div class="center"><h2 class="result-title">Question ${index + 1}</h2><div class="spinner"></div><p>Regarde l’écran, ça arrive !</p></div>`);
});

function showQuestion(q) {
  currentQ = q;
  selected = new Set();
  setTop(`Question ${q.index + 1}/${q.total}`);
  screen(`
    <div class="player-q">${esc(q.text)}</div>
    ${q.image ? `<div style="text-align:center"><img src="${esc(q.image)}" alt="" style="max-height:22vh;border-radius:12px" /></div>` : ''}
    <div class="progress-line"><div id="bar"></div></div>
    ${q.multiple ? '<div style="text-align:center;font-weight:700">Plusieurs réponses possibles : coche puis valide</div>' : ''}
    <div class="player-answers">${q.answers
      .map((a, i) => `<button class="p-answer c${i}" data-i="${i}"><span class="letter">${LETTERS[i]}</span><span>${esc(a)}</span></button>`)
      .join('')}</div>
    ${q.multiple ? '<button class="btn primary big" id="submit" disabled>Valider</button>' : ''}`);
  const end = Date.now() + q.remainingMs;
  const bar = document.getElementById('bar');
  const tick = () => {
    const left = Math.max(0, end - Date.now());
    if (bar) bar.style.width = (left / (q.time * 1000)) * 100 + '%';
  };
  tick();
  timerInt = setInterval(tick, 100);
  view.querySelector('.player-answers').onclick = (e) => {
    const b = e.target.closest('.p-answer');
    if (!b) return;
    const i = Number(b.dataset.i);
    if (!q.multiple) return send([i]);
    selected.has(i) ? selected.delete(i) : selected.add(i);
    b.classList.toggle('sel', selected.has(i));
    document.getElementById('submit').disabled = selected.size === 0;
  };
  if (q.multiple) document.getElementById('submit').onclick = () => send([...selected]);
}
socket.on('game:question', showQuestion);

function send(sel) {
  view.querySelectorAll('button').forEach((b) => (b.disabled = true));
  socket.emit('player:answer', { selected: sel }, (res) => {
    if (res.error) toast(res.error, true);
    showAnswered();
  });
}

function showAnswered() {
  screen(`<div class="center"><div class="spinner"></div><h2 class="result-title">Réponse envoyée !</h2><p>On attend les autres joueurs…</p></div>`);
}

function showResult(r) {
  me.score = r.score;
  setTop();
  const kind = !r.answered ? 'bad' : r.correct ? 'ok' : r.partial ? 'partial' : 'bad';
  const title = !r.answered ? 'Temps écoulé !' : r.correct ? 'Bonne réponse !' : r.partial ? 'Presque !' : 'Raté !';
  const icon = kind === 'ok' ? '✓' : kind === 'partial' ? '~' : '✕';
  if (kind === 'ok' && navigator.vibrate) navigator.vibrate(80);
  screen(`
    <div class="center">
      <div class="result-icon ${kind}">${icon}</div>
      <h2 class="result-title">${title}</h2>
      ${r.points ? `<div class="pill" style="font-size:1.4rem">+ ${formatPoints(r.points)} pts</div>` : ''}
      ${r.streak > 1 ? `<div>🔥 Série de ${r.streak} bonnes réponses</div>` : ''}
      <p>Tu es <b>${r.rank}<sup>${r.rank === 1 ? 'er' : 'e'}</sup></b> sur ${r.totalPlayers}${
        r.behind ? `<br/>à ${formatPoints(r.behind.gap)} pts de <b>${esc(r.behind.name)}</b>` : r.rank === 1 ? '<br/>Tu mènes la partie ! 👑' : ''
      }</p>
    </div>`);
}
socket.on('game:result', showResult);

function showRank({ rank, score }) {
  me.score = score;
  setTop();
  screen(`<div class="center"><p>Ta position</p><div class="rank-big">${rank}<sup style="font-size:2rem">${rank === 1 ? 'er' : 'e'}</sup></div><div class="pill">${formatPoints(score)} pts</div><p>Regarde l’écran pour le classement</p></div>`);
}
socket.on('game:leaderboard', showRank);

function showPodium({ podium, rank, score }) {
  me.score = score;
  setTop('Fin du quiz');
  const medal = rank === 1 ? '🥇' : rank === 2 ? '🥈' : rank === 3 ? '🥉' : '🎉';
  screen(`
    <div class="center">
      <div style="font-size:5rem">${medal}</div>
      <h2 class="result-title">${rank <= 3 ? 'Sur le podium !' : 'Bien joué !'}</h2>
      <div class="rank-big">${rank}<sup style="font-size:2rem">${rank === 1 ? 'er' : 'e'}</sup></div>
      <div class="pill">${formatPoints(score)} pts</div>
      ${(podium || []).map((p) => `<div>${['🥇', '🥈', '🥉'][p.rank - 1]} ${esc(p.name)} — ${formatPoints(p.score)} pts</div>`).join('')}
      <a class="btn light" href="/">Retour à l’accueil</a>
    </div>`);
  if (rank <= 3) confetti(80);
  localStorage.removeItem(storeKey());
}
socket.on('game:podium', showPodium);

socket.on('game:kicked', () => {
  localStorage.removeItem(storeKey());
  me = null;
  setTop();
  screen('<div class="center"><h2>Tu as été retiré de la partie.</h2><a class="btn light" href="/jouer">Rejoindre une autre partie</a></div>');
});
socket.on('game:ended', () => {
  localStorage.removeItem(storeKey());
  me = null;
  setTop();
  screen('<div class="center"><h2>La partie est terminée.</h2><a class="btn light" href="/">Retour à l’accueil</a></div>');
});
socket.on('disconnect', () => {
  if (me) toast('Connexion perdue, reconnexion…', true);
});
