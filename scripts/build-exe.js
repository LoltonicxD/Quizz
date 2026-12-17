// Construit un exécutable autonome d'Éclair (Node.js Single Executable Application).
//   node scripts/build-exe.js                 -> dist/Eclair.exe (Windows 64 bits)
//   node scripts/build-exe.js --target linux-x64
// L'exécutable embarque Node.js, le serveur et les pages web : rien à installer.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const https = require('https');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const BUILD = path.join(ROOT, 'build');
const DIST = path.join(ROOT, 'dist');
const target = process.argv.includes('--target') ? process.argv[process.argv.indexOf('--target') + 1] : 'win-x64';
const isWin = target.startsWith('win');
const pkg = require('../package.json');

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? walk(p) : [p];
  });
}

function download(url, dest) {
  return new Promise((resolve, reject) => {
    https
      .get(url, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          return download(res.headers.location, dest).then(resolve, reject);
        }
        if (res.statusCode !== 200) return reject(new Error(`Téléchargement impossible (${res.statusCode}) : ${url}`));
        const tmp = dest + '.part';
        const out = fs.createWriteStream(tmp);
        res.pipe(out);
        out.on('finish', () => out.close(() => (fs.renameSync(tmp, dest), resolve())));
        out.on('error', reject);
      })
      .on('error', reject);
  });
}

/** Binaire Node.js de la plateforme cible, de la même version que celui qui construit (obligatoire pour SEA). */
async function nodeBinary() {
  const current = `${process.platform === 'win32' ? 'win' : process.platform}-${process.arch}`;
  if (target === current) return process.execPath;
  if (!isWin) throw new Error(`Cible ${target} : lance la construction depuis cette plateforme.`);
  const cache = path.join(BUILD, 'cache', `node-${process.version}-${target}.exe`);
  if (!fs.existsSync(cache)) {
    fs.mkdirSync(path.dirname(cache), { recursive: true });
    const url = `https://nodejs.org/dist/${process.version}/${target}/node.exe`;
    console.log(`• Téléchargement de ${url}`);
    await download(url, cache);
  }
  return cache;
}

/** Retire la signature Authenticode de node.exe (elle devient invalide une fois le programme injecté). */
function removeWindowsSignature(file) {
  const buf = fs.readFileSync(file);
  const pe = buf.readUInt32LE(0x3c);
  const optional = pe + 24;
  const dirs = optional + (buf.readUInt16LE(optional) === 0x20b ? 112 : 96);
  const certEntry = dirs + 4 * 8;
  const offset = buf.readUInt32LE(certEntry);
  const size = buf.readUInt32LE(certEntry + 4);
  if (!offset || !size) return;
  buf.writeUInt32LE(0, certEntry);
  buf.writeUInt32LE(0, certEntry + 4);
  fs.writeFileSync(file, offset + size >= buf.length ? buf.subarray(0, offset) : buf);
}

(async () => {
  fs.rmSync(path.join(BUILD, 'app'), { recursive: true, force: true });
  fs.mkdirSync(path.join(BUILD, 'app'), { recursive: true });
  fs.mkdirSync(DIST, { recursive: true });

  console.log('• Assemblage du serveur en un seul fichier');
  require('esbuild').buildSync({
    entryPoints: [path.join(ROOT, 'src', 'main.js')],
    bundle: true,
    platform: 'node',
    target: `node${process.versions.node.split('.')[0]}`,
    format: 'cjs',
    outfile: path.join(BUILD, 'app', 'eclair.cjs'),
    external: ['bufferutil', 'utf-8-validate'], // dépendances facultatives de « ws »
    logLevel: 'warning',
  });

  console.log('• Intégration des pages web');
  const assets = {};
  for (const file of walk(path.join(ROOT, 'public'))) {
    assets[path.relative(ROOT, file).split(path.sep).join('/')] = file;
  }
  assets['vendor/socket.io.min.js'] = path.join(ROOT, 'node_modules', 'socket.io', 'client-dist', 'socket.io.min.js');
  const hash = crypto.createHash('sha1');
  for (const [key, file] of Object.entries(assets)) hash.update(key).update(fs.readFileSync(file));
  const manifestPath = path.join(BUILD, 'app', 'manifest.json');
  fs.writeFileSync(manifestPath, JSON.stringify({ version: pkg.version, hash: hash.digest('hex').slice(0, 10), files: Object.keys(assets) }));

  const blob = path.join(BUILD, 'app', 'sea-prep.blob');
  const seaConfig = path.join(BUILD, 'app', 'sea-config.json');
  fs.writeFileSync(
    seaConfig,
    JSON.stringify(
      {
        main: path.join(BUILD, 'app', 'eclair.cjs'),
        output: blob,
        disableExperimentalSEAWarning: true,
        useSnapshot: false,
        useCodeCache: false, // indispensable pour construire pour une autre plateforme
        assets: { 'manifest.json': manifestPath, ...assets },
      },
      null,
      2,
    ),
  );
  execFileSync(process.execPath, ['--experimental-sea-config', seaConfig], { stdio: 'inherit' });

  console.log('• Création de l’exécutable');
  const out = path.join(DIST, isWin ? 'Eclair.exe' : `eclair-${target}`);
  fs.copyFileSync(await nodeBinary(), out);
  fs.chmodSync(out, 0o755);
  if (isWin) removeWindowsSignature(out);
  const { inject } = require('postject');
  await inject(out, 'NODE_SEA_BLOB', fs.readFileSync(blob), {
    sentinelFuse: 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2',
  });
  console.log(`\n✅ ${path.relative(ROOT, out)} (${(fs.statSync(out).size / 1e6).toFixed(0)} Mo)`);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
