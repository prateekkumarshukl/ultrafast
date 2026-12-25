
FROM node:22-bookworm-slim

# System dependencies
RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    python3 \
    python3-venv \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install backend dependencies
COPY package.json ./
COPY tsconfig.json ./
COPY src ./src

RUN npm install

# Compile TypeScript
RUN npm run build

# Remove development dependencies
RUN npm prune --omit=dev

# Install yt-dlp
RUN python3 -m venv /opt/yt-dlp \
    && /opt/yt-dlp/bin/pip install --no-cache-dir "yt-dlp[default]"

ENV PATH="/opt/yt-dlp/bin:${PATH}"
ENV YTDLP_PATH="/opt/yt-dlp/bin/yt-dlp"

# Vercel container configuration
ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=80

# Conservative limits for Vercel's Hobby function duration
ENV TEMP_DIR=/tmp/ultrafast
ENV MAX_FILE_SIZE_BYTES=450000000
ENV MAX_JOB_SECONDS=240
ENV MAX_CONCURRENT_JOBS=1

RUN mkdir -p /tmp/ultrafast && chmod 700 /tmp/ultrafast

EXPOSE 80

CMD ["npm", "start"]
