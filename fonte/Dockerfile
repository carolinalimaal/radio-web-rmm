FROM debian:bookworm-slim
# FFmpeg (codificação) e curl (para checar se o Icecast está no ar)
RUN apt-get update \
 && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends ffmpeg curl ca-certificates \
 && rm -rf /var/lib/apt/lists/*
COPY fonte.sh /fonte.sh
CMD ["bash", "/fonte.sh"]
