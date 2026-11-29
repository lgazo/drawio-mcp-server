# =============================================================================
# Draw.io MCP Server — Distroless Container
# =============================================================================
# Multi-stage build:
#   1. build   — compile TypeScript, then deploy the server with production
#                dependencies only
#   2. runtime — the deployed server, without pnpm
# =============================================================================

# ---------------------------------------------------------------------------
# Stage 1: Build TypeScript
# ---------------------------------------------------------------------------
FROM node:26.7.0-alpine3.24 AS build

WORKDIR /app

# Node 25+ no longer ships corepack. It activates the pnpm version in the
# packageManager field of package.json.
RUN npm install --global corepack@0.36.0 && corepack enable

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.json ./
COPY packages ./packages

RUN pnpm install --frozen-lockfile

# Build order matters: the server's `vendor:compat` step copies
# ../drawio-mcp-compat/src, its build copies the bundled plugin from
# node_modules/drawio-mcp-plugin/dist, and tsc type-checks
# src/real-environment/, which imports drawio-mcp-dev-proxy.
RUN pnpm --filter drawio-mcp-compat run build \
 && pnpm --filter drawio-mcp-dev-proxy run build \
 && pnpm --filter drawio-mcp-plugin run build \
 && pnpm --filter drawio-mcp-server run build

# The server's build/ and its production dependencies, without workspace links.
RUN pnpm --filter drawio-mcp-server deploy --prod /prod/drawio-mcp-server

# ---------------------------------------------------------------------------
# Stage 2: Runtime
# ---------------------------------------------------------------------------
FROM node:26.7.0-alpine3.24 AS runtime

WORKDIR /app

COPY --from=build /prod/drawio-mcp-server ./packages/drawio-mcp-server

EXPOSE 3333 3000

# TLS material (auto-generated when --tls --tls-auto is set).
# Mount a host volume here to persist the local CA across container recreations:
#   docker run -v drawio-mcp-tls:/data/drawio-mcp-server/tls drawio-mcp-server ...
ENV XDG_DATA_HOME=/data
VOLUME ["/data/drawio-mcp-server/tls"]

CMD ["node", "packages/drawio-mcp-server/build/index.js", "--editor"]
