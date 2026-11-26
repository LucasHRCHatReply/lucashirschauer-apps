// Cours d'entretien : sert la page et garde la progression dans un fichier JSON.
// Node 20+, aucune dépendance. Un seul état partagé (une seule personne suit le cours).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleSuivi, cleValide, etatSuivi, lancerSuppression } from './suivi.mjs';

const ICI = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8260);
const DONNEES = process.env.DONNEES || '/var/lib/cours-entretien';
const PLAFOND = 64 * 1024;
const COPIES = 40;

fs.mkdirSync(path.join(DONNEES, 'copies'), { recursive: true });
const FICHIER = path.join(DONNEES, 'etat.json');
const CLE = cleSuivi(ICI);
let suppressionLancee = false;

function lireEtat() {
  try { return fs.readFileSync(FICHIER, 'utf8'); } catch { return '{}'; }
}

function ecrireEtat(texte) {
  if (fs.existsSync(FICHIER)) {
    const horo = new Date().toISOString().replace(/[:.]/g, '-');
    fs.copyFileSync(FICHIER, path.join(DONNEES, 'copies', `etat-${horo}.json`));
    const copies = fs.readdirSync(path.join(DONNEES, 'copies')).sort();
    for (const f of copies.slice(0, Math.max(0, copies.length - COPIES)))
      fs.unlinkSync(path.join(DONNEES, 'copies', f));
  }
  const tmp = `${FICHIER}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, texte);
  fs.renameSync(tmp, FICHIER);
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon' };
const ENTETES = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };

function repondre(res, code, corps, type = 'application/json; charset=utf-8') {
  res.writeHead(code, { ...ENTETES, 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(corps);
}

const serveur = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/api/etat') {
    if (req.method === 'GET') return repondre(res, 200, lireEtat());
    if (req.method === 'PUT') {
      let taille = 0; const morceaux = [];
      req.on('data', (m) => {
        taille += m.length;
        if (taille > PLAFOND) { repondre(res, 413, '{"erreur":"trop gros"}'); req.destroy(); return; }
        morceaux.push(m);
      });
      req.on('end', () => {
        if (res.writableEnded) return;
        const texte = Buffer.concat(morceaux).toString('utf8');
        let objet;
        try { objet = JSON.parse(texte); } catch { return repondre(res, 400, '{"erreur":"json invalide"}'); }
        if (!objet || typeof objet !== 'object' || Array.isArray(objet)) return repondre(res, 400, '{"erreur":"objet attendu"}');
        objet.majServeur = Date.now();
        ecrireEtat(JSON.stringify(objet));
        repondre(res, 200, JSON.stringify({ ok: true, majServeur: objet.majServeur }));
      });
      return;
    }
    return repondre(res, 405, '{"erreur":"methode"}');
  }
  // Suivi : page publique vide, données derrière la clé (en-tête X-Cle, lue dans le # de l'adresse).
  if (url.pathname === '/api/suivi') {
    if (!cleValide(req, CLE)) return repondre(res, 403, '{"erreur":"cle"}');
    if (req.method !== 'GET') return repondre(res, 405, '{"erreur":"methode"}');
    try { return repondre(res, 200, JSON.stringify({ ...etatSuivi(ICI, lireEtat, DONNEES), suppressionLancee })); }
    catch (e) { return repondre(res, 500, JSON.stringify({ erreur: String(e.message || e) })); }
  }
  if (url.pathname === '/api/supprimer') {
    if (!cleValide(req, CLE)) return repondre(res, 403, '{"erreur":"cle"}');
    if (req.method !== 'POST') return repondre(res, 405, '{"erreur":"methode"}');
    let corps = '';
    req.on('data', (m) => { corps += m; if (corps.length > 1024) req.destroy(); });
    req.on('end', () => {
      let o = {}; try { o = JSON.parse(corps); } catch {}
      if (o.confirme !== 'SUPPRIMER') return repondre(res, 400, '{"erreur":"confirmation"}');
      if (process.env.SUPPRESSION_ESSAI === '1') return repondre(res, 202, '{"ok":true,"essai":true}');
      suppressionLancee = true;
      repondre(res, 202, '{"ok":true}');
      setTimeout(() => lancerSuppression(ICI), 300);
    });
    return;
  }
  if (url.pathname === '/suivi') url.pathname = '/suivi.html';
  if (url.pathname === '/sante') return repondre(res, 200, '{"ok":true}');
  if (req.method !== 'GET' && req.method !== 'HEAD') return repondre(res, 405, '{"erreur":"methode"}');
  const nom = url.pathname === '/' ? 'index.html' : path.basename(url.pathname);
  const cible = url.pathname.startsWith('/img/') ? path.join(ICI, 'public', 'img', nom) : path.join(ICI, 'public', nom);
  fs.readFile(cible, (err, contenu) => {
    if (err) return repondre(res, 404, 'Page introuvable', 'text/plain; charset=utf-8');
    res.writeHead(200, { ...ENTETES, 'Content-Type': TYPES[path.extname(nom)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(req.method === 'HEAD' ? undefined : contenu);
  });
});

serveur.listen(PORT, '127.0.0.1', () => console.log(`cours-entretien sur 127.0.0.1:${PORT}, donnees ${DONNEES}`));
