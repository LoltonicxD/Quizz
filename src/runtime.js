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

module.exports = {
  isSea,
  PUBLIC_DIR: isSea ? path.join(assetsDir, 'public') : path.join(ROOT, 'public'),
  SOCKET_CLIENT: isSea
    ? path.join(assetsDir, 'vendor', 'socket.io.min.js')
    : path.join(ROOT, 'node_modules', 'socket.io', 'client-dist', 'socket.io.min.js'),
  // Avec l'exécutable, les données sont rangées à côté de lui, dans « eclair-data ».
  DEFAULT_DATA_DIR: isSea ? path.join(path.dirname(process.execPath), 'eclair-data') : path.join(ROOT, 'data'),
};
