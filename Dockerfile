# One image for api, worker, seed and web (compose picks the command).
FROM node:22-slim
WORKDIR /app

COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci --no-audit --no-fund
# PDF rendering uses headless Chromium; keep it outside root's home so the non-root user can launch it.
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
RUN npx playwright install --with-deps --only-shell chromium

COPY tsconfig.base.json ./
COPY packages packages
COPY apps apps
COPY deploy deploy

# Next.js resolves rewrites at build time, so the API address inside compose is baked in here.
ARG API_URL=http://api:4000
ENV API_URL=$API_URL
RUN npm run build

ENV NODE_ENV=production

# Local file storage and captured mail live under /app/.data (mount a volume there, or use STORAGE=s3).
RUN mkdir -p /app/.data && chown -R node:node /app/.data
USER node

# Cloud Run: API + worker + web in one container (deploy/start.sh). Compose sets its own command per service.
CMD ["bash", "deploy/start.sh"]
