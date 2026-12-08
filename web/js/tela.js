// Tela: tudo o que muda na página fica aqui.
// Os outros módulos não mexem no HTML diretamente: chamam estas funções.
const botao = document.getElementById('botao');
const selo = document.getElementById('selo');
const estado = document.getElementById('estado');
const atual = document.getElementById('atual');
const banda = document.getElementById('banda');
const buffer = document.getElementById('buffer');
const relogio = document.getElementById('relogio');
const latencia = document.getElementById('latencia');

// Botão Ouvir/Parar e selo "AO VIVO"
export function mostrarLigado(ligado) {
  botao.textContent = ligado ? '■ Parar' : '▶ Ouvir';
  botao.classList.toggle('parar', ligado);
  selo.classList.toggle('ligado', ligado);
  if (!ligado) {
    mostrarEstado('PARADO');
    mostrarQualidade('—');
    mostrarBanda(null);
    mostrarBuffer(null);
    latencia.textContent = '—';
  }
}

// Texto abaixo do botão: CONECTANDO…, TOCANDO, CARREGANDO…
export function mostrarEstado(texto) {
  estado.textContent = texto;
}

// Linha "Tocando": qualidade em reprodução
export function mostrarQualidade(texto) {
  atual.textContent = texto;
}

// Linha "Buffer": segundos de áudio já baixados que ainda faltam tocar (null = sem dado)
export function mostrarBuffer(seg) {
  buffer.textContent = seg == null ? '—' : seg.toFixed(1).replace('.', ',') + ' s';
}

// Linha "Latência": da fonte até o alto-falante.
// Recebe ms, null (ainda sem medição) ou um texto (ex.: 'indisponível neste navegador').
export function mostrarLatencia(valor) {
  if (valor == null) latencia.textContent = 'aguardando bips…';
  else if (typeof valor === 'string') latencia.textContent = valor;
  else latencia.textContent = (valor / 1000).toFixed(2).replace('.', ',') + ' s';
}

// Linha "Relógio": diferença entre o relógio local e o do servidor (ms)
export function mostrarRelogio(desvio, incerteza) {
  if (desvio == null) {
    relogio.textContent = 'sem sincronia';
    return;
  }
  const seg = (Math.abs(desvio) / 1000).toFixed(3).replace('.', ',');
  const lado = desvio >= 0 ? 'atrasado' : 'adiantado';   // desvio > 0: servidor está à frente
  relogio.textContent = `local ${seg} s ${lado} (±${Math.round(incerteza)} ms)`;
}

// Linha "Banda estimada" (recebe bits por segundo; null = sem estimativa)
export function mostrarBanda(bps) {
  if (bps == null) {
    banda.textContent = '—';
    return;
  }
  const kbps = bps / 1000;
  banda.textContent = kbps >= 1000 ? `${(kbps / 1000).toFixed(1)} Mbps` : `${Math.round(kbps)} kbps`;
}
