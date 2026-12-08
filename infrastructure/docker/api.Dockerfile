# Build context: repository root. Used for both the `api` and `worker` compose services (same image, different command).
# Authored and built on the same machine where compose was run: see docs/11-DEVOPS/DOCKER.md for what was actually verified.
FROM node:22-alpine AS build
WORKDIR /repo
# Manifests first so the dependency layer is cached until a package.json/lockfile changes.
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/package.json
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
RUN npm ci --workspace @synclayer/api --workspace @synclayer/shared --include-workspace-root
COPY packages/shared packages/shared
COPY apps/api apps/api
# The shared package is consumed from TypeScript source in development; ship compiled JS in the image.
RUN npx tsc -p packages/shared/tsconfig.build.json \
 && node -e "const f='packages/shared/package.json',p=JSON.parse(require('fs').readFileSync(f));p.main='dist/index.js';p.types='dist/index.d.ts';require('fs').writeFileSync(f,JSON.stringify(p,null,2))" \
 && npm run build -w @synclayer/api

FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /repo
COPY --from=build /repo/package.json /repo/package-lock.json ./
COPY --from=build /repo/packages/shared/package.json packages/shared/package.json
COPY --from=build /repo/packages/shared/dist packages/shared/dist
COPY --from=build /repo/apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY --from=build /repo/apps/api/dist apps/api/dist
RUN npm ci --omit=dev --workspace @synclayer/api --workspace @synclayer/shared --include-workspace-root \
 && addgroup -S app && adduser -S app -G app && mkdir -p /data/uploads && chown app:app /data/uploads
USER app
ENV UPLOAD_DIR=/data/uploads API_PORT=4000
EXPOSE 4000
HEALTHCHECK --interval=10s --timeout=3s --start-period=20s --retries=5 CMD wget -qO- http://127.0.0.1:4000/readyz >/dev/null || exit 1
CMD ["node", "apps/api/dist/server.js"]
