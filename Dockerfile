# Immutable multi-platform index for the official Node 24.24.0 Trixie image.
FROM node:24.24.0-trixie-slim@sha256:696012ce8fdf5dfaf5e4e65cfbfc0acb868dc62011226adcfb22e7f1b5e89cf7 AS build

ENV PUPPETEER_SKIP_DOWNLOAD=true
WORKDIR /build
COPY security/deployment/debian-bootstrap.sources /etc/apt/sources.list.d/debian.sources
COPY security/deployment/apt-snapshot.conf /etc/apt/apt.conf.d/99snapshot
RUN apt-get -o APT::Update::Error-Mode=any update \
 && apt-get install -y --no-install-recommends ca-certificates \
 && update-ca-certificates \
 && rm -rf /var/lib/apt/lists/*
COPY security/deployment/debian-snapshot.sources /etc/apt/sources.list.d/debian.sources
RUN apt-get -o APT::Update::Error-Mode=any update \
 && apt-get install -y --no-install-recommends build-essential python3 \
 && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY src ./src
COPY bin ./bin
COPY tsconfig.json vite.config.js vite-env.d.ts ./
RUN npm run build \
 && npm prune --omit=dev --no-audit --no-fund

FROM node:24.24.0-trixie-slim@sha256:696012ce8fdf5dfaf5e4e65cfbfc0acb868dc62011226adcfb22e7f1b5e89cf7 AS runtime
ENV NODE_ENV=production \
    PUPPETEER_SKIP_DOWNLOAD=true \
    PAH_BIND_ADDRESS=0.0.0.0 \
    HOME=/tmp \
    TMPDIR=/tmp
WORKDIR /app
COPY security/deployment/debian-bootstrap.sources /etc/apt/sources.list.d/debian.sources
COPY security/deployment/apt-snapshot.conf /etc/apt/apt.conf.d/99snapshot
RUN apt-get -o APT::Update::Error-Mode=any update \
 && apt-get install -y --no-install-recommends ca-certificates \
 && update-ca-certificates \
 && rm -rf /var/lib/apt/lists/*
COPY security/deployment/debian-snapshot.sources /etc/apt/sources.list.d/debian.sources
# npm is required by the build stage, but PAH's runtime uses only Node.js.
RUN apt-get -o APT::Update::Error-Mode=any update \
 && apt-cache madison ffmpeg | awk '{print $3}' | grep -Fxq '7:7.1.6-0+deb13u1' \
 && apt-get install -y --no-install-recommends ffmpeg=7:7.1.6-0+deb13u1 \
 && rm -rf /usr/local/lib/node_modules/npm \
 && rm -f /usr/local/bin/npm /usr/local/bin/npx \
 && test ! -e /usr/local/lib/node_modules/npm \
 && test ! -e /usr/local/bin/npm \
 && test ! -e /usr/local/bin/npx \
 && rm -rf /var/lib/apt/lists/* \
 && mkdir -p /archive \
 && chown node:node /archive
# Application code must not inherit the private modes of an administrator-
# staged build context. Keep it root-owned and normalize access independently
# from the runtime UID selected by Compose. a+rX gives directories traversal
# and preserves/adds execute only where an executable bit was already set.
COPY --from=build /build/package.json ./package.json
COPY --from=build /build/node_modules ./node_modules
COPY --from=build /build/dist ./dist
COPY bin ./bin
COPY security/deployment/archive-backup.mjs ./security/deployment/archive-backup.mjs
RUN chown -R root:root /app \
 && chmod -R a+rX,go-w,u-s,g-s /app \
 && test -z "$(find -P /app -xdev \( -type f -o -type d \) ! -user root -print -quit)" \
 && test -z "$(find -P /app -xdev \( -type f -o -type d \) -perm /0022 -print -quit)" \
 && test -z "$(find -P /app -xdev \( -type f -o -type d \) -perm /06000 -print -quit)" \
 && test -z "$(find -P /app -xdev -type d ! -perm -0005 -print -quit)" \
 && test -z "$(find -P /app -xdev -type f ! -perm -0004 -print -quit)" \
 && test -z "$(find -P /app -xdev -type f -perm /0111 ! -perm -0011 -print -quit)"
USER node
EXPOSE 3000
STOPSIGNAL SIGTERM
ENTRYPOINT ["node", "/app/bin/patreon-dl-server.js"]
CMD ["--data-dir", "/archive", "--port", "3000"]
