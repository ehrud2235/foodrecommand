# LOOPLAND 서버 + 운영자 대시보드. 데이터(SQLite)는 /app/data 볼륨에 남는다.
# 빌드: docker build -t loopland .
# 실행: docker run -p 4300:4300 -v loopland-data:/app/data loopland
# 회사망처럼 TLS를 다시 서명하는 프록시 뒤라면 그 CA를 믿는 Node 22 이미지를 NODE_IMAGE로 넘긴다.
ARG NODE_IMAGE=node:22-slim
FROM ${NODE_IMAGE}

WORKDIR /app
COPY package.json package-lock.json ./
# 서버는 tsx로 TypeScript를 바로 실행하므로 개발 의존성도 설치한다.
RUN npm ci && npm cache clean --force

COPY . .
RUN npm run build:web && mkdir -p /app/data && chown -R node:node /app/data

ENV LOOPLAND_HOST=0.0.0.0 \
    LOOPLAND_PORT=4300 \
    LOOPLAND_DB=/app/data/loopland.db
EXPOSE 4300
VOLUME ["/app/data"]
USER node

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:4300/').then((r)=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

# npm을 거치지 않고 node를 바로 띄워 SIGTERM을 서버가 직접 받게 한다(실행 중인 실행기도 정리).
CMD ["node", "--disable-warning=ExperimentalWarning", "--import", "tsx", "server/src/index.ts"]
