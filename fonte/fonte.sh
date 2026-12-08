#!/usr/bin/env bash
# =====================================================================
#  Fonte da Rádio Web: lê a playlist, codifica e envia ao Icecast.
#
#  1. Converte cada música para um formato único (FLAC, 44,1 kHz, 16 bits, estéreo),
#     para que arquivos de formatos diferentes possam tocar em sequência.
#  2. Um único FFmpeg lê a playlist em loop, em tempo real (-re), divide o
#     áudio em 4 cópias (asplit) e gera, ao mesmo tempo:
#       - MP3 128 kbps contínuo, enviado ao Icecast (rádio clássica);
#       - HLS com 3 versões AAC (128, 64 e 32 kbps), gravado em $HLS_DIR.
#     Como sai tudo do mesmo processo, as versões ficam sincronizadas.
# =====================================================================
set -u
ICECAST=${ICECAST_HOST:-icecast}:8000
SENHA=${SOURCE_PASSWORD:-hackme}
MUSICAS=${MUSIC_DIR:-/music}
CACHE=${CACHE_DIR:-/tmp/cache}
BITRATE=${BITRATE:-128k}
MOUNT=${MOUNT:-radio.mp3}
HLS_DIR=${HLS_DIR:-/hls}     # pasta compartilhada com o Nginx
SEG=2                        # duração de cada segmento HLS (s)
JANELA=6                     # segmentos listados na playlist (os antigos são apagados)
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
    # Começa o HLS do zero (segmentos de uma transmissão anterior não servem mais)
    rm -rf "${HLS_DIR:?}"/*
    mkdir -p "$HLS_DIR"/128k "$HLS_DIR"/64k "$HLS_DIR"/32k

    log "Transmitindo em http://localhost:8000/${MOUNT} (MP3 ${BITRATE})"
    log "HLS em $HLS_DIR/master.m3u8 (AAC 128/64/32 kbps, segmentos de ${SEG} s)"
    #  Entrada: playlist em loop, em tempo real.
    #  asplit: 4 cópias idênticas do áudio -> [mp3] [a128] [a64] [a32]
    #  Saída 1: [mp3] -> MP3 -> Icecast
    #  Saída 2: [a128] [a64] [a32] -> AAC -> HLS
    #    -var_stream_map: cada cópia vira uma variante (pasta 128k, 64k, 32k)
    #    -master_pl_name: playlist mestre listando as 3 variantes e seus bitrates
    #    delete_segments: apaga os segmentos que saíram da janela
    ffmpeg -nostdin -loglevel warning \
        -re -stream_loop -1 -f concat -safe 0 -i "$CACHE/playlist.txt" \
        -filter_complex "[0:a]asplit=4[mp3][a128][a64][a32]" \
        \
        -map "[mp3]" -c:a libmp3lame -b:a "$BITRATE" \
        -content_type audio/mpeg -ice_name "Radio Web UFPA" \
        -f mp3 "$SAIDA" \
        \
        -map "[a128]" -map "[a64]" -map "[a32]" \
        -c:a aac -b:a:0 128k -b:a:1 64k -b:a:2 32k \
        -f hls -hls_time "$SEG" -hls_list_size "$JANELA" \
        -hls_flags delete_segments+independent_segments \
        -var_stream_map "a:0,name:128k a:1,name:64k a:2,name:32k" \
        -master_pl_name master.m3u8 \
        -hls_segment_filename "$HLS_DIR/%v/seg_%05d.ts" \
        "$HLS_DIR/%v/index.m3u8"
    log "Transmissão interrompida. Reconectando em 3 s..."
    sleep 3
done
