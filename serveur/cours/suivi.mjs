// Suivi du cours : qui l'a lu (journal nginx « visites ») et où en est la progression.
// Lecture seule, sauf lancerSuppression() qui appelle supprimer.sh hors de pm2.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';

const HOTE = 'cours.lucashirschauer.fr';
const JOURNAUX = process.env.JOURNAUX || '/var/log/nginx';
// Adresses du propriétaire, écartées en plus de celles qui ouvrent /suivi (préfixes acceptés).
const EXCLUS = (process.env.EXCLUS || '83.142.147.16,2001:861:8b93:').split(',').filter(Boolean);
const ROBOT = /bot|crawl|spider|slurp|preview|monitor|supervision|curl|wget|python|axios|go-http|java\/|okhttp|headless|lighthouse|let's encrypt|zgrab|censys|scan|facebookexternalhit|whatsapp|skype|teams|forestengine|claude-user/i;

export function cleSuivi(ici) {
  const f = path.join(ici, '.cle-suivi');
  try { return fs.readFileSync(f, 'utf8').trim(); } catch {}
  const cle = crypto.randomBytes(18).toString('base64url');
  fs.writeFileSync(f, cle + '\n', { mode: 0o600 });
  return cle;
}

export function cleValide(req, cle) {
  const donnee = Buffer.from(String(req.headers['x-cle'] || ''));
  const attendue = Buffer.from(cle);
  return donnee.length === attendue.length && crypto.timingSafeEqual(donnee, attendue);
}

// Le contenu du cours (modules, leçons, quiz, cartes) vit dans index.html : on l'évalue à part.
function lireModules(ici) {
  const lignes = fs.readFileSync(path.join(ici, 'public', 'index.html'), 'utf8').split('\n');
  const debut = lignes.findIndex((l) => l.trim() === '<script>') + 1;
  const fin = lignes.findIndex((l) => l.startsWith('/* ---------- état et synchronisation'));
  return vm.runInNewContext(lignes.slice(debut, fin).join('\n') + ';MODULES', {}, { timeout: 1000 });
}

function lireJournal() {
  let noms = [];
  try { noms = fs.readdirSync(JOURNAUX).filter((n) => /^visites\.log(\.\d+)?(\.gz)?$/.test(n)); } catch { return []; }
  const lignes = [];
  for (const n of noms) {
    try {
      let b = fs.readFileSync(path.join(JOURNAUX, n));
      if (n.endsWith('.gz')) b = zlib.gunzipSync(b);
      for (const l of b.toString('utf8').split('\n')) {
        const c = l.split('\t');
        if (c[1] === HOTE) lignes.push({ t: Date.parse(c[0]), code: c[2], meth: c[3], uri: c[4] || '', ua: c[6] || '', ip: c[7] || '' });
      }
    } catch {}
  }
  return lignes.sort((a, b) => a.t - b.t);
}

function appareil(ua) {
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua)) return 'iPad';
  if (/Android/.test(ua)) return /Mobile/.test(ua) ? 'Téléphone Android' : 'Tablette Android';
  if (/Macintosh/.test(ua)) return 'Mac';
  if (/Windows/.test(ua)) return 'PC Windows';
  if (/Linux/.test(ua)) return 'Linux';
  return 'Inconnu';
}

const CAPTURES = { 'claude-chat': 'Claude', 'sf-path': 'Salesforce', 'sf-pipeline': 'Salesforce', 'jira-board': 'Jira', 'jira-issue': 'Jira' };

function visites(lignes) {
  const proprio = new Set(lignes.filter((l) => l.uri.startsWith('/api/suivi') && l.code === '200').map((l) => l.ip));
  const parIp = new Map();
  for (const l of lignes) {
    if (proprio.has(l.ip) || EXCLUS.some((e) => l.ip.startsWith(e))) continue;
    if (l.uri.startsWith('/.well-known/') || l.uri.startsWith('/suivi') || l.uri.startsWith('/api/suivi')) continue;
    if (!parIp.has(l.ip)) parIp.set(l.ip, []);
    parIp.get(l.ip).push(l);
  }
  const lectures = [], apercus = [];
  for (const [ip, ls] of parIp) {
    const ua = ls.find((l) => l.ua && l.ua !== '-')?.ua || '';
    const robot = ROBOT.test(ua) || ls.every((l) => ROBOT.test(l.ua));
    // Passages : groupes de requêtes séparés de plus de 5 minutes.
    const passages = [];
    for (const l of ls) {
      const p = passages.at(-1);
      if (p && l.t - p.fin <= 5 * 60e3) p.fin = l.t; else passages.push({ debut: l.t, fin: l.t });
    }
    const captures = [...new Set(ls.filter((l) => l.uri.startsWith('/img/')).map((l) => l.uri.slice(5).replace(/\.\w+$/, '')))];
    const duree = ls.at(-1).t - ls[0].t;
    const v = {
      ip, appareil: appareil(ua), debut: ls[0].t, fin: ls.at(-1).t, duree, requetes: ls.length,
      passages: passages.map((p) => ({ debut: p.debut, fin: p.fin })),
      captures, modulesVus: [...new Set(captures.map((c) => CAPTURES[c]).filter(Boolean))],
      enregistre: ls.some((l) => l.meth === 'PUT' && l.uri === '/api/etat'),
    };
    // Une lecture : un vrai navigateur qui reste plus d'une minute, charge une capture ou enregistre quelque chose.
    if (!robot && (duree >= 60e3 || captures.length || v.enregistre)) lectures.push(v); else apercus.push({ ...v, robot });
  }
  lectures.sort((a, b) => b.fin - a.fin); apercus.sort((a, b) => b.fin - a.fin);
  return { lectures, apercus };
}

function progression(modules, etat) {
  const e = Object.assign({ chap: {}, quiz: {}, cartes: {}, prep: {} }, etat);
  const kc = (m, i) => `${m.id}-c${i}`, kq = (m, i) => `${m.id}-q${i}`, kv = (m, i) => `${m.id}-v${i}`;
  return {
    maj: e.majServeur || e.maj || null,
    notif: e.notif || null,
    preparation: Object.entries(e.prep).filter(([k, v]) => v && !k.startsWith('r')).length,
    poste: Object.entries(e.prep).filter(([k, v]) => v && k.startsWith('r')).length,
    modules: modules.map((m) => ({
      id: m.id, nom: m.nom,
      lecons: { total: m.chapitres.length, faites: m.chapitres.map((c, i) => e.chap[kc(m, i)] ? c.t : null).filter(Boolean) },
      quiz: { total: m.quiz.length, repondus: m.quiz.filter((_, i) => e.quiz[kq(m, i)] !== undefined).length, bons: m.quiz.filter((q, i) => e.quiz[kq(m, i)] === q.b).length },
      cartes: { total: m.vocab.length, sues: m.vocab.filter((_, i) => e.cartes[kv(m, i)] === 'ok').length, aRevoir: m.vocab.filter((_, i) => e.cartes[kv(m, i)] === 'revoir').length },
    })),
  };
}

let cache = { t: 0, val: null };
export function etatSuivi(ici, lireEtat, donnees) {
  if (Date.now() - cache.t < 15e3 && cache.val) return cache.val;
  let etat = {};
  try { etat = JSON.parse(lireEtat()); } catch {}
  let copies = 0;
  try { copies = fs.readdirSync(path.join(donnees, 'copies')).length; } catch {}
  const val = { genere: Date.now(), ...visites(lireJournal()), progression: progression(lireModules(ici), etat), copies };
  cache = { t: Date.now(), val };
  return val;
}

// supprimer.sh arrête pm2 : il tourne donc dans une unité systemd à part, pas comme enfant de ce processus.
export function lancerSuppression(ici) {
  const script = path.join(ici, 'supprimer.sh');
  const enfant = spawn('systemd-run', ['--unit', `cours-suppression-${Date.now()}`, '--collect', '/bin/bash', script],
    { detached: true, stdio: 'ignore' });
  enfant.unref();
}
