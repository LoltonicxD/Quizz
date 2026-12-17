document.getElementById('brand').innerHTML = brandHtml('/tableau');
const pin = qs('pin');
const view = document.getElementById('view');
const headInfo = document.getElementById('head-info');
const socket = io();
let joinInfo = null;
let timerInt = null;
let lobby = { players: [] };
let state = 'lobby';
const seen = new Set(); // joueurs déjà animés à leur arrivée

function answersHtml(answers, correctFlags) {
  return `<div class="answers">${answers
    .map((a, i) => {
      const text = typeof a === 'string' ? a : a.text;
      const dim = correctFlags && !correctFlags[i];
      const tick = correctFlags ? (correctFlags[i] ? '<span class="tick">✓</span>' : '<span class="tick">✕</span>') : '';
      return `<div class="answer c${i} ${dim ? 'dim' : ''}"><span class="letter">${LETTERS[i]}</span><span>${esc(text)}</span>${tick}</div>`;
    })
    .join('')}</div>`;
}

// ---------- Salle d'attente ----------
function renderLobby() {
  headInfo.textContent = lobby.title || '';
  const online = lobby.players.length;
  view.innerHTML = `
    <div class="lobby">
      <div class="qr-card">
        <div class="muted" style="font-weight:700">Scanne pour jouer</div>
        ${joinInfo ? `<img src="${joinInfo.qr}" alt="QR code pour rejoindre" />` : '<div class="spinner" style="margin:40px auto;border-color:#ddd;border-top-color:#5b45c9"></div>'}
        <div class="muted" style="margin-top:8px">ou va sur <span class="join-url">${esc(joinInfo?.displayUrl || '')}</span><br/>avec le code</div>
        <div class="pin">${esc(pin)}</div>
      </div>
      <div style="display:flex;flex-direction:column;gap:18px;min-height:300px">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap">
          <div class="big-count">👥 ${online} joueur${online > 1 ? 's' : ''}</div>
          <button class="btn primary big" id="start" ${online ? '' : 'disabled'}>Lancer le quiz ▶</button>
        </div>
        <div class="players" id="players">
          ${
            online
              ? lobby.players.map(playerCard).join('')
              : '<div style="opacity:.7;font-size:1.2rem">En attente des joueurs…</div>'
          }
        </div>
      </div>
    </div>`;
  document.getElementById('start').onclick = () => socket.emit('host:start');
  document.getElementById('players').onclick = (e) => {
    const card = e.target.closest('.p-card');
    if (card && confirm(`Exclure « ${card.textContent.trim()} » ?`)) socket.emit('host:kick', { playerId: card.dataset.id });
  };
}

function playerCard(p) {
  const fresh = !seen.has(p.id);
  seen.add(p.id);
  return `<div class="p-card ${p.online ? '' : 'off'} ${fresh ? 'fresh' : ''}" data-id="${p.id}" title="Cliquer pour exclure">
    <div class="m">${Mascot.svg(p.avatar, 78)}</div><span>${esc(p.name)}</span></div>`;
}

socket.on('game:avatar', ({ id, avatar }) => {
  const p = lobby.players.find((x) => x.id === id);
  if (!p) return;
  p.avatar = avatar;
  const card = document.querySelector(`.p-card[data-id="${id}"] .m`);
  if (card) {
    card.innerHTML = Mascot.svg(avatar, 78);
    card.classList.remove('boing');
    void card.offsetWidth;
    card.classList.add('boing');
  }
});

// ---------- Connexion ----------
function joinHost() {
  socket.emit('host:join', { pin }, (res) => {
    if (res.error) {
      view.innerHTML = `<div class="center"><h1>${esc(res.error)}</h1><a class="btn primary" href="/tableau">Retour à mes quiz</a></div>`;
      return;
    }
    lobby = res.lobby;
    state = res.state;
    if (state === 'lobby') renderLobby();
    else view.innerHTML = '<div class="center"><div class="spinner"></div><p>Reconnexion… la suite s’affichera à la prochaine étape.</p><button class="btn light" id="force-next">Continuer</button></div>';
    const f = document.getElementById('force-next');
    if (f) f.onclick = () => socket.emit('host:next');
  });
}
socket.on('connect', joinHost);
api(`/api/games/${pin}/join-info`)
  .then((info) => {
    joinInfo = info;
    if (state === 'lobby') renderLobby();
  })
  .catch(() => {});

socket.on('game:lobby', (l) => {
  lobby = l;
  if (state === 'lobby') renderLobby();
});

// ---------- Compte à rebours ----------
socket.on('game:countdown', ({ index, total, text, ms }) => {
  state = 'countdown';
  clearInterval(timerInt);
  headInfo.textContent = `Question ${index + 1} / ${total}`;
  let n = Math.round(ms / 1000);
  view.innerHTML = `<div class="countdown-screen"><div><div class="q-title">${esc(text)}</div><div class="n" id="n">${n}</div></div></div>`;
  timerInt = setInterval(() => {
    n--;
    const el = document.getElementById('n');
    if (el && n > 0) el.textContent = n;
  }, 1000);
});

// ---------- Question ----------
socket.on('game:question', (q) => {
  state = 'question';
  clearInterval(timerInt);
  headInfo.textContent = `Question ${q.index + 1} / ${q.total}${q.points === 2 ? ' · ⚡ Points doublés' : q.points === 0 ? ' · Sans points' : ''}`;
  view.innerHTML = `
    <div class="q-title">${esc(q.text)}${q.multiple ? '<div class="muted" style="font-size:1rem;margin-top:6px">Plusieurs bonnes réponses possibles</div>' : ''}</div>
    <div class="q-middle">
      <div class="timer" id="timer">${q.time}</div>
      <div class="media">${q.image ? `<img src="${esc(q.image)}" alt="" />` : ''}</div>
      <div class="counter"><b id="answered">${q.answered || 0}</b>réponse${q.playerCount > 1 ? 's' : ''} / ${q.playerCount}<br/><button class="btn small ghost" id="skip" style="margin-top:10px">Passer ⏭</button></div>
    </div>
    <div class="progress-line"><div id="bar"></div></div>
    ${answersHtml(q.answers)}`;
  document.getElementById('skip').onclick = () => socket.emit('host:skip');
  const end = Date.now() + q.remainingMs;
  const bar = document.getElementById('bar');
  const tick = () => {
    const left = Math.max(0, end - Date.now());
    const t = document.getElementById('timer');
    if (t) t.textContent = Math.ceil(left / 1000);
    if (bar) bar.style.width = (left / (q.time * 1000)) * 100 + '%';
  };
  tick();
  timerInt = setInterval(tick, 100);
});

socket.on('game:answered', ({ answered }) => {
  const el = document.getElementById('answered');
  if (el) el.textContent = answered;
});

// ---------- Correction ----------
socket.on('game:reveal', (r) => {
  state = 'reveal';
  clearInterval(timerInt);
  const max = Math.max(1, ...r.counts);
  const flags = r.answers.map((a) => a.correct);
  view.innerHTML = `
    <div class="q-title">${esc(r.text)}</div>
    <div class="q-middle">
      <div></div>
      <div class="bars">${r.counts
        .map(
          (c, i) => `<div class="bar ${flags[i] ? '' : 'dim'}"><span>${c}${flags[i] ? ' ✓' : ''}</span><div class="fill c${i}" style="height:0%" data-h="${(c / max) * 100}"></div></div>`,
        )
        .join('')}</div>
      <div style="text-align:center"><button class="btn primary big" id="next">${r.isLast ? 'Voir le podium 🏆' : 'Classement ▶'}</button></div>
    </div>
    ${answersHtml(r.answers, flags)}`;
  requestAnimationFrame(() =>
    requestAnimationFrame(() => document.querySelectorAll('.fill').forEach((f) => (f.style.height = Math.max(4, f.dataset.h) + '%'))),
  );
  document.getElementById('next').onclick = () => socket.emit('host:next');
});

// ---------- Classement ----------
socket.on('game:leaderboard', ({ top, index, total }) => {
  state = 'leaderboard';
  headInfo.textContent = `Après la question ${index + 1} / ${total}`;
  view.innerHTML = `
    <div class="leader">
      <h2>Classement</h2>
      ${top.map((p) => `<div class="line"><span class="who-line">${p.rank}. ${Mascot.svg(p.avatar, 40)} ${esc(p.name)}</span><span>${formatPoints(p.score)}</span></div>`).join('')}
      <div style="text-align:center;margin-top:16px"><button class="btn primary big" id="next">Question suivante ▶</button></div>
    </div>`;
  document.getElementById('next').onclick = () => socket.emit('host:next');
});

// ---------- Podium ----------
socket.on('game:podium', ({ ranking, title }) => {
  state = 'podium';
  headInfo.textContent = title;
  const [p1, p2, p3] = ranking;
  const step = (p, cls, n) =>
    p
      ? `<div class="step ${cls}"><div class="who">${Mascot.svg(p.avatar, cls === 'p1' ? 120 : 96)}<br/>${esc(p.name)}</div><div class="pts">${formatPoints(p.score)} pts</div><div class="block">${n}</div></div>`
      : `<div class="step ${cls}"></div>`;
  view.innerHTML = `
    <div class="podium">${step(p2, 'p2', 2)}${step(p1, 'p1', 1)}${step(p3, 'p3', 3)}</div>
    <div style="display:flex;justify-content:center;gap:12px;flex-wrap:wrap">
      <button class="btn light" id="full">Classement complet</button>
      <a class="btn primary" href="/tableau">Retour à mes quiz</a>
    </div>
    <div class="leader hidden" id="full-list">${ranking
      .map((p) => `<div class="line"><span class="who-line">${p.rank}. ${Mascot.svg(p.avatar, 40)} ${esc(p.name)}</span><span>${formatPoints(p.score)}</span></div>`)
      .join('')}</div>`;
  setTimeout(() => confetti(), 2300);
  document.getElementById('full').onclick = () => document.getElementById('full-list').classList.toggle('hidden');
});

document.getElementById('end').onclick = () => {
  if (state !== 'podium' && !confirm('Terminer la partie pour tout le monde ?')) return;
  socket.emit('host:end');
  location.href = '/tableau';
};
document.getElementById('fullscreen').onclick = () => {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen?.();
};
