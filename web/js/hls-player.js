// Player HLS pelo hls.js (Chrome, Firefox, Edge).
// O hls.js baixa as playlists e os segmentos de 2 s, mede a banda a cada download
// e, no modo automático, escolhe a maior versão (128/64/32 kbps) que a rede suporta.
import { mostrarQualidade, mostrarBanda } from './tela.js';
import * as historico from './historico.js';

let hls = null;   // instância do hls.js (só existe enquanto toca HLS)

// O navegador consegue usar o hls.js? (precisa da Media Source Extensions)
export const hlsSuportado = () => Boolean(window.Hls && Hls.isSupported());
export const hlsAtivo = () => hls !== null;

// Começa a tocar o HLS na qualidade q ('auto', '128', '64' ou '32')
export function iniciarHls(audio, urlMestre, q, aoErroFatal) {
  hls = new Hls();
  hls.loadSource(urlMestre);
  hls.attachMedia(audio);

  // Playlist mestre lida: aplica a qualidade escolhida e dá play
  hls.on(Hls.Events.MANIFEST_PARSED, () => {
    hls.currentLevel = indiceNivel(q);
    audio.play().catch(() => {});
  });

  // A versão em reprodução mudou (escolha automática ou manual)
  hls.on(Hls.Events.LEVEL_SWITCHED, (_, dados) => {
    const kbps = nominal(hls.levels[dados.level]);
    mostrarQualidade(`AAC ${kbps} kbps` + (hls.autoLevelEnabled ? ' (automática)' : ''));
    historico.qualidade(`AAC ${kbps} kbps`, kbps);
  });

  // Segmento baixado: soma os bytes recebidos (consumo de banda)
  hls.on(Hls.Events.FRAG_LOADED, (_, dados) => {
    historico.bytes(dados.frag.stats.loaded);
  });

  // Erros fatais (servidor fora, playlist inexistente) vão para quem chamou.
  // Erros não fatais (ex.: segmento atrasado) o hls.js resolve sozinho.
  hls.on(Hls.Events.ERROR, (_, dados) => {
    if (dados.fatal) aoErroFatal();
  });
}

// Troca a qualidade com a rádio tocando: vale a partir do próximo segmento, sem reconectar
export function trocarQualidadeHls(q) {
  hls.nextLevel = indiceNivel(q);
}

// Para de baixar e solta o elemento <audio>
export function encerrarHls() {
  if (hls) {
    hls.destroy();
    hls = null;
  }
}

// Hora (ms) em que saiu da fonte o trecho que está tocando agora, pela marcação
// PROGRAM-DATE-TIME do HLS (null se não estiver tocando HLS pelo hls.js).
// Serve para conferir a latência medida pelos bips por um caminho independente.
export function horaDoTrechoTocando() {
  const data = hls && hls.playingDate;
  return data ? data.getTime() : null;
}

// Banda estimada pelo hls.js (média do tempo de download dos últimos segmentos)
setInterval(() => {
  if (hls) mostrarBanda(hls.bandwidthEstimate);
}, 1000);

// ---- Auxiliares ----------------------------------------------------------

// Bitrate nominal (kbps) de uma versão. Na playlist mestre, o FFmpeg anuncia
// o bitrate do áudio + 10% (estimativa do custo do container MPEG-TS).
function nominal(nivel) {
  return Math.round(nivel.bitrate / 1.1 / 1000);
}

// Posição da versão na lista do hls.js. -1 = automática (o hls.js decide pela banda)
function indiceNivel(q) {
  if (q === 'auto') return -1;
  return hls.levels.findIndex((nivel) => nominal(nivel) === Number(q));
}
