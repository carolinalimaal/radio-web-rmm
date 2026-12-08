#!/bin/sh
# Gera o icecast.xml a partir do modelo, copia a página da rádio para a pasta
# web do Icecast e inicia o servidor como usuário comum (o Icecast não roda como root).
set -e
WEBROOT=$(dirname "$(find /usr/share -name status-json.xsl | head -1)")
ADMINROOT=$(dirname "$(find /usr/share -name listclients.xsl | head -1)")
CONF=/etc/icecast-run/icecast.xml     # fora do /tmp de propósito (ver nota no README)

mkdir -p /etc/icecast-run /var/log/icecast-radio
rm -f "$CONF"
sed -e "s|__SOURCE_PASSWORD__|${SOURCE_PASSWORD:-hackme}|" \
    -e "s|__ADMIN_PASSWORD__|${ADMIN_PASSWORD:-hackmeadmin}|" \
    -e "s|__WEBROOT__|${WEBROOT}|" \
    -e "s|__ADMINROOT__|${ADMINROOT}|" \
    /etc/icecast/icecast.xml.tpl > "$CONF"
chmod 644 "$CONF"
chown -R nobody /var/log/icecast-radio

# Página da rádio: http://localhost:8000/radio.html
cp /web/* "$WEBROOT"/

echo "[icecast] iniciando (página em http://localhost:8000/radio.html)"
exec su -s /bin/sh nobody -c "icecast -c $CONF"
