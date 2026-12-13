# SCHMACKOFATZ als Home-Assistant-Add-on (aarch64, Raspberry Pi).
#
# HA baut ein Add-on nur aus seinem eigenen Ordner; an den restlichen Repo-Inhalt
# kommt der Build nicht heran. Deshalb wird der App-Code aus GitHub geklont.
# APP_REPO lässt sich für einen lokalen Testbau auf einen git-daemon umbiegen.

# ---- Builder: Abhängigkeiten + SvelteKit-Build ----
FROM node:24-bookworm-slim AS builder
ARG APP_REPO=https://github.com/acebarn/recipe-cards.git
ARG APP_REF=main
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates git python3 make g++ \
 && rm -rf /var/lib/apt/lists/*
# Cache-Buster: ändert sich mit jedem Commit auf APP_REF und erzwingt so einen
# frischen Clone statt des Docker-Caches.
ADD "https://api.github.com/repos/acebarn/recipe-cards/commits/${APP_REF}" /tmp/app-commit.json
RUN git clone --depth 1 --branch "${APP_REF}" "${APP_REPO}" /app
WORKDIR /app
RUN npm ci \
 && npm run build \
 && npm prune --omit=dev

# ---- Runtime: Node + Typst + rclone + yt-dlp ----
FROM node:24-bookworm-slim
ARG TYPST_VERSION=v0.14.2
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl xz-utils rclone jq sqlite3 \
 && rm -rf /var/lib/apt/lists/*
RUN curl -fsSL "https://github.com/typst/typst/releases/download/${TYPST_VERSION}/typst-aarch64-unknown-linux-musl.tar.xz" -o /tmp/typst.tar.xz \
 && tar -xJf /tmp/typst.tar.xz -C /tmp \
 && mv /tmp/typst-aarch64-unknown-linux-musl/typst /usr/local/bin/typst \
 && rm -rf /tmp/typst* \
 && typst --version
# yt-dlp für den Instagram-Reel-Import (nur Caption)
RUN curl -fsSL "https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux_aarch64" -o /usr/local/bin/yt-dlp \
 && chmod +x /usr/local/bin/yt-dlp \
 && yt-dlp --version

WORKDIR /app
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/build ./build
COPY --from=builder /app/core ./core
COPY --from=builder /app/scripts ./scripts
COPY --from=builder /app/templates ./templates
COPY --from=builder /app/fonts ./fonts
COPY --from=builder /app/package.json ./
COPY run.sh /run.sh
RUN chmod +x /run.sh

ENV NODE_ENV=production PORT=3000
CMD ["/run.sh"]
