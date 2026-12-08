// Latência: quanto tempo o áudio leva da fonte até o ouvinte.
//
// A Web Audio API recebe o mesmo som que sai no alto-falante:
//
//   <audio> ──► fonte ──┬──► alto-falante
//                       └──► analisador (FFT) ──► detector de bips (detector-bip.js)
//
// A cada ~15 ms lemos o espectro e entregamos ao detector, com a hora do SERVIDOR
// (relogio.js). Quando um bip é reconhecido:
//   chegada  = hora em que o início do bip saiu no alto-falante
//   envio    = hora em que esse bip saiu da fonte (múltiplo de 10 s, pela frequência)
//   latência = chegada - envio
//
// A hora de envio usa o início REAL da transmissão, que a fonte publica em
// /hls/inicio.json (o FFmpeg começa ~0,1 s depois do minuto cheio).
//
// Limitações: resolução de dezenas de ms; a aba precisa estar visível (escondida,
// o navegador atrasa os temporizadores e a medição fica errada, então pausamos).
import { criarDetector, criarConfirmador, horaDeEnvio, BIP_DURACAO_MS } from './detector-bip.js';
import { horaServidor } from './relogio.js';
import { mostrarLatencia } from './tela.js';

const TAMANHO_FFT = 8192;   // ~170 ms de áudio por análise: cobre o bip inteiro (120 ms)

let contexto = null;
let analisador = null;
let espectro = null;
let detector = null;
let confirmar = null;
let aoMedir = null;   // função chamada com cada latência medida
let elemento = null;  // o <audio>
let atrasoFonte = 0;  // ms entre o minuto cheio e o início real da transmissão
let bipLigado = true; // a fonte pode estar com BIP_VOLUME=0

// Lê o início real da transmissão (muda quando a fonte reinicia)
async function lerInicioFonte() {
  try {
    const resposta = await fetch('/hls/inicio.json', { cache: 'no-store' });
    const info = await resposta.json();
    atrasoFonte = ((info.inicio_ms % 60000) + 60000) % 60000;   // a transmissão começa num minuto cheio + atraso
    bipLigado = info.bip_volume > 0;
    if (!bipLigado) mostrarLatencia('bip desligado na fonte');
  } catch {
    // a fonte ainda não registrou: fica sem a correção e tenta de novo depois
  }
}

// Liga a análise ao <audio>. Precisa ser chamada num clique: o navegador só libera
// o áudio da Web Audio API depois de um gesto do usuário.
export function ativarLatencia(audio, callback) {
  aoMedir = callback;
  elemento = audio;
  if (!contexto) {
    // iPhone: sem isto, o som que passa pela Web Audio API obedece à chave de silencioso
    if (navigator.audioSession) navigator.audioSession.type = 'playback';
    contexto = new AudioContext();
    const fonte = contexto.createMediaElementSource(audio);
    analisador = contexto.createAnalyser();
    analisador.fftSize = TAMANHO_FFT;
    analisador.smoothingTimeConstant = 0;   // sem média entre leituras: queremos o som de agora
    fonte.connect(analisador);
    fonte.connect(contexto.destination);    // o som continua indo para o alto-falante
    espectro = new Float32Array(analisador.frequencyBinCount);
    setInterval(ler, 15);
    setInterval(lerInicioFonte, 30000);
  }
  contexto.resume();
  reiniciarLatencia();
}

// Nova conexão ou novo modo: descarta bips em andamento e confirmações antigas
export function reiniciarLatencia() {
  if (!contexto) return;
  detector = criarDetector(contexto.sampleRate, TAMANHO_FFT);
  confirmar = criarConfirmador();
  lerInicioFonte();   // a fonte pode ter reiniciado
}

function ler() {
  if (!detector || document.hidden || elemento.paused || !bipLigado) return;   // nada a analisar
  const t = horaServidor();
  if (t == null) return;   // relógio ainda não sincronizado
  analisador.getFloatFrequencyData(espectro);

  for (const bip of detector(espectro, t)) {
    // tPico = leitura em que o bip estava no centro da janela da FFT. A janela termina
    // no som que acabou de ser processado; ele chega ao alto-falante `saida` ms depois.
    const saida = (contexto.outputLatency || contexto.baseLatency || 0) * 1000;
    const meiaJanela = (TAMANHO_FFT / contexto.sampleRate) * 1000 / 2;
    const chegada = bip.tPico + saida - meiaJanela - BIP_DURACAO_MS / 2;   // início do bip no alto-falante
    const envio = horaDeEnvio(bip.indice, chegada, atrasoFonte);
    const latencia = chegada - envio;
    if (confirmar(latencia, envio, chegada)) aoMedir(latencia, envio, saida);
  }
}
