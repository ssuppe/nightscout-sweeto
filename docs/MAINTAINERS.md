# Maintainer & Deployment Guide

This guide covers production deployment, local container verification, and release packaging for **Nightscout Sweeto** maintainers.

---

## Deployment Architecture

Nightscout Sweeto is deployed as a standalone Docker container served by Caddy. It can be hosted at the root of a domain or under a subpath (e.g. `/sweeto/`).

```
Browser → Reverse Proxy (optional) → sweeto container (caddy:alpine)
```

### Deployment Files

| File | Purpose |
|---|---|
| [`Dockerfile`](../Dockerfile) | 2-stage build: `node:20-alpine` → `caddy:alpine` |
| [`Caddyfile.prod`](../Caddyfile.prod) | Internal container Caddy config (SPA routing + `/api/nurse/*` proxy) |
| [`docker-compose.yml`](../docker-compose.yml) | Local source build compose on port `8121` |
| [`docker-deploy/`](../docker-deploy/) | Standalone Docker deployment bundle for NAS / Portainer / VPS users |
| [`justfile`](../justfile) | Task runner for `dev`, `test`, `build`, `run-local`, and `release` |

---

## Verifying Container Locally

```bash
just run-local
# Accessible at http://localhost:8121/
```

Or via Docker Compose:
```bash
docker compose up --build -d
```

---

## Creating Releases & Standalone Deployment ZIPs

```bash
just release v1.0.0
```

This runs [`docker-deploy/make_release.sh`](../docker-deploy/make_release.sh) to package `docker-deploy/` into a clean standalone ZIP and publishes a GitHub Release via `gh`.

---

## Task Runner Reference (`just`)

| Command | Description |
|---|---|
| `just dev` | Start Vite development server |
| `just test` | Run Vitest unit test suite |
| `just lint` | Run `oxlint` static checks |
| `just build` | Build production Docker image locally |
| `just run-local` | Run production container locally on port `8121` |
| `just release <version>` | Package standalone deployment ZIP and publish GitHub Release |
