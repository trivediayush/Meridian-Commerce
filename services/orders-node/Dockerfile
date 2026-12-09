# Stage 1: TypeScript build
FROM node:22-alpine AS builder
WORKDIR /build
COPY package.json ./
RUN npm install
COPY src ./src
RUN npx tsc --target ES2022 --module NodeNext --moduleResolution NodeNext --outDir dist --rootDir src src/index.ts

# Stage 2: Production runtime with non-root user and tini
FROM node:22-alpine AS runtime
RUN apk add --no-cache tini curl
WORKDIR /app
ENV NODE_ENV=production
COPY package.json ./
RUN npm install --omit=dev && npm cache clean --force
COPY --from=builder --chown=node:node /build/dist ./dist

USER node
EXPOSE 8083

HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
  CMD curl -fsS http://127.0.0.1:8083/readyz || exit 1

ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "dist/index.js"]
