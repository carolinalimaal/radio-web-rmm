# Rádio Web — Tema 3 (Redes Multimídia · UFPA)

**Etapa 1:** rádio Web funcionando, tocando uma playlist em loop, ao vivo.

```
 ./musicas ──► fonte (FFmpeg) ──► icecast (servidor) ──► navegador (radio.html)
              lê, converte e        recebe 1 fluxo e        <audio> conectado
              codifica em MP3       distribui para N        ao stream
              em tempo real (-re)   ouvintes (HTTP)
```

| Peça | Papel | Arquivo |
|---|---|---|
| **fonte** | Lê as músicas, converte para um formato único, codifica em MP3 e envia ao Icecast em tempo real | `fonte/fonte.sh` |
| **icecast** | Servidor de streaming: recebe o fluxo da fonte e entrega uma cópia a cada ouvinte. Também serve a página | `icecast/icecast.xml.tpl` |
| **página** | Botão Ouvir/Parar ligado ao elemento `<audio>` do navegador | `web/radio.html` |

## Como rodar

Pré-requisito: Docker (Docker Desktop no Windows/Mac).

```bash
cp .env.example .env          # troque as senhas
# coloque músicas (.mp3, .wav, .flac, .ogg, .m4a) na pasta ./musicas
docker compose up --build
```

Quando o log mostrar `Transmitindo em http://localhost:8000/radio.mp3`, abra:

- **http://localhost:8000/radio.html**: a rádio (clique em **Ouvir**)
- **http://localhost:8000**: página de status do Icecast (mostra ouvintes conectados)

Outros computadores na mesma rede acessam por `http://IP-DA-MÁQUINA:8000/radio.html`.

Para parar: `Ctrl+C` e depois `docker compose down`.
Músicas novas na pasta: `docker compose restart fonte`.

### Link público (túnel Cloudflare)

Para a rádio ser acessada de qualquer rede (inclusive 4G), suba também o túnel:

```bash
docker compose --profile publico up -d
docker compose logs tunel | grep trycloudflare    # mostra o link público
```

O log mostra um endereço como `https://palavras-aleatorias.trycloudflare.com`.
A rádio fica em `https://palavras-aleatorias.trycloudflare.com/radio.html`.

- O link **muda a cada vez que o túnel reinicia**: na apresentação, suba o túnel uma vez só, antes de começar.
- Se o `grep` não mostrar nada, espere alguns segundos e rode de novo.
- Desligar só o túnel: `docker compose --profile publico stop tunel`.
- Derrubar tudo, túnel incluído: `docker compose --profile publico down` (sem o `--profile publico`, o túnel continua de pé).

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
