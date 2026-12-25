# Stage 1: Build the Vite app
FROM node:20-alpine AS build
ARG VITE_BASE=/
WORKDIR /app

COPY package*.json ./
RUN npm ci --include=dev

COPY . .
RUN NODE_ENV=production npm run build -- --base=$VITE_BASE

# Stage 2: Serve with Caddy
FROM caddy:alpine
ARG VITE_BASE=/

COPY --from=build /app/dist /srv-staging

RUN if [ "$VITE_BASE" != "/" ]; then \
      SUBPATH=$(echo "$VITE_BASE" | sed 's/\/$//' | sed 's/^\///') && \
      mkdir -p "/srv/$SUBPATH" && \
      mv /srv-staging/* "/srv/$SUBPATH/" && \
      rm -rf /srv-staging; \
    else \
      mv /srv-staging /srv; \
    fi

COPY Caddyfile.prod /etc/caddy/Caddyfile
