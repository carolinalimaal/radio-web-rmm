// Ponto de partida da página: liga os controles (botão e seletor) ao player.
//
// Organização dos módulos:
//   main.js       -> controles da página
//   player.js     -> Ouvir/Parar; escolhe entre MP3, HLS pelo hls.js ou HLS nativo
//   hls-player.js -> tudo do hls.js (qualidade, eventos, banda estimada)
//   historico.js  -> travamentos, trocas de qualidade e resumo (evidência do experimento)
//   relogio.js    -> relógio sincronizado com o servidor (para medir a latência)
//   tela.js       -> atualiza o que aparece na página
import { ouvir, parar, estaTocando, trocarQualidade } from './player.js';
import { baixarCsv } from './historico.js';
import { sincronizar } from './relogio.js';
import { mostrarRelogio } from './tela.js';

const botao = document.getElementById('botao');
const seletor = document.getElementById('qualidade');

botao.onclick = () => (estaTocando() ? parar() : ouvir(seletor.value));
seletor.onchange = () => trocarQualidade(seletor.value);
document.getElementById('baixar').onclick = baixarCsv;

// Sincroniza o relógio ao abrir a página e a cada 5 min (os relógios se afastam devagar)
async function sincronizarRelogio() {
  const { desvio, incerteza } = await sincronizar();
  mostrarRelogio(desvio, incerteza);
}
sincronizarRelogio();
setInterval(sincronizarRelogio, 5 * 60 * 1000);
