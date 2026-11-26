# Cours d'entretien — Claude, Salesforce, Jira, OMNIA

Page temporaire : https://cours.lucashirschauer.fr/ (sans mot de passe, `noindex`).
Suivi privé : https://cours.lucashirschauer.fr/suivi#<clé> — la clé est dans `/srv/cours-entretien/.cle-suivi` sur le VPS (jamais commitée).

- `public/index.html` : le cours entier (un seul fichier : leçons, quiz, cartes, préparation).
- `public/img/` : les captures réelles (Claude, Salesforce, Jira).
- `cours.mjs` : petit serveur Node sans dépendance ; garde la progression dans `/var/lib/cours-entretien/etat.json` (+ copies de secours).
- `suivi.mjs` + `public/suivi.html` : qui a lu (journal nginx `visites.log`, robots et propriétaire écartés) et la progression par module ; bouton « Tout supprimer » (taper SUPPRIMER).
- `supprimer.sh` : garde une copie de la progression et des visites dans `/root/cours-entretien-archive/`, puis arrête pm2, retire le site nginx et son certificat, efface les données.

## Installer ou réinstaller

    scp -r cours root@31.97.156.179:/srv/cours-entretien
    cd /srv/cours-entretien && PORT=8260 pm2 start cours.mjs --name cours-entretien && pm2 save
    bash /home/lucas/chantiers/domaine/nouveau-site-root.sh cours port 8260

Essai local sans rien effacer : `PORT=8261 DONNEES=/tmp/d JOURNAUX=/tmp/j SUPPRESSION_ESSAI=1 node cours.mjs`.

## Supprimer quand il ne sert plus

Depuis la page de suivi (bouton « Tout supprimer »), ou :

    ssh -i ~/.ssh/hostinger_vps root@31.97.156.179 'bash /srv/cours-entretien/supprimer.sh'

Le code reste archivé dans le dépôt privé `LucasHRCHatReply/cours-entretien-jeanne`.
