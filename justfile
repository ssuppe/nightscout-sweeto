# justfile — Nightscout Sweeto build and task runner
# Run from the nightscout-sweeto project root.

set dotenv-load

# --- CONFIG (override via .env or private.just) ---
IMAGE_NAME := "nightscout-sweeto"
VITE_BASE  := "/"

# --- LOCAL DEV ---
dev:
    npm run dev

test:
    npm test

lint:
    npm run lint

# --- BUILD ---
build:
    @echo "Building Docker image (base={{VITE_BASE}})..."
    docker build --build-arg VITE_BASE={{VITE_BASE}} -t {{IMAGE_NAME}}:latest .

run-local: build
    @echo "Running locally at http://localhost:8121/"
    docker run --rm -p 8121:80 {{IMAGE_NAME}}:latest

# --- RELEASE ---
# Package deployment ZIP and publish a release via gh CLI (e.g. `just release v1.0.0`)
release version:
    @echo "Building deployment release package..."
    cd docker-deploy && bash make_release.sh
    @ZIP_FILE=$$(ls -t docker-deploy/releases/*-deployment.zip | head -n 1); \
    echo "Publishing GitHub Release {{version}} with $$ZIP_FILE..."; \
    gh release create {{version}} "$$ZIP_FILE" --title "Release {{version}}" --notes "Standalone Docker deployment package for Nightscout Sweeto."

# Load VM-specific deployment targets if they exist (git-ignored)
import? "private.just"
