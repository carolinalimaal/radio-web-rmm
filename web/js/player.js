// Player: liga e desliga a rádio e decide COMO tocar, conforme a qualidade escolhida:
//  - 'mp3'                  -> MP3 contínuo do Icecast, direto no <audio> (sem adaptação);
//  - 'auto', '128', '64', '32' -> HLS pelo hls.js; se o navegador não suportar o hls.js
//                              (Safari/iPhone), HLS nativo do próprio navegador.
// Rádio ao vivo não tem pausa: "Parar" desconecta e "Ouvir" reconecta no ponto atual.
import * as tela from './tela.js';
import * as historico from './historico.js';
import { hlsSuportado, hlsAtivo, iniciarHls, trocarQualidadeHls, encerrarHls, horaDoTrechoTocando } from './hls-player.js';
import { ativarLatencia, reiniciarLatencia } from './latencia.js';
import { horaServidor } from './relogio.js';

const MP3 = '/radio.mp3';
const HLS_MESTRE = '/hls/master.m3u8';
// Nome de cada modo no histórico (o mesmo da tabela do experimento)
const MODOS = { auto: 'Automático', 128: 'AAC 128 fixo', 64: 'AAC 64 fixo', 32: 'AAC 32 fixo', mp3: 'MP3 Icecast' };

const audio = document.getElementById('audio');
let tocando = false;
let escolha = 'auto';   // última qualidade pedida (usada na nova tentativa)
let tentativa = null;   // temporizador da nova tentativa quando a rádio está fora do ar
let foraDoArDesde = null;   // evita repetir o aviso a cada nova tentativa
let medindoLatencia = false;   // a medição de latência funciona neste navegador?
let conectouEm = null;   // quando a conexão atual começou (para o tempo de início)

export const estaTocando = () => tocando;

// ---- Ligar / desligar -------------------------------------------------------

// "Ouvir" pedido pelo ouvinte: começa uma sessão nova no histórico
export function ouvir(q) {
  historico.novaSessao(MODOS[q]);
  // Medição de latência pela Web Audio API: só onde o hls.js funciona (Chrome, Firefox,
  // Edge, Safari recente). No HLS nativo antigo do iPhone a Web Audio API pode silenciar o áudio.
  medindoLatencia = Boolean(window.AudioContext && hlsSuportado());
  if (medindoLatencia) ativarLatencia(audio, latenciaMedida);
  conectar(q);
}

// Uma latência foi medida (e confirmada por dois bips).
// No HLS, confere pelo relógio do próprio HLS: agora - hora de envio do trecho tocando
// (+ `saida`, o atraso até o alto-falante, para comparar a mesma coisa).
function latenciaMedida(ms, envio, saida) {
  if (!tocando) return;
  const trecho = horaDoTrechoTocando();
  const msHls = trecho != null ? horaServidor() + saida - trecho : null;
  tela.mostrarLatencia(ms);
  historico.latencia(ms, envio, msHls);
}

function conectar(q) {
  desconectar();
  tocando = true;
  escolha = q;
  conectouEm = performance.now();   // o tempo de início conta a partir daqui
  // Nova conexão: limpa os dados da anterior (o hls.js volta a preencher a banda se for HLS)
  tela.mostrarBanda(null);
  tela.mostrarBuffer(null);
  tela.mostrarLatencia(medindoLatencia ? null : 'indisponível neste navegador');
  reiniciarLatencia();   // a latência muda ao reconectar: recomeça a medição

  if (q === 'mp3') {
    audio.src = MP3 + '?t=' + Date.now();   // evita reaproveitar conexão/cache antigos
    tela.mostrarQualidade('MP3 128 kbps · Icecast');
    historico.qualidade('MP3 128 kbps', 128);
    audio.play().catch(() => {});
  } else if (hlsSuportado()) {
    iniciarHls(audio, HLS_MESTRE, q, foraDoAr);
  } else {
    // HLS nativo: o navegador adapta sozinho e não informa a qualidade.
    // Para fixar uma qualidade, usamos direto a playlist daquela versão.
    audio.src = q === 'auto' ? HLS_MESTRE : `/hls/${q}k/index.m3u8`;
    if (q === 'auto') {
      tela.mostrarQualidade('automática (decidida pelo navegador)');
    } else {
      tela.mostrarQualidade(`AAC ${q} kbps`);
      historico.qualidade(`AAC ${q} kbps`, Number(q));
    }
    audio.play().catch(() => {});
  }

  tela.mostrarLigado(true);
  tela.mostrarEstado('CONECTANDO…');
}

export function parar() {
  tocando = false;
  desconectar();
  historico.fecharSessao();
  tela.mostrarLigado(false);
}

// Troca de qualidade pelo seletor
export function trocarQualidade(q) {
  if (!tocando) return;               // parado: vale no próximo "Ouvir"
  if (hlsAtivo() && q !== 'mp3') {
    escolha = q;
    historico.novaSessao(MODOS[q], true);   // continua tocando: mantém a qualidade atual
    reiniciarLatencia();
    trocarQualidadeHls(q);            // HLS -> HLS: sem reconectar
  } else {
    ouvir(q);                         // envolve MP3 ou HLS nativo: reconecta
  }
}

// ---- Conexão ------------------------------------------------------------------

// Fecha a conexão com o servidor (MP3 ou HLS)
function desconectar() {
  clearTimeout(tentativa);
  encerrarHls();
  audio.removeAttribute('src');
  audio.load();
}

// Rádio fora do ar (ex.: conexão caiu, fonte ainda não começou): tenta de novo em 5 s
function foraDoAr() {
  if (!tocando) return;
  tela.mostrarEstado('Rádio fora do ar, tentando de novo…');
  historico.travou('conexão caiu');   // se já estava tocando, conta como travamento
  if (!foraDoArDesde) {
    foraDoArDesde = Date.now();
    historico.aviso('Rádio fora do ar, tentando reconectar a cada 5 s');
  }
  clearTimeout(tentativa);
  tentativa = setTimeout(() => { if (tocando) conectar(escolha); }, 5000);
}

// ---- Eventos do elemento <audio> ---------------------------------------------
// Começou ou voltou a tocar: fim de um eventual travamento
audio.onplaying = () => {
  if (!tocando) return;
  tela.mostrarEstado('TOCANDO');
  foraDoArDesde = null;
  // Primeira vez que toca nesta conexão: registra o tempo de início (clique -> som)
  // e quanto áudio o <audio> já tinha guardado nesse momento.
  if (conectouEm != null) {
    historico.inicio(performance.now() - conectouEm, bufferAtual());
    conectouEm = null;
  }
  historico.tocando();
};
// Parou por falta de dados (buffer vazio): travamento
audio.onwaiting = () => {
  if (!tocando) return;
  tela.mostrarEstado('CARREGANDO…');
  historico.travou();
};
// Pausa vinda do sistema (fone Bluetooth, tela de bloqueio): vira "Parar".
audio.onpause = () => { if (tocando && audio.paused) parar(); };
// Erro no MP3 ou no HLS nativo (no hls.js, os erros chegam pelo evento ERROR dele)
audio.onerror = () => { if (tocando && !hlsAtivo()) foraDoAr(); };

// ---- Buffer -------------------------------------------------------------------
// Quanto áudio já baixado ainda falta tocar: fim do trecho baixado - posição atual.
// Vale para MP3 e HLS. Se chega a zero, o áudio trava.
function bufferAtual() {
  const b = audio.buffered;
  return b.length ? Math.max(0, b.end(b.length - 1) - audio.currentTime) : 0;
}
setInterval(() => { if (tocando) tela.mostrarBuffer(bufferAtual()); }, 1000);
