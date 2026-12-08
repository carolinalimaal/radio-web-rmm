# Rádio Web — Redes Multimídia - UFPA

Rádio Web ao vivo que toca uma playlist em loop e transmite o mesmo áudio de duas formas:

- **MP3 contínuo (Icecast):** a rádio Web clássica, um fluxo só, sem adaptação;
- **HLS adaptativo (AAC 128/64/32 kbps):** o player (cliente) escolhe a versão conforme a rede.

Pergunta técnica do trabalho: *a adaptação de bitrate reduz os travamentos quando a rede piora, e qual o custo disso em qualidade (bitrate), consumo de banda e latência?*

## Arquitetura

```
./musicas ──► fonte (FFmpeg) ──┬──► Icecast ──────────────┐  MP3 contínuo (/radio.mp3)
              lê em tempo real │                          │
              (-re) e divide o └──► segmentos HLS ──────► Nginx ──► navegador
              áudio (asplit)        AAC 128/64/32 kbps    │  (/hls/master.m3u8)
                                    2 s cada              └─ página da rádio (/)
```

| Peça | Papel | Arquivo |
|---|---|---|
| **fonte** | Lê as músicas e, num único FFmpeg, gera o MP3 (enviado ao Icecast) e o HLS em 3 bitrates. Mistura um bip a cada 10 s para medir a latência | `fonte/fonte.sh` |
| **icecast** | Servidor de streaming: recebe o MP3 da fonte e entrega uma cópia a cada ouvinte | `icecast/icecast.xml.tpl` |
| **nginx** | Porta de entrada única: serve a página e o HLS, repassa `/radio.mp3` ao Icecast e informa a hora do servidor em `/time` | `nginx/radio.conf` |
| **página** | Player com seletor de qualidade, informações da conexão e histórico de eventos (hls.js) | `web/` |
| **tunel** | Link público na Internet (Cloudflare), opcional | `docker-compose.yml` |

## Primeira configuração

Pré-requisito: Docker (Docker Desktop no Windows/Mac).

```bash
cp .env.example .env    # depois, troque as senhas no .env (só letras e números)
```

Coloque as músicas (`.mp3`, `.wav`, `.flac`, `.ogg`, `.m4a`) na pasta `./musicas`.

Na primeira vez, ligue com `--build` para construir as imagens:

```bash
docker compose up -d --build
```

## Rodar localmente

### Ligar

```bash
docker compose up -d
```

A fonte converte as músicas e **espera o próximo minuto cheio** do relógio para começar a
transmitir (até 1 min), porque os bips de latência ficam alinhados ao relógio. Para acompanhar:

```bash
docker compose logs -f fonte    # Ctrl+C sai do log (a rádio continua no ar)
```

Quando aparecer `Transmitindo em ...`, abra:

- http://localhost:8000: a rádio (clique em **Ouvir**);
- http://localhost:8000/hls/master.m3u8: playlist mestre do HLS (abre direto no VLC ou no Safari);
- http://localhost:8001: página de status do Icecast (mostra os ouvintes conectados).

Outros computadores na mesma rede acessam por `http://IP-DA-MÁQUINA:8000`.

### Desligar

```bash
docker compose down
```

Se o túnel estiver ligado, use o comando da seção do túnel: este não o desliga.

### Depois de mudar algo

- **Músicas novas na pasta:** `docker compose restart fonte`.
- **Mudança no `.env`:** `docker compose up -d` (recria só o que mudou).
- **Mudança na página (`web/`):** basta recarregar a página.
- **Mudança no `nginx/radio.conf`:** `docker compose restart nginx`.
- **Mudança na fonte ou no Icecast:** `docker compose up -d --build`.

## Link público (túnel Cloudflare)

Para a rádio ser acessada de qualquer rede (inclusive 4G), sobe-se também o túnel. Ele aponta
para o Nginx, então a rádio inteira (página, HLS e MP3) fica no endereço público.

### Ligar

```bash
docker compose --profile publico up -d
docker compose logs tunel | grep trycloudflare
```

O segundo comando mostra o link, por exemplo `https://palavras-aleatorias.trycloudflare.com`.
Se não mostrar nada, espere alguns segundos e rode de novo.

- O link **muda toda vez que o túnel reinicia**.
- Como no uso local, a transmissão só começa no minuto cheio seguinte.

### Desligar

Só o túnel (a rádio continua no ar localmente):

```bash
docker compose --profile publico stop tunel
```

Tudo, túnel incluído:

```bash
docker compose --profile publico down
```

Sem o `--profile publico`, o `down` **não** derruba o túnel.

## Usando a página

- **Ouvir / Parar:** a rádio é ao vivo, então não há pausa. Parar desconecta e Ouvir
  reconecta no ponto atual da transmissão.
- **Qualidade:**
  - **Automática:** HLS adaptativo, o player escolhe a versão conforme a rede;
  - **AAC 128 / 64 / 32 kbps:** HLS com a versão fixa;
  - **MP3 128 kbps · Icecast:** fluxo contínuo, sem adaptação.
- **Informações:** qualidade atual, buffer (áudio já baixado que falta tocar), latência e
  banda estimada pelo player.
- **Histórico:** registra com horário os travamentos (início, fim e duração), as trocas de
  qualidade e as latências medidas. Cada sessão termina com um resumo (travamentos, tempo
  travado, trocas, bitrate médio, dados recebidos e latência média). **Baixar CSV** salva tudo.

No Chrome, Firefox e Edge o HLS toca pelo hls.js. No Safari e no iPhone, pelo HLS nativo do
navegador, que não informa a qualidade nem permite medir a latência.

## Medições

### Bitrate real e consumo de banda

Com a rádio no ar, mede as 4 versões ao mesmo tempo (mesmo trecho de música):

```bash
python3 medicao/bitrate.py                  # 60 s em http://localhost:8000
python3 medicao/bitrate.py --segundos 120   # medição mais longa
python3 medicao/bitrate.py --url https://palavras-aleatorias.trycloudflare.com
```

Mostra, para cada versão, o **bitrate real** (bytes × 8 ÷ tempo) comparado ao nominal, o
**consumo por hora** de um ouvinte e a **banda de saída do servidor** para 1, 10, 50 e 100
ouvintes. O resultado é salvo em `medicao/resultados/` (CSV).

### Latência

A fonte mistura à música um **bip curto (120 ms) a cada 10 s**, começando num minuto cheio do
relógio. A frequência indica o segundo do minuto (:00 → 2000 Hz … :50 → 3500 Hz, de 300 em 300 Hz).
A página sincroniza o relógio com o servidor (`/time`, no estilo do NTP), reconhece os bips com
a Web Audio API e calcula `latência = hora em que o bip tocou − hora em que saiu da fonte`.

- O FFmpeg começa ~0,1 s depois do minuto cheio. A fonte mede esse atraso pela hora real
  gravada no HLS (`PROGRAM-DATE-TIME`) e o publica em `/hls/inicio.json`; a página o desconta.
- No HLS, cada medição é **conferida** por um caminho independente: o relógio do próprio HLS.
  A diferença média aparece no resumo da sessão (nos testes, 13 a 34 ms).
- Uma latência só é registrada quando dois bips seguidos concordam.
- A aba precisa ficar **visível** durante a medição.
- Volume do bip: `BIP_VOLUME` no `.env` (0 desliga; 0.2 é o recomendado).

### Experimento principal (banda limitada)

1. Toque ~3 min em cada modo: **Automático**, **AAC 128 fixo** e **MP3 Icecast**.
2. Limite a banda no Chrome: DevTools (F12) → Network → perfil personalizado de **80 kbps**.
3. Repita os três modos com a banda limitada.
4. Anote o resumo de cada sessão no histórico (ou baixe o CSV).

Os resultados de 08/12/2026 estão em
[`medicao/resultados/experimento-2026-12-08.md`](medicao/resultados/experimento-2026-12-08.md).

## Por que é "ao vivo"

- A fonte usa `-re`: o FFmpeg lê o áudio **na velocidade real** de reprodução, e não o mais
  rápido possível. Assim o Icecast e o HLS recebem áudio como numa transmissão ao vivo.
- O Icecast **não guarda o passado**: quem conecta recebe o ponto atual da transmissão
  (mais uma pequena rajada inicial, `burst-size`, para o player começar rápido).
- O HLS mantém só os **6 segmentos mais recentes** (12 s); os antigos são apagados.

## Conceitos

- **Digitalização:** as músicas são convertidas para PCM 44,1 kHz / 16 bits / estéreo (FLAC, sem perdas).
- **Codecs e bitrate:** MP3 a 128 kbps (`BITRATE` no `.env`) e AAC a 128/64/32 kbps. O PCM
  ocupa 1411 kbps, então o MP3 128 é ~11× menor. Bitrates menores cortam os agudos (o AAC 32k
  corta acima de ~4 kHz).
- **Streaming contínuo × segmentado:** o Icecast envia um fluxo HTTP sem fim; o HLS divide o
  áudio em segmentos de 2 s, listados numa playlist que o player consulta sem parar.
- **Adaptação de bitrate:** o servidor só oferece as versões; quem decide é o player de cada
  ouvinte, conforme a própria rede. Troca-se o bitrate, mantendo o mesmo codec (AAC).
- **Custo do HLS:** o container MPEG-TS gasta de 13% a 21% acima do bitrate nominal (mais nos
  bitrates baixos) e o player começa ~3 segmentos atrás do mais recente (latência maior).
- **TCP:** no Icecast e no HLS o áudio trafega por TCP. A rede ruim não estraga o som:
  causa atraso e travamentos. A qualidade é decidida pelo codec e pelo bitrate.

## Problemas comuns

| Sintoma | Solução |
|---|---|
| "Nenhuma música encontrada" | coloque os arquivos em `./musicas`, ao lado do `docker-compose.yml` |
| "Rádio fora do ar, tentando de novo…" na página | a fonte ainda não começou (espera o minuto cheio): veja `docker compose logs fonte` |
| Latência fica em "aguardando bips…" | deixe a aba visível e confira se `BIP_VOLUME` não é 0 |
| `401` no log da fonte | senha diferente entre fonte e Icecast: confira o `.env` e rode `docker compose up -d` |
| `$'\r': command not found` | arquivo `.sh` salvo com quebra de linha do Windows: reconverta para LF |

## Arquivos

```
docker-compose.yml        serviços: icecast, fonte, nginx e tunel
.env.example              modelo de configuração (senhas, bitrate do MP3, volume do bip)
fonte/fonte.sh            FFmpeg: playlist em loop -> MP3 (Icecast) + HLS 128/64/32k + bip
icecast/                  configuração e inicialização do Icecast
nginx/radio.conf          página, HLS, repasse do MP3 e /time
web/radio.html, style.css página da rádio
web/js/main.js            liga os botões e sincroniza o relógio
web/js/player.js          liga/desliga e decide como tocar (MP3, hls.js ou HLS nativo)
web/js/hls-player.js      tudo o que é do hls.js (qualidade, banda estimada)
web/js/historico.js       histórico, resumo das sessões e CSV
web/js/tela.js            o que aparece na página
web/js/relogio.js         sincronização do relógio com o servidor (estilo NTP)
web/js/detector-bip.js    reconhece os bips no espectro (FFT)
web/js/latencia.js        Web Audio API: analisa o áudio e calcula a latência
web/vendor/               hls.js 1.7.4 (cópia local)
medicao/bitrate.py        medição de bitrate real e consumo de banda
medicao/resultados/       resultados das medições e do experimento
```
