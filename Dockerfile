# Build stage
FROM node:24-alpine AS builder

WORKDIR /app

# Copy package files
COPY server/package*.json ./

# Install production dependencies only
RUN npm ci --omit=dev && npm cache clean --force

# Runtime stage
FROM node:24-alpine

# Pull in Alpine security fixes released after the base image was built
# (zlib, openssl, musl, …), then drop the package managers bundled with the
# image: the server only needs `node`, and npm/yarn/corepack ship their own
# dependency trees (undici, brace-expansion, …) that scanners flag.
RUN apk upgrade --no-cache \
 && rm -rf /usr/local/lib/node_modules/npm \
           /usr/local/lib/node_modules/corepack \
           /usr/local/bin/npm /usr/local/bin/npx \
           /usr/local/bin/corepack \
           /usr/local/bin/yarn /usr/local/bin/yarnpkg \
           /opt/yarn-*

WORKDIR /app

# Copy built dependencies from builder
COPY --from=builder /app/node_modules ./node_modules

# Copy server code (local node_modules/.env are excluded by .dockerignore)
COPY server/ .

# Create uploads directory
RUN mkdir -p uploads

ENV NODE_ENV=production

# Expose port
EXPOSE 3737

# Health check (node instead of curl, so no extra packages are needed)
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD ["node", "-e", "fetch('http://localhost:3737/health').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]

# Start server (npm isn't in the runtime image)
CMD ["node", "index.js"]
