# Rádio Web — Tema 3 (Redes Multimídia · UFPA)

Rádio Web ao vivo, tocando uma playlist em loop, em duas formas de streaming:
MP3 contínuo (Icecast) e HLS adaptativo (AAC 128/64/32 kbps).

```
./musicas ──► fonte (FFmpeg) ──┬──► Icecast ──────────────┐  MP3 contínuo (/radio.mp3)
              lê em tempo real │                          │
              (-re) e divide o └──► segmentos HLS ──────► Nginx ──► navegador
              áudio (asplit)        AAC 128/64/32 kbps    │  (/hls/master.m3u8)
                                    2 s cada              └─ página da rádio (/)
```

| Peça | Papel | Arquivo |
|---|---|---|
| **fonte** | Lê as músicas, converte para um formato único e, num único FFmpeg, gera o MP3 (enviado ao Icecast) e o HLS em 3 bitrates | `fonte/fonte.sh` |
| **icecast** | Servidor de streaming: recebe o fluxo MP3 da fonte e entrega uma cópia a cada ouvinte | `icecast/icecast.xml.tpl` |
| **nginx** | Porta de entrada única: serve a página e os arquivos HLS, repassa `/radio.mp3` ao Icecast e informa a hora do servidor em `/time` | `nginx/radio.conf` |
| **página** | Player com seletor de qualidade (HLS automático/fixo ou MP3), usando hls.js | `web/radio.html`, `web/js/` |

## Como rodar

Pré-requisito: Docker (Docker Desktop no Windows/Mac).

```bash
cp .env.example .env          # troque as senhas
# coloque músicas (.mp3, .wav, .flac, .ogg, .m4a) na pasta ./musicas
docker compose up --build
```

Quando o log mostrar `Transmitindo em http://localhost:8000/radio.mp3`, abra:

- **http://localhost:8000**: a rádio (clique em **Ouvir**)
- **http://localhost:8000/hls/master.m3u8**: playlist mestre do HLS (abre direto no VLC ou no Safari)
- **http://localhost:8001**: página de status do Icecast (mostra ouvintes conectados)

Outros computadores na mesma rede acessam por `http://IP-DA-MÁQUINA:8000`.

Músicas novas na pasta: `docker compose restart fonte`.
Para ligar e desligar no dia a dia, veja o [resumo abaixo](#ligar-e-desligar-resumo).

### Link público (túnel Cloudflare)

Para a rádio ser acessada de qualquer rede (inclusive 4G), suba também o túnel:

```bash
docker compose --profile publico up -d
docker compose logs tunel | grep trycloudflare    # mostra o link público
```

O log mostra um endereço como `https://palavras-aleatorias.trycloudflare.com`.
A rádio fica nesse mesmo endereço (o túnel aponta para o Nginx).

- O link **muda a cada vez que o túnel reinicia**: na apresentação, suba o túnel uma vez só, antes de começar.
- Se o `grep` não mostrar nada, espere alguns segundos e rode de novo.

### Ligar e desligar (resumo)

| O que fazer | Comando |
|---|---|
| Ligar só local (`http://localhost:8000`) | `docker compose up -d` |
| Ligar com link público (local + túnel) | `docker compose --profile publico up -d` |
| Ver o link público | `docker compose logs tunel \| grep trycloudflare` |
| Desligar só o túnel (a rádio local continua) | `docker compose --profile publico stop tunel` |
| Desligar tudo, túnel incluído | `docker compose --profile publico down` |
| Ver se está tudo no ar | `docker compose --profile publico ps` |
| Acompanhar o log da fonte (Ctrl+C sai) | `docker compose logs -f fonte` |

- Sem o `--profile publico`, o `down` **não** derruba o túnel. Na dúvida, use sempre o comando com `--profile publico`.
- Depois de ligar, a fonte espera o próximo minuto cheio para começar (até 1 min): a página só toca a partir daí.
- Depois de alterar o código da fonte ou do Icecast, ligue com `--build` (ex.: `docker compose up -d --build`).

## Medição de bitrate e consumo de banda

Com a rádio no ar, mede as 4 versões ao mesmo tempo (mesmo trecho de música):

```bash
python3 medicao/bitrate.py                  # 60 s em http://localhost:8000
python3 medicao/bitrate.py --segundos 120   # medição mais longa
python3 medicao/bitrate.py --url https://palavras-aleatorias.trycloudflare.com
```

Mostra, para cada versão, o **bitrate real** (bytes × 8 ÷ tempo) comparado ao nominal, o
**consumo por hora** de um ouvinte e a **banda de saída do servidor** para 1, 10, 50 e 100
ouvintes. O resultado também é salvo em `medicao/resultados/` (CSV).

## Medição de latência

A fonte mistura à música um **bip curto a cada 10 s**, começando sempre num minuto cheio
do relógio, e a frequência do bip indica o segundo do minuto (:00 → 2000 Hz … :50 → 3500 Hz).
A página sincroniza o relógio com o servidor (`/time`), reconhece os bips com a Web Audio API
e calcula `latência = hora em que o bip tocou − hora em que saiu da fonte`.

- O FFmpeg começa ~0,1 s depois do minuto cheio. A fonte mede esse atraso pela hora real
  gravada no HLS (`PROGRAM-DATE-TIME`) e o publica em `/hls/inicio.json`; a página o desconta.
- No HLS, a página **confere** cada medição por um caminho independente: o relógio do próprio
  HLS (hora de envio do trecho que está tocando). A diferença média aparece no resumo da sessão.
- A latência aparece no player e no histórico (com a média de cada sessão e no CSV).
- A aba precisa ficar **visível** durante a medição.
- Volume do bip: `BIP_VOLUME` no `.env` (0 desliga; 0.2 é o recomendado para a medição).

## Por que é "ao vivo"

- A fonte usa `-re`: o FFmpeg lê o áudio **na velocidade real** de reprodução, e não o mais rápido possível.
  Assim o Icecast recebe áudio como se fosse uma transmissão ao vivo.
- O Icecast **não guarda o passado**: quem conecta recebe o ponto atual da transmissão
  (mais uma pequena rajada inicial, `burst-size`, para o player começar rápido).
- Por isso a página não tem pausa: **Parar** desconecta e **Ouvir** reconecta no "agora".

## Conceitos que aparecem aqui (para o artigo e a arguição)

- **Digitalização:** as músicas são convertidas para PCM 44,1 kHz / 16 bits / estéreo (FLAC, sem perdas).
- **Codec e bitrate:** o áudio é comprimido em MP3 a 128 kbps (`BITRATE` no `.env`), cerca de 11× menor que o PCM (1411 kbps).
- **Streaming:** HTTP contínuo (protocolo do Icecast). Um único fluxo de entrada é replicado para cada ouvinte.
- **Servidor × cliente Web:** o Icecast distribui o fluxo, e o navegador decodifica e reproduz.

## Problemas comuns

| Sintoma | Solução |
|---|---|
| "Nenhuma música encontrada" | coloque os arquivos em `./musicas`, ao lado do `docker-compose.yml` |
| "rádio fora do ar, tentando de novo…" na página | a fonte ainda não começou a transmitir: veja `docker compose logs fonte` |
| `401` no log da fonte | senha diferente entre fonte e Icecast: confira o `.env` e rode `docker compose up` de novo |
| `$'\r': command not found` | arquivo `.sh` salvo com quebra de linha do Windows: reconverta para LF |

## Próximas etapas

2. **HLS adaptativo**: o mesmo áudio em AAC 128/64/32 kbps, servido por um Nginx, com o player
   escolhendo a versão conforme a rede; seletor de qualidade, histórico de travamentos/trocas
   e medição de **bitrate e consumo de banda**
3. Medição de **latência** (Icecast × HLS), com bips marcados no áudio
4. (opcional) Rede ruim simulada (`tc netem`) para avaliar **estabilidade**, coleta automática
   das métricas e comparação local × túnel
