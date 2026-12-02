# Déployer sur le VPS (préparé, non lancé)

Objectif : construire ce dépôt (Astro) sur le VPS, servir `dist/` en HTTPS et le tenir à jour à chaque push. Le site n'est
plus servable tel quel depuis la racine du dépôt (GitHub Pages ne convient plus : il faut une construction).

**Nom (23/11/2026).** Le dépôt s'appelle `lucashirschauer-apps` (ex-`lucashi-apps`, que GitHub redirige). Sur le VPS, les noms
techniques gardent l'ancien nom (`/srv/lucashi-apps`, `/etc/lucashi-apps.env`, `lucashi-apps-maj`, conf nginx `lucashi-apps`) :
invisibles du public, ils ne se renomment qu'avec un accord, car il faut toucher nginx.

**Pré-requis : Node 22 ou plus (avec npm) sur le VPS.** Adresse et indexation se règlent dans `/etc/lucashi-apps.env`
(`SITE_URL`, `INDEXABLE`) ; tant que `INDEXABLE` n'est pas `true`, chaque page porte `noindex` et `robots.txt` interdit tout.

Rien de ce qui suit n'a été exécuté. Le script se lance **sur** le VPS, en root, et ne modifie rien sans qu'on le demande.

## 1. Se connecter

La clé SSH de Lucas doit d'abord être autorisée sur le VPS (panneau Hostinger › VPS › Clés SSH). Ensuite :

```
ssh root@<IP>
```

## 2. État des lieux (lecture seule)

```
curl -fsSL https://raw.githubusercontent.com/LucasHRCHatReply/lucashirschauer-apps/main/deploiement/vps.sh | bash -s etat
```

Il liste le système, les ports en écoute, les services, Docker, les serveurs web déjà présents, le pare-feu, la config ssh
et les tâches planifiées. À lire en entier avant la suite : si les ports 80 ou 443 servent déjà quelque chose, l'étape 3
refuse et rien n'est touché.

## 3. Installer Caddy et le site

L'hôte provisoire est `<IP-avec-tirets>.sslip.io` (par exemple l'IP 1.2.3.4 donne `1-2-3-4.sslip.io`) ; il est résolu sans
DNS. `app.lucashirschauer.fr` s'ajoute dans la même commande : son certificat s'émettra dès que le DNS pointera sur le VPS.

```
curl -fsSL https://raw.githubusercontent.com/LucasHRCHatReply/lucashirschauer-apps/main/deploiement/vps.sh -o vps.sh
bash vps.sh installer <IP-avec-tirets>.sslip.io app.lucashirschauer.fr
```

Il installe Caddy (dépôt officiel), clone ce dépôt dans `/srv/lucashi-apps`, écrit `/etc/caddy/sites/lucashi-apps.caddy`
(sans toucher aux autres sites : une ligne `import sites/*` est ajoutée au Caddyfile, une copie est gardée en
`Caddyfile.avant-lucashi`), sert `dist/` (le dépôt lui-même n'est pas exposé), relaie `/api/compte` vers le compteur, puis active un timer systemd qui
met à jour et reconstruit toutes les 2 minutes : chaque push est en ligne dans les 2 minutes.

### Variante : nginx tient déjà 80 et 443

`installer` refuse alors de toucher à quoi que ce soit. Sur un VPS qui sert déjà d'autres sites par nginx et Certbot :

```
bash vps.sh installer-nginx <hôte>
```

Il ajoute un seul site statique, `/etc/nginx/sites-available/lucashi-apps` (racine `dist/`, proxy `/api/compte`), demande son certificat
à Certbot avec redirection HTTP → HTTPS, et active le même timer de mise à jour. Les autres sites ne sont pas modifiés.
C'est la variante en service sur le VPS Hostinger : `https://apps.srv875929.hstgr.cloud` (16/10/2026).

### Passer un site déjà installé à Astro (`migrer-astro`)

Le VPS Hostinger sert encore la racine du dépôt (nginx, avant Astro). Ordre à suivre, pour qu'aucune page ne casse :

```
ssh root@<IP>
systemctl stop lucashi-apps-maj.timer                 # plus de git pull pendant la bascule
# (poussez main depuis le Mac)
curl -fsSL https://raw.githubusercontent.com/LucasHRCHatReply/lucashirschauer-apps/main/deploiement/vps.sh -o vps.sh
bash vps.sh migrer-astro
```

`migrer-astro` : vérifie Node 22, écrit `/etc/lucashi-apps.env` (adresse lue dans la conf nginx, `INDEXABLE=false`), installe
`/usr/local/bin/lucashi-apps-maj`, garde une copie `lucashi-apps.avant-astro`, remplace la racine par `dist/`, ajoute
`location /api/compte` (vers `127.0.0.1:8240`, le compteur), construit une première fois, recharge nginx, relance le timer.
Retour arrière : recopier `lucashi-apps.avant-astro` sur la conf et recharger nginx.

La mise à jour (timer, toutes les 2 minutes) fait `git pull` ; si HEAD a changé (ou si `dist/` manque), `nice -n 15 npm ci`
puis `npm run build` dans `dist.new/`, échangé d'un coup avec `dist/`.

Passage en production (quand `app.lucashirschauer.fr` pointe sur le VPS) : dans `/etc/lucashi-apps.env`, `SITE_URL=https://app.lucashirschauer.fr`
et `INDEXABLE=true`, puis `/usr/local/bin/lucashi-apps-maj` après avoir supprimé `dist/` (ou pousser un commit).

## 3 bis. Outils automatiques : fichiers lourds, serveur arnaque, multi-fil (21/10/2026)

Ajouté à la main sur le VPS Hostinger (pas encore dans `vps.sh`) ; copie de la conf d'avant : `/etc/nginx/lucashi-apps.avant-vague2`.

Fichiers lourds (> 5 Mo, jamais dans Git) : chaque outil qui en a fournit `src/outils/<id>/lourds.sh` (URL épinglée + sha256).

```
bash src/outils/vocal-texte/lourds.sh  /srv/lucashi-lourds/vocal-texte    # Whisper base q8 + onnxruntime, 97 Mo
bash src/outils/video-legere/lourds.sh /srv/lucashi-lourds/video-legere   # ffmpeg-core.wasm, 31 Mo (repli seulement)
```

Serveur arnaque (pm2, Node 22 à part) :

```
mkdir -p /var/lib/lucashi-arnaque
cd /srv/lucashi-apps/serveur/arnaque
PORT=8241 DONNEES=/var/lib/lucashi-arnaque pm2 start arnaque.mjs --name lucashi-arnaque --interpreter /opt/node22/bin/node
pm2 save
```

Blocs nginx, à côté de `location /api/compte` :

```
location /api/arnaque { proxy_pass http://127.0.0.1:8241; proxy_set_header X-Real-IP $remote_addr; client_max_body_size 24k; proxy_read_timeout 25s; }
location /lourds/ { alias /srv/lucashi-lourds/; types { application/wasm wasm; text/javascript mjs js; application/json json; } default_type application/octet-stream; add_header Cache-Control "public, max-age=2592000"; add_header X-Content-Type-Options nosniff always; add_header Cross-Origin-Resource-Policy same-origin always; add_header Cross-Origin-Embedder-Policy require-corp always; }
location ~ ^/(outils/vocal-en-texte|en/tools/voice-note-to-text)/ { add_header Cross-Origin-Opener-Policy same-origin always; add_header Cross-Origin-Embedder-Policy require-corp always; add_header X-Content-Type-Options nosniff always; add_header Referrer-Policy strict-origin-when-cross-origin always; try_files $uri $uri/ $uri.html =404; }
```

et, dans `location /_astro/` **et** `location /outils-assets/`, `add_header Cross-Origin-Embedder-Policy require-corp always; add_header Cross-Origin-Resource-Policy same-origin always;` (les workers de la page vocal doivent porter COEP ; sans lui sur `/outils-assets/`, Chromium bloque le worker : `ERR_BLOCKED_BY_RESPONSE`, vu le 21/10).
COOP/COEP isolent la page vocal (`crossOriginIsolated`) : onnxruntime peut alors calculer sur plusieurs fils. Le motif de `location` n'a pas de `$` final : `try_files` redirige en interne vers `index.html`, qui doit rester dans le bloc.

## Diagnostic du 02/12/2026 : `/apps.json` répond 404 en ligne

**Cause.** `app.lucashirschauer.fr` n'est plus servi par ce dépôt (nginx sur `dist/`) mais par la vitrine Next.js de `constellation-payload`
(en-têtes de réponse `x-constellation: vitrine`, `x-middleware-rewrite: /apps/apps.json`, `x-powered-by: Next.js`). Dans la vitrine, `src/proxy.ts`
n'envoie vers la sortie Astro (`app/statique-apps/[[...chemin]]/route.ts`) que les chemins `outils`, `en/tools`, `_astro`, `outils-assets`, `assets` et
les trois fichiers `orchestrateur/orchestrateur.{zip,version,zip.sha256}`. Tout autre chemin devient `/apps/<chemin>`, une page Payload : `apps.json`
n'en est pas une, d'où le 404. Le fichier existe pourtant : `public/apps.json` est copié dans `dist/apps.json` par `npm run build` (vérifié le 02/12).

Preuves (lecture seule, 02/12/2026) :

```
curl -sI https://app.lucashirschauer.fr/apps.json         # HTTP/2 404, x-constellation: vitrine, x-middleware-rewrite: /apps/apps.json
curl -s -o /dev/null -w '%{http_code}\n' https://app.lucashirschauer.fr/assets/app.js   # 200 (chemin autorisé)
curl -s -o /dev/null -w '%{http_code}\n' https://app.lucashirschauer.fr/pince/captures/panneau-clair.jpg   # 404 (même cause)
curl -sI https://app.lucashirschauer.fr/pince/            # HTTP/2 308, location: /pince (redirection de la vitrine, pas de ce dépôt)
```

Le 308 sur `/pince/` est la suppression de la barre finale par Next.js : sans rapport avec le 404. L'ancienne adresse `apps.srv875929.hstgr.cloud` ne répond plus
(erreur TLS « unrecognized name » le 02/12) : la phrase « répond toujours » plus haut est périmée.

**Correction (dans `constellation-payload`, à faire par son propriétaire, non appliquée ici).** Dans `apps/vitrine/src/proxy.ts`, ajouter `apps\.json` au motif de la
branche `code === 'apps'` ; dans `apps/vitrine/src/app/statique-apps/[[...chemin]]/route.ts`, ajouter `apps\.json$` à `AUTORISE` (et un `.json` est déjà dans `TYPES`).
Puis relancer `deploiement/apps-outils.sh` : la sortie `contenus/apps-outils/dist/` est reconstruite depuis `main` de ce dépôt et contient `apps.json`.
Ajouter aussi un en-tête `access-control-allow-origin: *` si une page web doit lire le catalogue (Relève, app native, n'en a pas besoin).

**Variante sans toucher à la vitrine (sur le VPS, en root).** Dans le bloc `server { server_name app.lucashirschauer.fr; ... }` de `/etc/nginx/sites-available/lucashirschauer`, avant `location /` :

```
location = /apps.json { alias /srv/lucashi-apps/dist/apps.json; default_type application/json; add_header Cache-Control "public, max-age=300"; }
```

puis `nginx -t && systemctl reload nginx`. À vérifier d'abord que ce fichier existe et reste à jour : `ls -l /srv/lucashi-apps/dist/apps.json` et
`systemctl is-active lucashi-apps-maj.timer` (non vérifié depuis le Mac : le VPS n'a pas été interrogé).

Contrôle après correction : `curl -s https://app.lucashirschauer.fr/apps.json | python3 -c "import json,sys; print(len(json.load(sys.stdin)['apps']))"` doit afficher 21.

## 4. Pare-feu (étape à part)

```
bash vps.sh pare-feu
```

ufw : tout entrant refusé sauf le port ssh réel (lu dans `sshd -T`), 80 et 443. À ne lancer qu'après avoir lu l'état des
lieux : un autre service qui écoute sur un autre port serait coupé de l'extérieur.

## 5. DNS

Quand `app.lucashirschauer.fr` doit pointer sur le VPS : OVH : le joker `*` de lucashirschauer.fr pointe déjà sur le VPS (19/11/2026) ; plus rien à créer (ancienne note : à la
place du CNAME vers GitHub Pages, qui se supprime). Contrôle : `dig +short app.lucashirschauer.fr`, puis
`curl -sI https://app.lucashirschauer.fr | head -1`.

## Vérifier et défaire

- Site : `curl -sI https://<hôte> | head -1` (attendu : `HTTP/2 200`) ; mises à jour : `systemctl list-timers lucashi-apps-maj.timer`.
- Journal Caddy : `journalctl -u caddy -n 50`.
- Retirer le site : `rm /etc/caddy/sites/lucashi-apps.caddy && systemctl reload caddy`, puis
  `systemctl disable --now lucashi-apps-maj.timer`.

Le nom `<IP>.sslip.io` contient l'IP du VPS : elle n'est volontairement pas écrite dans ce dépôt public.
