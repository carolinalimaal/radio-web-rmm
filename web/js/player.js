// Player: liga e desliga a rádio e decide COMO tocar, conforme a qualidade escolhida:
//  - 'mp3'                  -> MP3 contínuo do Icecast, direto no <audio> (sem adaptação);
//  - 'auto', '128', '64', '32' -> HLS pelo hls.js; se o navegador não suportar o hls.js
//                              (Safari/iPhone), HLS nativo do próprio navegador.
// Rádio ao vivo não tem pausa: "Parar" desconecta e "Ouvir" reconecta no ponto atual.
import * as tela from './tela.js';
import { hlsSuportado, hlsAtivo, iniciarHls, trocarQualidadeHls, encerrarHls } from './hls-player.js';

const MP3 = '/radio.mp3';
const HLS_MESTRE = '/hls/master.m3u8';

const audio = document.getElementById('audio');
let tocando = false;
let escolha = 'auto';   // última qualidade pedida (usada na nova tentativa)
let tentativa = null;   // temporizador da nova tentativa quando a rádio está fora do ar

export const estaTocando = () => tocando;

// ---- Ligar / desligar -------------------------------------------------------
export function ouvir(q) {
  desconectar();
  tocando = true;
  escolha = q;

  if (q === 'mp3') {
    audio.src = MP3 + '?t=' + Date.now();   // evita reaproveitar conexão/cache antigos
    tela.mostrarQualidade('MP3 128 kbps · Icecast');
    audio.play().catch(() => {});
  } else if (hlsSuportado()) {
    iniciarHls(audio, HLS_MESTRE, q, foraDoAr);
  } else {
    // HLS nativo: o navegador adapta sozinho e não informa a qualidade.
    // Para fixar uma qualidade, usamos direto a playlist daquela versão.
    audio.src = q === 'auto' ? HLS_MESTRE : `/hls/${q}k/index.m3u8`;
    tela.mostrarQualidade(q === 'auto' ? 'automática (decidida pelo navegador)' : `AAC ${q} kbps`);
    audio.play().catch(() => {});
  }

  tela.mostrarLigado(true);
  tela.mostrarEstado('CONECTANDO…');
}

export function parar() {
  tocando = false;
  desconectar();
  tela.mostrarLigado(false);
}

// Troca de qualidade pelo seletor
export function trocarQualidade(q) {
  if (!tocando) return;               // parado: vale no próximo "Ouvir"
  if (hlsAtivo() && q !== 'mp3') {
    escolha = q;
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

// Rádio fora do ar (ex.: fonte ainda não começou): tenta de novo em 5 s
function foraDoAr() {
  if (!tocando) return;
  tela.mostrarEstado('Rádio fora do ar, tentando de novo…');
  clearTimeout(tentativa);
  tentativa = setTimeout(() => { if (tocando) ouvir(escolha); }, 5000);
}

// ---- Eventos do elemento <audio> ---------------------------------------------
audio.onplaying = () => { if (tocando) tela.mostrarEstado('TOCANDO'); };
audio.onwaiting = () => { if (tocando) tela.mostrarEstado('CARREGANDO…'); };
// Pausa vinda do sistema (fone Bluetooth, tela de bloqueio): vira "Parar".
audio.onpause = () => { if (tocando && audio.paused) parar(); };
// Erro no MP3 ou no HLS nativo (no hls.js, os erros chegam pelo evento ERROR dele)
audio.onerror = () => { if (tocando && !hlsAtivo()) foraDoAr(); };
