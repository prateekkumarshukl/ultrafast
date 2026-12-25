# Single Render Web Service: Next.js frontend + Node.js media backend.
FROM node:22-bookworm-slim AS deps
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg python3 python3-venv && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json ./
COPY frontend/package.json frontend/package.json
COPY backend/package.json backend/package.json
RUN npm install

FROM node:22-bookworm-slim AS build
# Keep API calls same-origin; Next.js rewrites /api and /health to the private backend.
ARG NEXT_PUBLIC_API_BASE_URL=
ENV NEXT_PUBLIC_API_BASE_URL=${NEXT_PUBLIC_API_BASE_URL}
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg python3 python3-venv && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

FROM node:22-bookworm-slim AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg python3 python3-venv ca-certificates && rm -rf /var/lib/apt/lists/*
RUN python3 -m venv /opt/yt-dlp && /opt/yt-dlp/bin/pip install --no-cache-dir "yt-dlp[default]"
ENV PATH="/opt/yt-dlp/bin:${PATH}"
ENV YTDLP_PATH=/opt/yt-dlp/bin/yt-dlp
ENV NODE_ENV=production
# Render exposes the Next.js process on PORT (normally 10000).
# The backend has its own private port so it cannot collide with Next.js.
ENV BACKEND_PORT=4100
ENV BACKEND_HOST=127.0.0.1
ENV TEMP_DIR=/tmp/ultrafast
WORKDIR /app
COPY --from=build /app ./
RUN mkdir -p /tmp/ultrafast && chmod 700 /tmp/ultrafast
EXPOSE 10000
CMD ["npm", "start"]
