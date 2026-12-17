// Outils partagés par toutes les pages.
const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

const BOLT_SVG =
  '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M13.5 2 4 13.5h6.5L9 22l11-12.5h-6.8L13.5 2z"/></svg>';

function brandHtml(href = '/') {
  return `<a class="brand" href="${href}"><span class="bolt">${BOLT_SVG}</span>Éclair</a>`;
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

async function api(url, { method = 'GET', body } = {}) {
  const opts = { method, headers: {} };
  if (body instanceof FormData) opts.body = body;
  else if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  const res = await fetch(url, opts);
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && !url.startsWith('/api/login')) {
    location.href = '/connexion?next=' + encodeURIComponent(location.pathname + location.search);
    throw new Error(data.error || 'Non connecté');
  }
  if (!res.ok) throw new Error(data.error || 'Une erreur est survenue.');
  return data;
}

let toastTimer;
function toast(msg, isError = false) {
  document.querySelector('.toast')?.remove();
  const el = document.createElement('div');
  el.className = 'toast' + (isError ? ' err' : '');
  el.textContent = msg;
  document.body.appendChild(el);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.remove(), 3500);
}

function qs(name) {
  return new URLSearchParams(location.search).get(name);
}

function formatPoints(n) {
  return Number(n || 0).toLocaleString('fr-FR');
}

function confetti(count = 140) {
  const box = document.createElement('div');
  box.className = 'confetti';
  const colors = ['#ffc93c', '#ef476f', '#06a77d', '#3a86ff', '#9b5de5', '#f15bb5'];
  for (let i = 0; i < count; i++) {
    const p = document.createElement('i');
    p.style.left = Math.random() * 100 + 'vw';
    p.style.background = colors[i % colors.length];
    p.style.animationDuration = 2.5 + Math.random() * 3 + 's';
    p.style.animationDelay = Math.random() * 2 + 's';
    p.style.transform = `rotate(${Math.random() * 360}deg)`;
    box.appendChild(p);
  }
  document.body.appendChild(box);
  setTimeout(() => box.remove(), 8000);
}
