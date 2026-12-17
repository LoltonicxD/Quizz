const path = require('path');
const http = require('http');
const os = require('os');
const crypto = require('crypto');
const express = require('express');
const cookieSession = require('cookie-session');
const bcrypt = require('bcryptjs');
const multer = require('multer');
const QRCode = require('qrcode');
const { Server } = require('socket.io');

const runtime = require('./runtime');
const store = require('./store');
const { cleanQuiz } = require('./validate');
const game = require('./game');
const ai = require('./ai');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/$/, '');
const ALLOW_REGISTRATION = process.env.ALLOW_REGISTRATION !== 'false';

const app = express();
const server = http.createServer(app);
const io = new Server(server, { serveClient: false });

app.set('trust proxy', 1);
const sessionMiddleware = cookieSession({
  name: 'eclair_session',
  keys: [store.getSecret()],
  maxAge: 30 * 24 * 60 * 60 * 1000,
  httpOnly: true,
  sameSite: 'lax',
});
app.use(sessionMiddleware);
io.engine.use(sessionMiddleware);
app.use(express.json({ limit: '1mb' }));

// ---------- Fichiers statiques ----------
app.get('/vendor/socket.io.min.js', (req, res) => res.sendFile(runtime.SOCKET_CLIENT));
app.use(express.static(runtime.PUBLIC_DIR, { extensions: ['html'] }));
app.use('/uploads', express.static(store.UPLOAD_DIR, { maxAge: '7d' }));

// ---------- Authentification ----------
const requireAuth = (req, res, next) => {
  const user = req.session?.userId && store.users.byId(req.session.userId);
  if (!user) return res.status(401).json({ error: 'Connecte-toi pour continuer.' });
  req.user = user;
  next();
};

const publicUser = (u) => ({ id: u.id, name: u.name, email: u.email });

app.get('/api/config', (req, res) => res.json({ allowRegistration: ALLOW_REGISTRATION }));

app.post('/api/register', async (req, res) => {
  if (!ALLOW_REGISTRATION) return res.status(403).json({ error: 'Les inscriptions sont fermées.' });
  const name = String(req.body?.name || '').trim().slice(0, 60);
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  if (!name) return res.status(400).json({ error: 'Indique ton nom.' });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'Adresse e-mail invalide.' });
  if (password.length < 8) return res.status(400).json({ error: 'Le mot de passe doit faire au moins 8 caractères.' });
  if (store.users.byEmail(email)) return res.status(409).json({ error: 'Un compte existe déjà avec cet e-mail.' });
  const user = store.users.create({ name, email, passwordHash: await bcrypt.hash(password, 10) });
  req.session.userId = user.id;
  res.json({ user: publicUser(user) });
});

app.post('/api/login', async (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const user = store.users.byEmail(email);
  // Appli locale : on précise si le compte n'existe pas, pour repérer un mauvais dossier de données.
  if (!user) return res.status(401).json({ error: `Aucun compte avec cet e-mail dans ${store.DATA_DIR}.` });
  const ok = await bcrypt.compare(String(req.body?.password || ''), user.passwordHash);
  if (!ok) return res.status(401).json({ error: 'Mot de passe incorrect.' });
  req.session.userId = user.id;
  res.json({ user: publicUser(user) });
});

app.post('/api/logout', (req, res) => {
  req.session = null;
  res.json({ ok: true });
});

app.get('/api/me', requireAuth, (req, res) => res.json({ user: publicUser(req.user) }));

// ---------- Quiz ----------
const ownQuiz = (req, res) => {
  const quiz = store.quizzes.get(req.params.id);
  if (!quiz || quiz.ownerId !== req.user.id) {
    res.status(404).json({ error: 'Quiz introuvable.' });
    return null;
  }
  return quiz;
};

const summary = (q) => {
  const { errors } = cleanQuiz(q);
  return {
    id: q.id,
    title: q.title,
    description: q.description,
    cover: q.cover,
    questionCount: q.questions.length,
    updatedAt: q.updatedAt,
    ready: errors.length === 0,
  };
};

app.get('/api/quizzes', requireAuth, (req, res) => {
  res.json({ quizzes: store.quizzes.listByOwner(req.user.id).map(summary) });
});

app.post('/api/quizzes', requireAuth, (req, res) => {
  const { quiz, errors } = cleanQuiz(req.body);
  if (!quiz.title) return res.status(400).json({ error: 'Le quiz doit avoir un titre.' });
  const saved = store.quizzes.create(req.user.id, quiz);
  res.json({ quiz: saved, warnings: errors });
});

app.get('/api/quizzes/:id', requireAuth, (req, res) => {
  const quiz = ownQuiz(req, res);
  if (quiz) res.json({ quiz });
});

app.put('/api/quizzes/:id', requireAuth, (req, res) => {
  if (!ownQuiz(req, res)) return;
  const { quiz, errors } = cleanQuiz(req.body);
  if (!quiz.title) return res.status(400).json({ error: 'Le quiz doit avoir un titre.' });
  res.json({ quiz: store.quizzes.update(req.params.id, quiz), warnings: errors });
});

app.post('/api/quizzes/:id/duplicate', requireAuth, (req, res) => {
  const quiz = ownQuiz(req, res);
  if (!quiz) return;
  const { quiz: copy } = cleanQuiz(quiz);
  copy.title = `${copy.title} (copie)`.slice(0, 120);
  res.json({ quiz: store.quizzes.create(req.user.id, copy) });
});

app.delete('/api/quizzes/:id', requireAuth, (req, res) => {
  if (!ownQuiz(req, res)) return;
  store.quizzes.remove(req.params.id);
  res.json({ ok: true });
});

// ---------- Images ----------
const upload = multer({
  storage: multer.diskStorage({
    destination: store.UPLOAD_DIR,
    filename: (req, file, cb) => {
      const ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' }[file.mimetype];
      cb(null, `${crypto.randomBytes(12).toString('hex')}.${ext}`);
    },
  }),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => cb(null, ['image/png', 'image/jpeg', 'image/gif', 'image/webp'].includes(file.mimetype)),
});

app.post('/api/upload', requireAuth, (req, res) => {
  upload.single('image')(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'Image trop lourde (5 Mo max).' : 'Envoi impossible.' });
    if (!req.file) return res.status(400).json({ error: 'Formats acceptés : PNG, JPG, GIF, WebP.' });
    res.json({ url: `/uploads/${req.file.filename}` });
  });
});

// ---------- Réglages : clé API Claude ----------
const apiKeyFor = (user) => user.anthropicKey || process.env.ANTHROPIC_API_KEY || '';

app.get('/api/settings', requireAuth, (req, res) => {
  const key = apiKeyFor(req.user);
  res.json({
    hasApiKey: !!key,
    keyHint: req.user.anthropicKey ? `…${req.user.anthropicKey.slice(-4)}` : key ? 'variable ANTHROPIC_API_KEY' : null,
    fromEnv: !req.user.anthropicKey && !!key,
    dataDir: store.DATA_DIR,
  });
});

app.put('/api/settings', requireAuth, (req, res) => {
  const apiKey = String(req.body?.apiKey ?? '').trim();
  if (apiKey && !/^sk-ant-[\w-]{10,}$/.test(apiKey)) return res.status(400).json({ error: 'Cette clé ne ressemble pas à une clé API Claude (elle commence par « sk-ant- »).' });
  store.users.update(req.user.id, { anthropicKey: apiKey || undefined });
  res.json({ ok: true, hasApiKey: !!apiKeyFor(req.user) });
});

// ---------- Génération automatique de QCM ----------
const pdfUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 30 * 1024 * 1024 },
  fileFilter: (req, file, cb) => cb(null, file.mimetype === 'application/pdf'),
});
const generating = new Set();

app.post('/api/generate', requireAuth, (req, res) => {
  pdfUpload.single('pdf')(req, res, async (err) => {
    if (err) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'PDF trop lourd (30 Mo max).' : 'Envoi du PDF impossible.' });
    const apiKey = apiKeyFor(req.user);
    if (!apiKey) return res.status(400).json({ error: 'Ajoute d’abord ta clé API Claude dans les réglages.', needsKey: true });
    const theme = String(req.body?.theme || '').trim().slice(0, 500);
    if (!req.file && !theme) return res.status(400).json({ error: 'Choisis un PDF de cours ou écris un thème.' });
    const clamp = (v, min, max, def) => (Number.isInteger(Number(v)) ? Math.min(max, Math.max(min, Number(v))) : def);
    const options = {
      apiKey,
      theme,
      pdf: req.file?.buffer || null,
      count: clamp(req.body?.count, 3, 30, 10),
      answers: clamp(req.body?.answers, 2, 6, 4),
      difficulty: ['facile', 'moyen', 'difficile'].includes(req.body?.difficulty) ? req.body.difficulty : 'moyen',
      multiple: req.body?.multiple === 'true',
      time: [10, 20, 30, 45, 60].includes(Number(req.body?.time)) ? Number(req.body.time) : 20,
    };
    if (generating.has(req.user.id)) return res.status(429).json({ error: 'Une génération est déjà en cours.' });
    generating.add(req.user.id);
    try {
      const generated = await ai.generateQuiz(options);
      const { quiz } = cleanQuiz(generated);
      res.json({ quiz: store.quizzes.create(req.user.id, quiz) });
    } catch (e) {
      if (e instanceof ai.GenerationError) return res.status(502).json({ error: e.message });
      console.error('Génération impossible :', e);
      res.status(500).json({ error: 'La génération a échoué, réessaie.' });
    } finally {
      generating.delete(req.user.id);
    }
  });
});

// ---------- Parties ----------
function lanAddress() {
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) if (a.family === 'IPv4' && !a.internal) return a.address;
  }
  return null;
}

/** URL que les joueurs doivent ouvrir. « localhost » ne marche pas sur un téléphone : on le remplace par l'IP du réseau local. */
function baseUrl(req) {
  if (PUBLIC_URL) return PUBLIC_URL;
  const host = req.get('host') || `localhost:${PORT}`;
  const [hostname, port] = host.split(':');
  if (['localhost', '127.0.0.1', '[::1]'].includes(hostname)) {
    const ip = lanAddress();
    if (ip) return `${req.protocol}://${ip}${port ? `:${port}` : ''}`;
  }
  return `${req.protocol}://${host}`;
}

app.post('/api/quizzes/:id/launch', requireAuth, async (req, res) => {
  const stored = ownQuiz(req, res);
  if (!stored) return;
  const { quiz, errors } = cleanQuiz(stored);
  if (errors.length) return res.status(400).json({ error: errors.join('\n') });
  const g = game.createGame(quiz, req.user.id);
  res.json({ pin: g.pin });
});

app.get('/api/games/:pin/join-info', requireAuth, async (req, res) => {
  const g = game.games.get(req.params.pin);
  if (!g || g.hostId !== req.user.id) return res.status(404).json({ error: 'Partie introuvable.' });
  const base = baseUrl(req);
  const joinUrl = `${base}/jouer?pin=${g.pin}`;
  const qr = await QRCode.toDataURL(joinUrl, { margin: 1, width: 480, color: { dark: '#1b1340', light: '#ffffff' } });
  res.json({ pin: g.pin, joinUrl, displayUrl: `${base.replace(/^https?:\/\//, '')}/jouer`, qr });
});

app.use('/api', (req, res) => res.status(404).json({ error: 'Introuvable.' }));

game.setup(io);

function start() {
  // SIGHUP : fermeture de la fenêtre sous Windows. Dans tous les cas, on enregistre avant de quitter.
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => process.exit(0));
  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`\n❌ Le port ${PORT} est déjà utilisé : Éclair est peut-être déjà ouvert dans une autre fenêtre.`);
    } else {
      console.error('\n❌ Impossible de démarrer :', err.message);
    }
    // Avec l'exécutable, on laisse le temps de lire le message avant que la fenêtre se ferme.
    setTimeout(() => process.exit(1), runtime.isSea ? 30000 : 0);
  });
  server.listen(PORT, () => {
    const ip = lanAddress();
    const local = `http://localhost:${PORT}`;
    console.log(`\n⚡ Éclair est lancé !`);
    console.log(`   Sur cet ordinateur : ${local}`);
    if (ip) console.log(`   Sur le réseau local : http://${ip}:${PORT}  (les joueurs rejoignent via cette adresse)`);
    console.log(`   Données enregistrées dans : ${store.DATA_DIR}`);
    for (const i of store.imported) {
      console.log(`   ✔ Récupéré depuis ${i.dir} : ${i.users} compte(s), ${i.quizzes} quiz.`);
    }
    if (runtime.isSea) {
      console.log('\n   Laisse cette fenêtre ouverte pendant la partie. Ferme-la pour arrêter Éclair.');
      if (process.env.NO_BROWSER !== '1') openBrowser(local);
    }
    console.log('');
  });
}

function openBrowser(url) {
  const { exec } = require('child_process');
  const cmd = process.platform === 'win32' ? `start "" "${url}"` : process.platform === 'darwin' ? `open "${url}"` : `xdg-open "${url}"`;
  exec(cmd, () => {});
}

module.exports = { app, server, start };
