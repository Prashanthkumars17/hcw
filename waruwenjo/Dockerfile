# WaruWenJo wrapper frontend: built from source, served by nginx.
FROM docker.io/node:22-bookworm-slim AS builder
WORKDIR /usr/src/app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM docker.io/nginxinc/nginx-unprivileged:1.28-bookworm AS waruwenjo
COPY --from=builder /usr/src/app/dist/waruwenjo/browser/ /usr/share/nginx/html/
COPY nginx.conf.template /etc/nginx/templates/default.conf.template
