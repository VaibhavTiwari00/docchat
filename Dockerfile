# Multi-stage build: the first stage has the compiler and all dev tools, the second
# stage gets only the compiled JavaScript and production packages. The final image is
# smaller and contains no TypeScript, test tools or source maps that are not needed.

# ---- Build stage: compile TypeScript to dist/ ----
FROM node:26-slim AS build
WORKDIR /app
# Copy the package files first: Docker caches this layer, so npm ci only runs again
# when dependencies change, not on every code change.
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build

# ---- Runtime stage: what actually runs ----
FROM node:26-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist
COPY migrations ./migrations
COPY public ./public

# The node image has a non-root user called node. If the app is ever compromised,
# the attacker does not get root inside the container.
USER node
EXPOSE 3000

# Docker marks the container unhealthy when /health fails. The slim image has no curl,
# so Node's built-in fetch does the check.
HEALTHCHECK --interval=10s --timeout=3s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://localhost:' + (process.env.PORT || 3000) + '/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"

# Apply pending migrations, then start the server. exec replaces the shell with node,
# so node receives the stop signal from Docker and shuts down gracefully.
CMD ["sh", "-c", "node dist/migrate.js && exec node dist/index.js"]
