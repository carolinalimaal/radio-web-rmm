#!/usr/bin/env bash
# =====================================================================
#  Fonte da Rádio Web: lê a playlist, codifica e envia ao Icecast.
#
#  1. Converte cada música para um formato único (FLAC, 44,1 kHz, 16 bits, estéreo),
#     para que arquivos de formatos diferentes possam tocar em sequência.
#  2. Um FFmpeg lê a playlist em loop, em tempo real (-re), codifica em MP3
#     e envia ao Icecast, que distribui para os ouvintes.
# =====================================================================
set -u
ICECAST=${ICECAST_HOST:-icecast}:8000
SENHA=${SOURCE_PASSWORD:-hackme}
MUSICAS=${MUSIC_DIR:-/music}
CACHE=${CACHE_DIR:-/tmp/cache}
BITRATE=${BITRATE:-128k}
MOUNT=${MOUNT:-radio.mp3}
# Para testar sem servidor: SAIDA=arquivo.mp3 bash fonte.sh (grava 20 s)
SAIDA=${SAIDA:-icecast://source:${SENHA}@${ICECAST}/${MOUNT}}

log() { echo "[fonte $(date +%H:%M:%S)] $*"; }

# 1) Monta a playlist -------------------------------------------------
montar_playlist() {
    mkdir -p "$CACHE"
    : > "$CACHE/playlist.txt"
    local i=0
    while IFS= read -r -d '' f; do
        local conv
        conv=$(printf '%s/%04d.flac' "$CACHE" "$i")
        if ffmpeg -nostdin -loglevel error -y -i "$f" -vn -ar 44100 -ac 2 -sample_fmt s16 -c:a flac "$conv"; then
            echo "file '$conv'" >> "$CACHE/playlist.txt"
            log "  + $(basename "$f")"
            i=$((i + 1))
        else
            log "  ignorado (não é áudio válido): $(basename "$f")"
        fi
    done < <(find "$MUSICAS" -type f \( -iname '*.mp3' -o -iname '*.wav' -o -iname '*.flac' \
                -o -iname '*.ogg' -o -iname '*.m4a' -o -iname '*.aac' -o -iname '*.opus' \) -print0 | sort -z)
    QTD=$i
}

until log "Lendo músicas de $MUSICAS..."; montar_playlist; (( QTD > 0 )); do
    log "Nenhuma música encontrada. Coloque arquivos em ./musicas (tentando de novo em 10 s)."
    sleep 10
done
log "Playlist com $QTD música(s)."

# 2) Transmite ----------------------------------------------------------
if [[ "$SAIDA" != icecast://* ]]; then
    log "Modo teste: gravando 20 s em $SAIDA"
    exec ffmpeg -nostdin -loglevel warning -y -re -stream_loop -1 -f concat -safe 0 \
         -i "$CACHE/playlist.txt" -t 20 -c:a libmp3lame -b:a "$BITRATE" "$SAIDA"
fi

while true; do
    until curl -sf "http://${ICECAST}/status-json.xsl" > /dev/null; do
        log "Aguardando o Icecast..."
        sleep 2
    done
    log "Transmitindo em http://localhost:8000/${MOUNT} (MP3 ${BITRATE})"
    ffmpeg -nostdin -loglevel warning \
        -re -stream_loop -1 -f concat -safe 0 -i "$CACHE/playlist.txt" \
        -c:a libmp3lame -b:a "$BITRATE" \
        -content_type audio/mpeg -ice_name "Radio Web UFPA" \
        -f mp3 "$SAIDA"
    log "Transmissão interrompida. Reconectando em 3 s..."
    sleep 3
done
