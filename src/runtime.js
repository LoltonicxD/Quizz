// Détecte si l'appli tourne en exécutable autonome (Éclair.exe) ou avec Node.js,
// et indique où trouver les fichiers web et où ranger les données.
const fs = require('fs');
const os = require('os');
const path = require('path');

let sea = null;
try {
  sea = require('node:sea');
} catch {
  // Node.js trop ancien : pas de mode exécutable.
}
const isSea = !!sea?.isSea?.();
const ROOT = path.join(__dirname, '..');

/** Extrait les fichiers web intégrés à l'exécutable dans un dossier temporaire. */
function extractAssets() {
  const manifest = JSON.parse(sea.getAsset('manifest.json', 'utf8'));
  const dir = path.join(os.tmpdir(), `eclair-${manifest.version}-${manifest.hash}`);
  if (!fs.existsSync(path.join(dir, '.ok'))) {
    for (const key of manifest.files) {
      const target = path.join(dir, key);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, Buffer.from(sea.getAsset(key)));
    }
    fs.writeFileSync(path.join(dir, '.ok'), '');
  }
  return dir;
}

const assetsDir = isSea ? extractAssets() : null;

/** Dossier de données de l'exécutable : toujours le même, quel que soit l'endroit où se trouve Eclair.exe. */
function appDataDir() {
  const home = os.homedir();
  if (process.platform === 'win32') return path.join(process.env.APPDATA || path.join(home, 'AppData', 'Roaming'), 'Eclair');
  if (process.platform === 'darwin') return path.join(home, 'Library', 'Application Support', 'Eclair');
  return path.join(process.env.XDG_DATA_HOME || path.join(home, '.local', 'share'), 'eclair');
}

/**
 * Anciennes versions : les données étaient rangées dans « eclair-data » à côté de l'exécutable.
 * On les cherche aux endroits habituels pour les récupérer automatiquement.
 */
function legacyDirs() {
  if (process.env.ECLAIR_LEGACY_DIRS !== undefined) return process.env.ECLAIR_LEGACY_DIRS.split(path.delimiter).filter(Boolean);
  if (!isSea) return [];
  const home = os.homedir();
  const dirs = [path.dirname(process.execPath), process.cwd(), ...['Downloads', 'Téléchargements', 'Desktop', 'Bureau', 'Documents'].map((d) => path.join(home, d))];
  return [...new Set(dirs.map((d) => path.join(d, 'eclair-data')))];
}

module.exports = {
  isSea,
  PUBLIC_DIR: isSea ? path.join(assetsDir, 'public') : path.join(ROOT, 'public'),
  SOCKET_CLIENT: isSea
    ? path.join(assetsDir, 'vendor', 'socket.io.min.js')
    : path.join(ROOT, 'node_modules', 'socket.io', 'client-dist', 'socket.io.min.js'),
  // Avec l'exécutable : %APPDATA%\Eclair sous Windows. Avec `npm start` : ./data.
  DEFAULT_DATA_DIR: isSea ? appDataDir() : path.join(ROOT, 'data'),
  legacyDirs,
};
