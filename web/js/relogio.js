// Relógio sincronizado com o servidor, no estilo do NTP.
// Para medir a latência, a página precisa saber a hora do servidor (é por ela que
// os bips são enviados). O relógio do computador do ouvinte pode estar errado em
// alguns segundos, então medimos a diferença entre os dois:
//
//   local: envia o pedido (t1) ......................... recebe a resposta (t2)
//   servidor:                    responde com a hora (s)
//
//   RTT (ida e volta) = t2 - t1
//   supondo ida e volta iguais, s corresponde ao instante local (t1 + t2) / 2
//   desvio = s - (t1 + t2) / 2       (incerteza: ± RTT / 2)
//
// Fazemos várias medições e ficamos com a de menor RTT (a mais precisa).

let desvio = null;      // ms a somar ao relógio local para obter a hora do servidor
let incerteza = null;   // ms (metade do menor RTT)

// Relógio local em ms. performance.now() não "pula" se o sistema ajustar a hora.
const agoraLocal = () => performance.timeOrigin + performance.now();

export async function sincronizar(amostras = 8) {
  let melhor = null;
  for (let i = 0; i < amostras; i++) {
    try {
      const t1 = agoraLocal();
      const resposta = await fetch(`/time?n=${Date.now()}-${i}`, { cache: 'no-store' });
      const s = parseFloat(await resposta.text()) * 1000;
      const t2 = agoraLocal();
      const rtt = t2 - t1;
      if (!melhor || rtt < melhor.rtt) melhor = { rtt, desvio: s - (t1 + t2) / 2 };
    } catch {
      // falhou uma medição (rede): segue para a próxima
    }
  }
  if (melhor) {
    desvio = melhor.desvio;
    incerteza = melhor.rtt / 2;
  }
  return { desvio, incerteza };
}

// Hora do servidor agora (ms desde 1970), ou null se ainda não sincronizou
export const horaServidor = () => (desvio == null ? null : agoraLocal() + desvio);
