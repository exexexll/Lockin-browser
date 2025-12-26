FROM node:20-alpine

WORKDIR /app

# Install pnpm
RUN npm install -g pnpm

# Copy workspace config
COPY package.json pnpm-lock.yaml* ./

# Copy package files for dependency resolution
COPY packages/ ./packages/

# Install dependencies
RUN pnpm install --frozen-lockfile

# Copy backend source
COPY apps/backend/ ./apps/backend/

# Build
WORKDIR /app/apps/backend
RUN pnpm build

# Expose port
EXPOSE 3001

# Run
CMD ["node", "dist/index.js"]

