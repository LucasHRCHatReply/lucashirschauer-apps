# Cours d'entretien — Claude, Salesforce, Jira, OMNIA

Page temporaire : https://cours.lucashirschauer.fr/ (sans mot de passe).

- `public/index.html` : la page entière (un seul fichier).
- `cours.mjs` : petit serveur Node sans dépendance ; garde la progression dans `/var/lib/cours-entretien/etat.json` (+ copies de secours).

## Installer (déjà fait le 26/11/2026)

    scp -r serveur/cours root@31.97.156.179:/srv/cours-entretien
    cd /srv/cours-entretien && PORT=8260 pm2 start cours.mjs --name cours-entretien && pm2 save
    bash /home/lucas/chantiers/domaine/nouveau-site-root.sh cours port 8260

## Supprimer quand il ne sert plus

    ssh -i ~/.ssh/hostinger_vps root@31.97.156.179 'bash /srv/cours-entretien/supprimer.sh'

Puis effacer ce dossier `serveur/cours` du dépôt.
