# Experimento principal — 08/12/2026

Pergunta: a adaptação de bitrate reduz os travamentos quando a rede piora, e qual o custo
disso em qualidade (bitrate), consumo de banda e latência?

## Condições

- Rádio local (`http://localhost:8000`), Chrome, um ouvinte.
- Cada modo tocado por ~3 min, na ordem da tabela.
- **Banda limitada:** Chrome DevTools → Network → perfil personalizado de **80 kbps**.
- Dados tirados do histórico da página (resumo de cada sessão).

## Resultados

| Modo | Condição | Duração | Travamentos | Tempo travado | Bitrate médio | Recebido (player) | Latência média |
|---|---|---|---|---|---|---|---|
| Automático | normal | 3 min 35 s | 0 | 0,0 s (0%) | 128 kbps | 3,96 MB | 7,42 s (21 medições) |
| AAC 128 fixo | normal | 3 min 16 s | 0 | 0,0 s (0%) | 128 kbps | 3,63 MB | 7,90 s (19 medições) |
| MP3 Icecast | normal | 3 min 54 s | 0 | 0,0 s (0%) | 128 kbps | — ¹ | 8,29 s (22 medições) |
| Automático | 80 kbps | 3 min 10 s | 49 | 15,3 s (8%) | 58 kbps | 1,51 MB | 14,64 s (6 medições) |
| AAC 128 fixo | 80 kbps | 3 min 07 s | 33 | 113,3 s (61%) | 128 kbps | 1,25 MB | — ² |
| MP3 Icecast | 80 kbps | 3 min 28 s | 21 | 68,1 s (33%) | 128 kbps | — ¹ | 17,28 s (1 medição) ³ |

1. O navegador não informa os bytes recebidos de um `<audio>` comum (só o hls.js informa).
2. Com travamentos a cada ~5 s, o detector não confirmou dois bips seguidos (não registra medição duvidosa).
3. Medida só no início; depois, cada travamento atrasou ainda mais o MP3.

Conferência da latência no HLS (bip × relógio do HLS, `PROGRAM-DATE-TIME`): diferença média de
26 ms (Automático normal), 22 ms (128 fixo normal) e 22 ms (Automático limitado).

## Observações

- **Rede normal:** o Automático ficou em 128k o tempo todo; comportamento igual ao 128 fixo.
- **Automático com 80 kbps:** começou em 64k. Quase todos os 49 travamentos duraram ~0,1 s:
  a versão 64k precisa de ~73–76 kbps com o container MPEG-TS, colada no limite. Às 11:22:32
  desceu para 32k e **não travou mais**. Por isso o tempo travado descreve melhor que a contagem.
- **AAC 128 fixo com 80 kbps:** além de travar 61% do tempo, o player **pulou segmentos** para
  não sair da janela ao vivo (no log do Nginx: 55 segmentos pedidos de ~93 gerados).
- **MP3 com 80 kbps:** padrão regular de ~6 s tocando e ~3,7 s travado. 128 kbps num link de
  80 kbps só podem tocar ~62% do tempo (~38% travado); medido: 33%. O MP3 não perde áudio, mas
  cada travamento aumenta a latência de forma permanente.

## Limitação

O DevTools simula o limite **dentro do navegador**: o servidor continua enviando na velocidade
normal. Travamentos, bitrate e latência valem (o player sentiu o limite), mas o consumo de banda
medido no servidor não vale para a condição limitada. O consumo de cada versão vem do
`medicao/bitrate.py`.
