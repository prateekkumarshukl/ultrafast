
FROM node:22-bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    python3 \
    python3-venv \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json ./
COPY tsconfig.json ./
COPY src ./src

RUN npm install
RUN npm run build
RUN npm prune --omit=dev

RUN python3 -m venv /opt/yt-dlp \
    && /opt/yt-dlp/bin/pip install --no-cache-dir "yt-dlp[default]"

ENV PATH="/opt/yt-dlp/bin:${PATH}"
ENV YTDLP_PATH="/opt/yt-dlp/bin/yt-dlp"

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=80

ENV TEMP_DIR=/tmp/ultrafast
ENV MAX_FILE_SIZE_BYTES=450000000
ENV MAX_JOB_SECONDS=240
ENV MAX_CONCURRENT_JOBS=1

RUN mkdir -p /tmp/ultrafast && chmod 700 /tmp/ultrafast

EXPOSE 80

CMD ["npm", "start"]
