# SmartRoute Multi-Stage Production Dockerfile (C17 Core + Benchmarks + Vite 3D Web App)
FROM node:22-bookworm AS builder

RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential \
    gcc \
    valgrind \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package*.json ./
RUN npm ci

COPY . .

# 1. Compile and execute C17 unit tests, ASan verification, and native benchmarks
RUN make test && make bench && make data && make report && make web-build

# 2. Lightweight runtime image serving the 3D application on port 3000
FROM node:22-bookworm-slim
WORKDIR /app
COPY --from=builder /app/package*.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/report ./report
COPY --from=builder /app/data ./data
COPY --from=builder /app/core/build ./core/build

EXPOSE 3000
CMD ["sh", "-c", "npx vite preview --host 0.0.0.0 --port ${PORT:-3000}"]
