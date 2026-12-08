// Detector do bip de latência, a partir do espectro de frequências (FFT) do áudio.
//
// A fonte toca, a cada 10 s, um bip de 120 ms cuja frequência indica o segundo do minuto:
//   :00 -> 2000 Hz, :10 -> 2300 Hz, :20 -> 2600 Hz, :30 -> 2900 Hz, :40 -> 3200 Hz, :50 -> 3500 Hz
//
// Como separar o bip da música (regras ajustadas com testes no áudio real da rádio):
//   1. NOVIDADE: em cada frequência do bip, comparamos o valor de agora com o valor típico
//      (mediana) de pouco ANTES e de pouco DEPOIS. O bip é curto e surge do nada; uma nota
//      musical na mesma frequência costuma durar mais, e aí o "antes" ou o "depois" é alto.
//   2. NÍVEL e DESTAQUE precisam ter novidade ao mesmo tempo:
//        nível    = intensidade na frequência do bip;
//        destaque = nível menos o das frequências vizinhas.
//      Uma batida de bateria sobe todas as frequências juntas: o nível muda, o destaque não.
//      O bip sobe só a sua frequência: os dois mudam.
//   3. CONFIRMAÇÃO: só aceitamos uma latência quando dois bips DIFERENTES concordam
//      (até 100 ms de diferença). Um falso positivo daria uma latência aleatória entre
//      0 e 60 s, e é muito improvável dois coincidirem.
//
// Este módulo não depende do navegador (dá para testar no Node com áudio gravado).

export const FREQUENCIAS = [2000, 2300, 2600, 2900, 3200, 3500];
export const BIP_DURACAO_MS = 120;
const LIMIAR_NIVEL_DB = 25;
const LIMIAR_DESTAQUE_DB = 15;

// taxa: amostras/s do áudio; tamanhoFft: amostras analisadas em cada FFT
export function criarDetector(taxa, tamanhoFft) {
  const larguraBin = taxa / tamanhoFft;   // Hz por posição do espectro
  const bins = FREQUENCIAS.map((f) => Math.round(f / larguraBin));

  // O bip aparece nas leituras durante (duração da janela da FFT + duração do bip).
  // Os trechos "antes" e "depois" começam além disso e duram 450 ms.
  const margem = (tamanhoFft / taxa) * 1000 + BIP_DURACAO_MS;
  const ANTES = [-margem - 450, -margem];
  const DEPOIS = [margem, margem + 450];

  const leituras = [];   // últimas leituras: { t, valores: [[nível, destaque] de cada frequência] }
  let analisadoAte = -Infinity;
  const picos = FREQUENCIAS.map(() => null);   // candidato em andamento em cada frequência

  const db = (espectro, i) => Math.max(espectro[i], -200);   // silêncio total pode vir como -Infinity
  function valores(espectro, b) {
    const nivel = Math.max(db(espectro, b - 1), db(espectro, b), db(espectro, b + 1));   // a frequência pode cair entre duas posições
    let vizinhas = 0;
    for (let d = 5; d <= 12; d++) vizinhas += db(espectro, b - d) + db(espectro, b + d);
    return [nivel, nivel - vizinhas / 16];
  }
  const mediana = (v) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)];

  // Recebe um espectro (dB por posição) e o horário dele (ms).
  // Devolve os candidatos a bip encerrados agora: [{ indice, tPico, novidade }].
  return function analisar(espectro, t) {
    leituras.push({ t, valores: bins.map((b) => valores(espectro, b)) });
    while (leituras[0].t < t + ANTES[0] - DEPOIS[1]) leituras.shift();

    const candidatos = [];
    // Só dá para decidir sobre instantes que já têm o trecho "depois" completo
    for (const atual of leituras) {
      if (atual.t <= analisadoAte || atual.t > t - DEPOIS[1]) continue;
      analisadoAte = atual.t;
      const trecho = ([de, ate]) => leituras.filter((l) => l.t >= atual.t + de && l.t <= atual.t + ate);
      const antes = trecho(ANTES);
      const depois = trecho(DEPOIS);
      if (antes.length < 3 || depois.length < 3) continue;

      FREQUENCIAS.forEach((_, j) => {
        // novidade de q (0 = nível, 1 = destaque): agora menos o maior entre "antes" e "depois"
        const novidade = (q) => atual.valores[j][q] -
          Math.max(mediana(antes.map((l) => l.valores[j][q])), mediana(depois.map((l) => l.valores[j][q])));
        const nivel = novidade(0);
        const ehBip = nivel >= LIMIAR_NIVEL_DB && novidade(1) >= LIMIAR_DESTAQUE_DB;
        const pico = picos[j];
        if (ehBip) {
          // guarda o instante de maior novidade (o centro do bip)
          if (!pico || nivel > pico.novidade) picos[j] = { indice: j, tPico: atual.t, novidade: nivel };
        } else if (pico) {
          candidatos.push(pico);   // saiu do bip: candidato encerrado
          picos[j] = null;
        }
      });
    }
    return candidatos;
  };
}

// Hora (ms) em que saiu da fonte o bip de índice `indice`, para um bip que chegou em `chegada`.
// Os bips saem a cada 10 s a partir do minuto cheio, mais o `atraso` com que o FFmpeg
// realmente começou (~0,1 s, medido pela fonte). O índice diz qual dos 6 do minuto foi.
// (Latências acima de 60 s seriam ambíguas, o que não acontece aqui.)
export function horaDeEnvio(indice, chegada, atraso = 0) {
  const k = Math.floor((chegada - atraso) / 10000);   // último bip (múltiplo de 10 s) antes da chegada
  const voltar = (((k - indice) % 6) + 6) % 6;
  return (k - voltar) * 10000 + atraso;
}

// Confirmação: aceita uma latência quando outro bip recente (de outro envio) concorda com ela
export function criarConfirmador(toleranciaMs = 100, memoriaMs = 35000) {
  let recentes = [];   // { latencia, envio, t }
  return function confirmar(latencia, envio, t) {
    recentes = recentes.filter((r) => t - r.t <= memoriaMs);
    const confirma = recentes.some((r) => r.envio !== envio && Math.abs(r.latencia - latencia) <= toleranciaMs);
    recentes.push({ latencia, envio, t });
    return confirma;
  };
}
