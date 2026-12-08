// Rádio ao vivo: "Ouvir" conecta ao stream; "Parar" desconecta.
// Não existe pausa: ao voltar, o ouvinte entra no ponto atual da transmissão.
const STREAM = '/radio.mp3';
const audio = document.getElementById('audio');
const botao = document.getElementById('botao');
const estado = document.getElementById('estado');
let tocando = false;

function ouvir() {
  tocando = true;
  audio.src = STREAM + '?t=' + Date.now();   // evita reaproveitar conexão/cache antigos
  audio.play().catch(() => {});
  botao.textContent = '■ Parar';
  botao.classList.add('parar');
  document.getElementById('selo').classList.add('ligado');
  estado.textContent = 'CONECTANDO…';
}

function parar() {
  tocando = false;
  audio.removeAttribute('src');
  audio.load();                               // fecha a conexão com o servidor
  botao.textContent = '▶ Ouvir';
  botao.classList.remove('parar');
  document.getElementById('selo').classList.remove('ligado');
  estado.textContent = 'PARADO';
}

botao.onclick = () => (tocando ? parar() : ouvir());
audio.onplaying = () => { if (tocando) estado.textContent = 'TOCANDO'; };
audio.onwaiting = () => { if (tocando) estado.textContent = 'CARREGANDO…'; };
// Pausa vinda do sistema (fone Bluetooth, tela de bloqueio): vira "Parar".
audio.onpause = () => { if (tocando && audio.paused) parar(); };
// Rádio fora do ar (fonte ainda não começou): tenta de novo a cada 5 s.
audio.onerror = () => {
  if (!tocando) return;
  estado.textContent = 'Rádio fora do ar, tentando de novo…';
  setTimeout(() => { if (tocando) ouvir(); }, 5000);
};