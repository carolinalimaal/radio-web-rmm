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
#  3. Para medir a latência, mistura à música um bip curto a cada 10 s
#     e começa a transmissão num minuto cheio do relógio: o bip n sai
#     no instante n·10 s (às :00, :10, :20 ... de cada minuto).
#     O FFmpeg leva ~0,1 s para começar de fato; esse atraso é medido pela
#     hora real gravada no HLS e publicado em $HLS_DIR/inicio.json para a página.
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
BIP_VOLUME=${BIP_VOLUME:-0.2}   # volume do bip de latência (0 = sem bip; 1 = volume máximo)
# Para testar sem servidor: SAIDA=arquivo.mp3 bash fonte.sh (grava 20 s)
SAIDA=${SAIDA:-icecast://source:${SENHA}@${ICECAST}/${MOUNT}}

log() { echo "[fonte $(date +%H:%M:%S)] $*"; }

# Dorme até o próximo minuto cheio do relógio (ex.: 22:15:00.000).
# Deixa em MINUTO_MS o horário desse minuto (ms desde 1970).
esperar_minuto_cheio() {
    local ms=$(( $(date +%s%N) / 1000000 ))        # agora, em milissegundos
    local espera=$(( 60000 - ms % 60000 ))         # quanto falta para o minuto virar
    MINUTO_MS=$(( ms + espera ))
    log "Aguardando o minuto cheio ($(( espera / 1000 )) s) para alinhar os bips ao relógio..."
    sleep "$(( espera / 1000 )).$(printf '%03d' $(( espera % 1000 )))"
}

# Registra a hora REAL em que o áudio começou (roda em paralelo ao FFmpeg).
# Com program_date_time, o HLS grava a hora de início de cada segmento; a do
# segmento 0 é o início da transmissão. A página lê inicio.json para saber quando
# cada bip saiu: bip n = inicio_ms + n·10 s.
registrar_inicio() {
    local lista="$HLS_DIR/128k/index.m3u8" pdt inicio
    for _ in $(seq 40); do                          # tenta por até 20 s
        sleep 0.5
        grep -q '^#EXT-X-MEDIA-SEQUENCE:0$' "$lista" 2>/dev/null || continue   # ainda sem o segmento 0
        pdt=$(grep -m1 '^#EXT-X-PROGRAM-DATE-TIME:' "$lista" | cut -d: -f2-)
        [ -n "$pdt" ] || continue
        inicio=$(date -d "$pdt" +%s%3N)
        echo "{\"inicio_ms\": $inicio, \"bip_volume\": $BIP_VOLUME}" > "$HLS_DIR/inicio.tmp"
        mv "$HLS_DIR/inicio.tmp" "$HLS_DIR/inicio.json"   # troca de uma vez (a página nunca lê pela metade)
        log "Áudio começou $(( inicio - MINUTO_MS )) ms depois do minuto cheio (registrado em inicio.json)"
        return
    done
    log "Aviso: não foi possível ler a hora real de início (a latência fica sem essa correção)"
}

# Bip de latência (fórmula do som, em função do tempo t do áudio, em segundos):
#   m = mod(t,10)                       posição dentro do intervalo de 10 s
#   lt(m,0.12)                          toca só nos primeiros 120 ms de cada intervalo
#   sin(PI*m/0.12)                      envelope suave (sobe e desce, sem estalo)
#   2000+300*mod(floor(t/10),6)         frequência do bip n: 2000, 2300, 2600, 2900, 3200, 3500 Hz
#                                       (identifica o segundo do minuto: :00 -> 2000 Hz, :50 -> 3500 Hz)
#   Máximo de 3500 Hz porque o AAC 32 kbps corta as frequências acima de ~4 kHz.
BIP="${BIP_VOLUME}*lt(mod(t\,10)\,0.12)*sin(PI*mod(t\,10)/0.12)*sin(2*PI*(2000+300*mod(floor(t/10)\,6))*t)"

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

    esperar_minuto_cheio
    log "Transmitindo em http://localhost:8000/${MOUNT} (MP3 ${BITRATE})"
    log "HLS em $HLS_DIR/master.m3u8 (AAC 128/64/32 kbps, segmentos de ${SEG} s)"
    log "Bip de latência a cada 10 s (volume ${BIP_VOLUME})"
    registrar_inicio &
    #  Entrada: playlist em loop, em tempo real.
    #    -threads 1: o decodificador de FLAC usa 1 thread. Com várias, ele decodifica um
    #    quadro (~0,1 s) por núcleo em paralelo e só solta o áudio com a fila cheia:
    #    numa CPU de 12 núcleos, isso atrasava toda a rádio em ~1,25 s.
    #  aevalsrc: gera o bip; amix: soma o bip à música (normalize=0: não abaixa o volume da música)
    #  asplit: 4 cópias idênticas do áudio -> [mp3] [a128] [a64] [a32]
    #  Saída 1: [mp3] -> MP3 -> Icecast
    #  Saída 2: [a128] [a64] [a32] -> AAC -> HLS
    #    -var_stream_map: cada cópia vira uma variante (pasta 128k, 64k, 32k)
    #    -master_pl_name: playlist mestre listando as 3 variantes e seus bitrates
    #    delete_segments: apaga os segmentos que saíram da janela
    #    program_date_time: grava a hora real de cada segmento (início real da transmissão)
    ffmpeg -nostdin -loglevel warning \
        -re -stream_loop -1 -f concat -safe 0 -threads 1 -i "$CACHE/playlist.txt" \
        -filter_complex "aevalsrc=exprs=${BIP}:sample_rate=44100:channel_layout=stereo[bip];
                         [0:a][bip]amix=inputs=2:duration=first:normalize=0,
                         asplit=4[mp3][a128][a64][a32]" \
        \
        -map "[mp3]" -c:a libmp3lame -b:a "$BITRATE" \
        -content_type audio/mpeg -ice_name "Radio Web UFPA" \
        -f mp3 "$SAIDA" \
        \
        -map "[a128]" -map "[a64]" -map "[a32]" \
        -c:a aac -b:a:0 128k -b:a:1 64k -b:a:2 32k \
        -f hls -hls_time "$SEG" -hls_list_size "$JANELA" \
        -hls_flags delete_segments+independent_segments+program_date_time \
        -var_stream_map "a:0,name:128k a:1,name:64k a:2,name:32k" \
        -master_pl_name master.m3u8 \
        -hls_segment_filename "$HLS_DIR/%v/seg_%05d.ts" \
        "$HLS_DIR/%v/index.m3u8"
    log "Transmissão interrompida. Reconectando em 3 s..."
    sleep 3
done
