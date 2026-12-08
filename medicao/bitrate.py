#!/usr/bin/env python3
"""
Medição de bitrate real e consumo de banda da Rádio Web.

Baixa a transmissão ao vivo das 4 versões AO MESMO TEMPO (mesmo trecho de música)
por N segundos e calcula, para cada uma:
  - bitrate real = bytes recebidos × 8 ÷ duração;
  - quanto fica acima do nominal (custo do container: MPEG-TS no HLS);
  - consumo por hora de um ouvinte (MB/h);
  - banda de saída do servidor para N ouvintes (cada ouvinte recebe uma cópia).

Cuidados de medição:
  - MP3 (Icecast): os primeiros segundos são descartados, porque ao conectar o
    Icecast manda uma rajada do passado (burst-size), que inflaria o resultado.
  - HLS: os segmentos que já estavam na playlist ao começar são ignorados; contam
    só os segmentos novos, e a duração usada é a do próprio áudio (#EXTINF).
    Não entram na conta as playlists (.m3u8) e os cabeçalhos HTTP.

Uso (só biblioteca padrão do Python, não precisa instalar nada):
  python3 medicao/bitrate.py                       # 60 s em http://localhost:8000
  python3 medicao/bitrate.py --segundos 120
  python3 medicao/bitrate.py --url https://xxxx.trycloudflare.com
"""
import argparse
import csv
import threading
import time
import urllib.request
from datetime import datetime
from pathlib import Path

# Versões medidas: (nome, bitrate nominal em kbps, tipo, caminho no servidor)
VERSOES = [
    ('MP3 128 · Icecast', 128, 'mp3', '/radio.mp3'),
    ('AAC 128 · HLS', 128, 'hls', '/hls/128k/index.m3u8'),
    ('AAC 64 · HLS', 64, 'hls', '/hls/64k/index.m3u8'),
    ('AAC 32 · HLS', 32, 'hls', '/hls/32k/index.m3u8'),
]


def baixar(url):
    """Baixa um arquivo inteiro (playlist ou segmento)."""
    with urllib.request.urlopen(url, timeout=10) as resposta:
        return resposta.read()


def medir_mp3(url, segundos, descarte):
    """Lê o fluxo contínuo. Conta só os bytes depois dos `descarte` primeiros segundos."""
    inicio = time.monotonic()
    fim = inicio + descarte + segundos
    bytes_contados = 0
    t_contagem = None
    with urllib.request.urlopen(f'{url}?t={time.time()}', timeout=10) as fluxo:
        while (agora := time.monotonic()) < fim:
            pedaco = fluxo.read(4096)
            if not pedaco:
                raise RuntimeError('o servidor encerrou o fluxo')
            if agora - inicio >= descarte:   # rajada inicial já passou
                if t_contagem is None:
                    t_contagem = agora
                else:
                    bytes_contados += len(pedaco)
    return bytes_contados, time.monotonic() - t_contagem


def segmentos(playlist, base):
    """Lê uma playlist de variante: lista de (url do segmento, duração em s)."""
    lista, duracao = [], None
    for linha in playlist.decode().splitlines():
        if linha.startswith('#EXTINF:'):
            duracao = float(linha[8:].split(',')[0])
        elif linha and not linha.startswith('#'):
            lista.append((base + linha, duracao))
    return lista


def medir_hls(url, segundos):
    """Acompanha a playlist e baixa cada segmento novo, como um player faria."""
    base = url.rsplit('/', 1)[0] + '/'
    ja_vistos = {u for u, _ in segmentos(baixar(url), base)}   # segmentos antigos: ignorados
    fim = time.monotonic() + segundos
    bytes_contados, duracao_audio = 0, 0.0
    while time.monotonic() < fim:
        for seg_url, duracao in segmentos(baixar(url), base):
            if seg_url not in ja_vistos:
                ja_vistos.add(seg_url)
                bytes_contados += len(baixar(seg_url))
                duracao_audio += duracao
        time.sleep(0.5)   # segmentos de 2 s: olhar a playlist 4× por segmento basta
    return bytes_contados, duracao_audio


def main():
    args = argparse.ArgumentParser(description=__doc__.split('\n')[1])
    args.add_argument('--url', default='http://localhost:8000', help='endereço da rádio')
    args.add_argument('--segundos', type=int, default=60, help='duração da medição (padrão 60)')
    args.add_argument('--descarte', type=int, default=5, help='segundos iniciais descartados no MP3 (padrão 5)')
    args.add_argument('--ouvintes', default='1,10,50,100', help='números de ouvintes para a banda do servidor')
    a = args.parse_args()
    url = a.url.rstrip('/')
    ouvintes = [int(n) for n in a.ouvintes.split(',')]

    # Mede as 4 versões em paralelo (uma thread para cada)
    resultados = {}

    def medir(nome, tipo, caminho):
        try:
            if tipo == 'mp3':
                resultados[nome] = medir_mp3(url + caminho, a.segundos, a.descarte)
            else:
                resultados[nome] = medir_hls(url + caminho, a.segundos)
        except Exception as erro:
            resultados[nome] = erro

    print(f'Medindo {url} por {a.segundos} s (as 4 versões ao mesmo tempo)...')
    threads = [threading.Thread(target=medir, args=(n, t, c)) for n, _, t, c in VERSOES]
    for t in threads:
        t.start()
    for t in threads:
        t.join()

    # Tabela no terminal + CSV
    cab_banda = [f'{n} ouv. (Mbps)' for n in ouvintes]
    print()
    print(f'{"Versão":<20}{"Nominal":>9}{"Real":>9}{"Acima":>8}{"MB/hora":>9}' +
          ''.join(f'{c:>17}' for c in cab_banda))
    linhas_csv = []
    for nome, nominal, _, _ in VERSOES:
        r = resultados.get(nome)
        if isinstance(r, Exception) or not r or not r[1]:
            print(f'{nome:<20} erro: {r or "nenhum dado recebido"}')
            continue
        nbytes, duracao = r
        real = nbytes * 8 / duracao / 1000           # kbps
        acima = (real / nominal - 1) * 100            # %
        mb_hora = real * 1000 / 8 * 3600 / 1e6        # MB por hora
        bandas = [real * n / 1000 for n in ouvintes]  # Mbps no servidor
        print(f'{nome:<20}{nominal:>9}{real:>9.1f}{acima:>+7.1f}%{mb_hora:>9.1f}' +
              ''.join(f'{b:>17.2f}' for b in bandas))
        linhas_csv.append([nome, nominal, f'{real:.1f}', f'{acima:.1f}', f'{mb_hora:.1f}',
                           nbytes, f'{duracao:.2f}'] + [f'{b:.2f}' for b in bandas])

    pasta = Path(__file__).parent / 'resultados'
    pasta.mkdir(exist_ok=True)
    arquivo = pasta / f'bitrate-{datetime.now():%Y-%m-%d_%H-%M-%S}.csv'
    with open(arquivo, 'w', newline='', encoding='utf-8') as f:
        w = csv.writer(f, delimiter=';')
        w.writerow(['versao', 'nominal_kbps', 'real_kbps', 'acima_nominal_pct', 'mb_por_hora',
                    'bytes', 'duracao_s'] + [f'servidor_{n}_ouvintes_mbps' for n in ouvintes])
        # vírgula decimal, como o Excel em português
        w.writerows([[str(c).replace('.', ',') for c in linha] for linha in linhas_csv])
    print(f'\nKbps = kilobits/s · MB/hora = consumo de um ouvinte · Mbps = banda de saída do servidor')
    print(f'Resultado salvo em {arquivo}')


if __name__ == '__main__':
    main()
