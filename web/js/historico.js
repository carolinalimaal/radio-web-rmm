// Histórico: a evidência do experimento.
// Registra, com horário, os travamentos (início, fim, duração), as trocas de qualidade,
// as quedas de conexão e as latências medidas, e mantém um resumo da sessão atual.
// Também registra o tempo de início (do clique até o som começar).
// Uma "sessão" começa a cada "Ouvir" e a cada troca de modo no seletor; ao terminar,
// o resumo dela fica registrado no histórico. Tudo pode ser baixado em CSV.
const lista = document.getElementById('historico');
const resumo = {
  travamentos: document.getElementById('r-travamentos'),
  travado: document.getElementById('r-travado'),
  trocas: document.getElementById('r-trocas'),
  bitrate: document.getElementById('r-bitrate'),
  dados: document.getElementById('r-dados'),
  latencia: document.getElementById('r-latencia'),
};

const eventos = [];   // todos os eventos registrados (vão para o CSV)
let s = null;         // sessão atual

// ---- Formatação -----------------------------------------------------------------
const agora = () => Date.now();
const hora = (t) => new Date(t).toLocaleTimeString('pt-BR');
const segundos = (ms) => (ms / 1000).toFixed(1).replace('.', ',') + ' s';
const megabytes = (b) => (b / 1e6).toFixed(2).replace('.', ',') + ' MB';
const segundos2 = (ms) => (ms / 1000).toFixed(2).replace('.', ',') + ' s';   // latência: centésimos

// ---- Sessão ---------------------------------------------------------------------

// Começa uma sessão nova. continuar = true quando o áudio já está tocando
// (troca de modo HLS -> HLS sem reconectar): mantém a qualidade atual.
export function novaSessao(modo, continuar = false) {
  // Copia o estado antes de fechar (o fechamento zera o bitrate da sessão anterior)
  const anterior = continuar && s ? { tocou: s.tocou, kbps: s.kbps, qualidade: s.qualidade } : null;
  fecharSessao();
  s = {
    modo,
    tocou: anterior ? anterior.tocou : false,   // travamento só conta depois de começar a tocar
    travamentos: 0,
    travadoMs: 0,
    travouEm: null,       // horário do início do travamento em andamento
    linhaTravamento: null,
    trocas: 0,            // trocas de bitrate dentro da sessão (a qualidade inicial não conta)
    kbps: anterior ? anterior.kbps : null,      // bitrate em reprodução
    qualidade: anterior ? anterior.qualidade : null,
    kbpsDesde: agora(),
    somaKbpsMs: 0,        // soma de (bitrate × tempo), para o bitrate médio ponderado
    tempoMs: 0,
    bytes: null,          // bytes recebidos (só no HLS pelo hls.js)
    inicioMs: null,       // tempo de início: da conexão até começar a tocar
    latencias: [],        // latências medidas (ms)
    diferencasHls: [],    // bip - relógio do HLS (ms), para conferir a medição
  };
  registrar('sessao', `▶ ${modo}`);
}

// Encerra a sessão atual e registra o resumo dela
export function fecharSessao() {
  if (!s) return;
  fimTravamento();
  acumularBitrate();
  s.kbps = null;
  const r = calcularResumo();
  registrar('resumo', `■ Resumo: ${r.travamentos} travamento(s), ${r.travado} travado, ` +
                      `${r.trocas} troca(s) de bitrate, bitrate médio ${r.bitrate}, ${r.dados} recebidos, ` +
                      (s.inicioMs != null ? `começou a tocar após ${segundos2(s.inicioMs)}, ` : '') +
                      `latência média ${r.latencia} (${s.latencias.length} medição(ões))` +
                      (r.conferencia ? `, diferença média bip × relógio do HLS ${r.conferencia}` : ''));
  mostrarResumo();
  s = null;
}

// ---- Eventos vindos do player ----------------------------------------------------

// O áudio começou ou voltou a tocar
export function tocando() {
  if (!s) return;
  s.tocou = true;
  fimTravamento();
}

// Primeira vez que o áudio tocou nesta conexão.
// ms: tempo desde a conexão; bufferS: áudio já guardado no <audio> nesse instante (s).
export function inicio(ms, bufferS) {
  if (!s) return;
  s.inicioMs = ms;
  const buffer = bufferS.toFixed(1).replace('.', ',');
  const { evento } = registrar('inicio', `▶ Começou a tocar após ${segundos2(ms)} (buffer de ${buffer} s nesse momento)`);
  evento.duracaoMs = ms;
}

// O áudio parou por falta de dados (buffer vazio) ou porque a conexão caiu
export function travou(motivo = '') {
  if (!s || !s.tocou || s.travouEm) return;   // antes de tocar é só o carregamento inicial
  s.travouEm = agora();
  s.travamentos++;
  s.linhaTravamento = registrar('travamento', `⚠ Travou${motivo ? ' (' + motivo + ')' : ''}… em andamento`);
}

// A qualidade em reprodução mudou
export function qualidade(texto, kbps) {
  if (!s || texto === s.qualidade) return;
  acumularBitrate();
  if (s.qualidade) s.trocas++;   // havia uma qualidade antes: é uma troca
  registrar('qualidade', s.qualidade ? `Qualidade: ${s.qualidade} → ${texto}` : `Qualidade: ${texto}`);
  s.qualidade = texto;
  s.kbps = kbps;
}

// Bytes de áudio recebidos (segmentos HLS baixados)
export function bytes(n) {
  if (s) s.bytes = (s.bytes ?? 0) + n;
}

// Latência medida a partir de um bip (envio = hora em que o bip saiu da fonte).
// msHls: a mesma latência pelo relógio do HLS (PROGRAM-DATE-TIME), quando disponível.
export function latencia(ms, envio, msHls = null) {
  if (!s) return;
  s.latencias.push(ms);
  if (msHls != null) s.diferencasHls.push(ms - msHls);
  const bip = new Date(envio).toLocaleTimeString('pt-BR');
  const conferencia = msHls != null ? ` · pelo relógio do HLS: ${segundos2(msHls)}` : '';
  const { evento } = registrar('latencia', `Latência: ${segundos2(ms)} (bip das ${bip})${conferencia}`);
  evento.latenciaMs = ms;
  evento.latenciaHlsMs = msHls;
}

// Outros acontecimentos (ex.: rádio fora do ar)
export function aviso(texto) {
  if (s) registrar('aviso', texto);
}

// ---- Cálculos ----------------------------------------------------------------------

function fimTravamento() {
  if (!s.travouEm) return;
  const fim = agora();
  const duracao = fim - s.travouEm;
  s.travadoMs += duracao;
  const { evento, li } = s.linhaTravamento;
  evento.duracaoMs = duracao;
  evento.texto = evento.texto.replace('… em andamento', ` até ${hora(fim)} (${segundos(duracao)})`);
  li.textContent = `${hora(evento.t)}  ${evento.texto}`;
  s.travouEm = null;
}

// Soma o tempo passado na qualidade atual (bitrate médio = média ponderada pelo tempo)
function acumularBitrate() {
  const t = agora();
  if (s.kbps != null) {
    s.somaKbpsMs += s.kbps * (t - s.kbpsDesde);
    s.tempoMs += t - s.kbpsDesde;
  }
  s.kbpsDesde = t;
}

function calcularResumo() {
  const t = agora();
  const travadoMs = s.travadoMs + (s.travouEm ? t - s.travouEm : 0);    // inclui o travamento em andamento
  const parcial = s.kbps != null ? t - s.kbpsDesde : 0;                   // inclui a qualidade atual
  const tempo = s.tempoMs + parcial;
  const media = tempo > 0 ? (s.somaKbpsMs + s.kbps * parcial) / tempo : null;
  const media2 = (v) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : null);
  const latMedia = media2(s.latencias);
  const difMedia = media2(s.diferencasHls);
  return {
    travamentos: s.travamentos,
    travado: segundos(travadoMs),
    trocas: s.trocas,
    bitrate: media != null ? `${Math.round(media)} kbps` : '—',
    dados: s.bytes != null ? megabytes(s.bytes) : '—',
    latencia: latMedia != null ? segundos2(latMedia) : '—',
    conferencia: difMedia != null ? `${Math.round(difMedia)} ms` : null,
  };
}

function mostrarResumo() {
  if (!s) return;
  const r = calcularResumo();
  resumo.travamentos.textContent = r.travamentos;
  resumo.travado.textContent = r.travado;
  resumo.trocas.textContent = r.trocas;
  resumo.bitrate.textContent = r.bitrate;
  resumo.dados.textContent = r.dados;
  resumo.latencia.textContent = r.latencia;
}
setInterval(mostrarResumo, 500);

// ---- Lista e CSV ---------------------------------------------------------------

// Guarda o evento e mostra no topo da lista (os mais recentes primeiro)
function registrar(tipo, texto) {
  const evento = { t: agora(), modo: s.modo, tipo, texto, duracaoMs: null, latenciaMs: null, latenciaHlsMs: null };
  eventos.push(evento);
  const li = document.createElement('li');
  li.className = tipo;
  li.textContent = `${hora(evento.t)}  ${texto}`;
  lista.prepend(li);
  if (lista.children.length > 200) lista.lastChild.remove();   // a tela mostra só os 200 últimos
  return { evento, li };
}

// Baixa todos os eventos em CSV (separador ";" e vírgula decimal, como o Excel em português)
export function baixarCsv() {
  const linhas = ['horario;modo;tipo;descricao;duracao_s;latencia_s;latencia_relogio_hls_s'];
  const numero = (ms) => (ms != null ? (ms / 1000).toFixed(3).replace('.', ',') : '');
  for (const e of eventos) {
    linhas.push([new Date(e.t).toLocaleString('pt-BR'), e.modo, e.tipo, e.texto, numero(e.duracaoMs), numero(e.latenciaMs), numero(e.latenciaHlsMs)].join(';'));
  }
  const arquivo = new Blob([linhas.join('\n')], { type: 'text/csv;charset=utf-8' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(arquivo);
  link.download = `historico-radio-${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.csv`;
  link.click();
  URL.revokeObjectURL(link.href);
}
