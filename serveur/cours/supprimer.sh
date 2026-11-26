#!/bin/bash
# Supprime entièrement le cours d'entretien (cours.lucashirschauer.fr) du VPS. À LANCER EN ROOT :
#   bash /srv/cours-entretien/supprimer.sh
# Arrête le service pm2, retire le site nginx et le nom du certificat commun, efface le code et la progression.
set -uo pipefail
[ "$(id -u)" = 0 ] || { echo "À lancer en root"; exit 1; }
H=cours.lucashirschauer.fr; F=/etc/nginx/lucashirschauer.d/cours.conf
# La progression finale et le relevé des visites sont gardés dans /root avant tout effacement.
A=/root/cours-entretien-archive; mkdir -p "$A"; J=$(date +%Y%m%d-%H%M%S)
[ -d /var/lib/cours-entretien ] && tar czf "$A/donnees-$J.tgz" -C /var/lib cours-entretien
zcat -f /var/log/nginx/visites.log* 2>/dev/null | awk -F'\t' -v h="$H" '$2==h' > "$A/visites-$J.tsv"
pm2 delete cours-entretien 2>/dev/null; pm2 save
if [ -e "$F" ]; then
  tar czf "/root/nginx.avant-suppression-cours-$(date +%Y%m%d-%H%M%S).tgz" -C /etc nginx
  rm -f "$F"; nginx -t && systemctl reload nginx
fi
DOMS=$(certbot certificates --cert-name lucashirschauer.fr 2>/dev/null | sed -n 's/^ *Domains: //p')
if echo " $DOMS " | grep -q " $H "; then
  D=""; for n in $DOMS; do [ "$n" = "$H" ] || D="$D -d $n"; done
  certbot certonly --webroot -w /var/www/acme --cert-name lucashirschauer.fr $D --non-interactive --force-renewal --deploy-hook "systemctl reload nginx" \
    || echo "  certificat non réduit (sans gravité : le nom reste couvert, le site n'existe plus)"
fi
rm -rf /var/lib/cours-entretien /srv/cours-entretien
echo "  ✔ cours supprimé ; https://$H/ ne sert plus rien"
