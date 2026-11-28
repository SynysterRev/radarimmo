// Petit serveur local : sert le tableau de bord et permet de relancer la recherche depuis la page.
// Usage : node src/serveur.js   puis ouvrir http://localhost:8765
import http from 'http';
import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT) || 8765;
let enCours = null; // promesse du passage en cours

function lancerRecherche() {
  if (enCours) return enCours;
  enCours = new Promise((resolve) => {
    let sortie = '';
    const p = spawn(process.execPath, [path.join(ROOT, 'src', 'run.js')], { cwd: ROOT });
    p.stdout.on('data', (d) => { sortie += d; process.stdout.write(d); });
    p.stderr.on('data', (d) => { sortie += d; process.stderr.write(d); });
    p.on('close', (code) => { enCours = null; resolve({ ok: code === 0, sortie }); });
  });
  return enCours;
}

const serveur = http.createServer(async (req, res) => {
  // Accepte uniquement les requêtes venant de la page elle-même (pas d'un autre site).
  if (req.method === 'POST' && req.url === '/relancer') {
    const origine = req.headers.origin;
    if (origine && !/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origine)) { res.writeHead(403).end(); return; }
    const r = await lancerRecherche();
    res.writeHead(r.ok ? 200 : 500, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(r));
    return;
  }
  if (req.method === 'GET' && (req.url === '/' || req.url.startsWith('/?'))) {
    const f = path.join(ROOT, 'tableau-de-bord.html');
    if (!fs.existsSync(f)) await lancerRecherche();
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    res.end(fs.readFileSync(f));
    return;
  }
  res.writeHead(404).end();
});

serveur.on('error', (e) => {
  if (e.code !== 'EADDRINUSE') throw e;
  console.log(`Le tableau de bord tourne déjà sur http://localhost:${PORT}`);
  ouvrir();
});
const ouvrir = () => {
  if (process.argv.includes('--ouvrir')) spawn('cmd', ['/c', 'start', '', `http://localhost:${PORT}`], { detached: true, stdio: 'ignore' });
};
serveur.listen(PORT, '127.0.0.1', () => {
  console.log(`Tableau de bord : http://localhost:${PORT}  (fermez cette fenêtre pour l'arrêter)`);
  ouvrir();
});
