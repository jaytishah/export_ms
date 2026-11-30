# One image for api, worker, seed and web (compose picks the command).
FROM node:22-slim
WORKDIR /app

COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci --no-audit --no-fund
RUN npx playwright install --with-deps --only-shell chromium

COPY tsconfig.base.json ./
COPY packages packages
COPY apps apps

# Next.js resolves rewrites at build time, so the API address inside compose is baked in here.
ARG API_URL=http://api:4000
ENV API_URL=$API_URL
RUN npm run build

ENV NODE_ENV=production
