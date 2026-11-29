#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { cors } from "hono/cors";

import EventEmitter from "node:events";
import { createServer } from "node:net";
import { createServer as createHttpsServer } from "node:https";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  readFileSync,
  existsSync,
  statSync,
  readdirSync,
  realpathSync,
} from "node:fs";
import { AddressInfo } from "node:net";

import { WebSocket, WebSocketServer } from "ws";
import { z } from "zod";
const VERSION = process.env.npm_package_version ?? "2.5.0";
import {
  buildConfig,
  defaultConfig,
  hasFlag,
  shouldShowHelp,
  type ServerConfig,
  getHttpFeatureConfig,
  type HttpFeatureConfig,
} from "./config.js";
import { installDesktopPlugin } from "./install-desktop-plugin.js";
import {
  bus_reply_stream,
  bus_request_stream,
  type ConnectedDocumentInfo,
  type Context,
  type CurrentDocumentPageInfo,
  type ResolvedDocumentTarget,
  type TargetDocumentSelector,
} from "./types.js";
import { create_bus } from "./emitter_bus.js";
import { nanoid_id_generator } from "./nanoid_id_generator.js";
import { create_request_queue } from "./request_queue.js";
import { create_logger as create_console_logger } from "./mcp_console_logger.js";
import {
  create_logger as create_server_logger,
  validLogLevels,
} from "./mcp_server_logger.js";
import {
  getLocalPluginPath,
  isUsingLocalAssets,
  getAssetRoot,
  ensureAssets,
  type AssetConfig,
} from "./assets/index.js";
import { registerAppShellResource } from "./app-resource.js";
import { registerTools } from "./tools/index.js";
import { createServerWithSchemaStripping } from "./register-tool.js";
import { target_document_field } from "./tools/shared.js";
import { resolveTlsMaterial, type ResolvedTlsMaterial } from "./tls/index.js";
import { resolveExportDir } from "./tls/paths.js";
import { handleCompatReport } from "./drawio-compat/log-report.js";

const fatalLog = create_console_logger();

if (process.argv[2] === "install") {
  const { runInstall } = await import("./install/index.js");
  try {
    const code = await runInstall(process.argv.slice(3));
    process.exit(code);
  } catch (err) {
    fatalLog.log("error", err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}

export type AppLogger = {
  log: (level: string, message?: any, ...data: any[]) => void;
  debug: (message?: any, ...data: any[]) => void;
};

export type DrawioMcpApp = {
  createMcpServer: () => McpServer;
  log: AppLogger;
  context: Context;
  emitter: EventEmitter;
  close: () => Promise<void>;
  startWebSocketServer: (
    extensionPort?: number,
    host?: string,
  ) => Promise<WebSocketServer>;
  startStdioTransport: () => Promise<void>;
  startHttpServer: (
    httpPort: number,
    config: ServerConfig,
    features: HttpFeatureConfig,
  ) => Promise<{ server: ReturnType<typeof serve>; port: number }>;
};

/**
 * Display help message and exit
 */
function showHelp(): never {
  fatalLog.log(
    "info",
    `
Draw.io MCP Server (${VERSION})

Usage: drawio-mcp-server [options]

Options:
  --extension-port, -p <number>  WebSocket server port for browser extension (default: 3333)
  --editor, -e                   Enable draw.io editor endpoint
  --http-port                    HTTP server port for Streamable HTTP transport (default: 3000)
  --transport                    Transport type: stdio, http (default: stdio)
  --asset-path <path>            Custom path for downloaded assets
  --host <ip>                    Bind address for all servers (default: 127.0.0.1; use ::1 for IPv6 loopback)
  --allowed-host <name>          Extra Host-header hostname allowed by the Host guards (repeatable; default: none)
  --cors-origin <origin>          Allowed browser origin for HTTP routes (repeatable; default: none)
  --allow-headerless-ws-clients   Allow WebSocket clients that send no Origin header (non-browser tooling; default: false)
  --export-dir <path>             Directory that export-diagram may write files to (default: per-OS data dir)
  --logger <mode>                Logger mode: console (stderr) or mcp-server (MCP notifications/message) (default: console)
  --tls                          Enable TLS (HTTPS + WSS) on HTTP and WebSocket endpoints
  --tls-cert <path>              Manual TLS cert PEM (requires --tls and --tls-key)
  --tls-key <path>               Manual TLS key PEM (requires --tls and --tls-cert)
  --tls-auto                     Auto-generate self-signed cert via local CA (requires --tls)
  --tls-dir <path>               Override XDG data dir for TLS material (default: per-OS)
  --install-desktop-plugin       Install mcp-plugin.js into draw.io desktop's plugins directory, then start normally
  --help, -h                     Show this help message

Examples:
  drawio-mcp-server                           # Use default extension port 3333
  drawio-mcp-server --extension-port 8080     # Use custom extension port 8080
  drawio-mcp-server -p 8080                   # Short form
  drawio-mcp-server --editor                  # Enable draw.io editor endpoint
  drawio-mcp-server -e --http                 # Enable editor and HTTP transport
  drawio-mcp-server --editor --asset-path /data/assets # Use custom asset path
  drawio-mcp-server --editor --tls --tls-auto    # HTTPS editor with auto self-signed cert
  drawio-mcp-server --install-desktop-plugin  # Install plugin into draw.io desktop, then run server
  `,
  );
  process.exit(0);
}

// No PORT constant needed - using dynamic config

async function checkPortAvailable(
  port: number,
  host?: string,
): Promise<boolean> {
  return new Promise((resolve) => {
    const server = createServer();

    server.listen({ port, host: host ?? "127.0.0.1" }, () => {
      server.close(() => resolve(true));
    });

    server.on("error", () => resolve(false));
  });
}

async function start_stdio_transport(
  createServer: () => McpServer,
  log: AppLogger,
): Promise<McpServer> {
  const server = createServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
  log.debug(`Draw.io MCP Server STDIO transport active`);
  return server;
}

function setupCors(app: Hono, origins?: string[]) {
  // GHSA-jvqm-g5ch-jh76: no CORS by default. A web page must not be able
  // to POST to /mcp; MCP clients and the extension (WebSocket) never
  // needed CORS. Opt in per-origin with --cors-origin.
  if (!origins || origins.length === 0) {
    return;
  }
  app.use(
    "*",
    cors({
      origin: origins,
      allowMethods: ["GET", "POST", "DELETE", "OPTIONS"],
      allowHeaders: [
        "Content-Type",
        "mcp-session-id",
        "Last-Event-ID",
        "mcp-protocol-version",
      ],
      exposeHeaders: ["mcp-session-id", "mcp-protocol-version"],
    }),
  );
}

function registerHealthRoute(app: Hono) {
  app.get("/health", (c) => c.json({ status: "ok" }));
}

function registerConfigRoute(
  app: Hono,
  config: ServerConfig,
  scheme: "http" | "https",
) {
  app.get("/api/config", (c) => {
    const serverUrl = `${scheme}://localhost:${config.httpPort}`;
    return c.json(
      config.webSocketUrl
        ? { serverUrl, websocketUrl: config.webSocketUrl }
        : { serverUrl, websocketPort: config.extensionPort },
    );
  });
}

function registerEditorRoutes(app: Hono, config: ServerConfig, log: AppLogger) {
  const assetConfig: AssetConfig = {
    assetPath: config.assetPath,
  };
  const isLocal = isUsingLocalAssets(assetConfig);
  const assetRoot = isLocal ? getAssetRoot(assetConfig) : null;
  const localPluginPath = getLocalPluginPath();

  app.get("/js/mcp-plugin.js", (c) => {
    if (existsSync(localPluginPath)) {
      const content = readFileSync(localPluginPath);
      c.header("Content-Type", "application/javascript");
      return c.body(content);
    }
    return c.text("Plugin not found", 404);
  });

  app.use("/*", async (c, next) => {
    let path = c.req.path;
    if (path === "" || path === "/") {
      path = "index.html";
    }

    if (!isLocal || !assetRoot) {
      await next();
      return;
    }

    let filePath = join(assetRoot, path);

    if (existsSync(filePath)) {
      const fileStats = statSync(filePath);

      if (fileStats.isDirectory()) {
        const normalizedPath = path.endsWith("/") ? path.slice(0, -1) : path;
        const parentDir = join(assetRoot, normalizedPath);
        if (existsSync(parentDir) && statSync(parentDir).isDirectory()) {
          const entries = readdirSync(parentDir);
          const firstFile = entries.find(
            (e: string) => !statSync(join(parentDir, e)).isDirectory(),
          );
          if (firstFile) {
            filePath = join(parentDir, firstFile);
          } else {
            await next();
            return;
          }
        } else {
          await next();
          return;
        }
      }

      let content = readFileSync(filePath);
      const ext = filePath.split(".").pop()?.toLowerCase();

      if (ext === "html") {
        const contentStr = content.toString("utf-8");
        if (
          contentStr.includes("</body>") &&
          !contentStr.includes("mcp-plugin.js")
        ) {
          const pluginScript = `<script src="/js/mcp-plugin.js"></script>`;
          content = Buffer.from(
            contentStr.replace("</body>", `${pluginScript}</body>`),
          );
        }
      }

      const contentTypes: Record<string, string> = {
        html: "text/html",
        css: "text/css",
        js: "application/javascript",
        json: "application/json",
        svg: "image/svg+xml",
        png: "image/png",
        ico: "image/x-icon",
        map: "application/json",
      };
      c.header("Content-Type", contentTypes[ext || ""] || "text/plain");
      return c.body(content);
    }
    await next();
  });

  app.get("/", (c) => {
    return c.redirect("/index.html?offline=1&local=1");
  });

  log.debug(`Draw.io editor enabled at: http://localhost:${config.httpPort}/`);
}

const WILDCARD_HOSTS = new Set(["0.0.0.0", "::"]);

/**
 * Host-header allowlist for the MCP SDK's DNS-rebinding protection.
 * SDK 1.32.1 compares the raw Host header including the port, so each
 * name is emitted bare and with `:<port>`. IPv6 names are bracketed the
 * way browsers send them. Wildcard binds add no entry — the SDK skips
 * the Host check when the list would be empty of real identities.
 */
export function deriveAllowedHosts(
  host: string | undefined,
  port: number,
  allowedHosts?: readonly string[],
): string[] {
  const names = ["localhost", "127.0.0.1", "[::1]"];
  if (host && !WILDCARD_HOSTS.has(host)) {
    const form =
      host.includes(":") && !host.startsWith("[") ? `[${host}]` : host;
    if (!names.includes(form)) {
      names.push(form);
    }
  }
  for (const allowed of allowedHosts ?? []) {
    if (!names.includes(allowed)) {
      names.push(allowed);
    }
  }
  const hosts: string[] = [];
  for (const name of names) {
    hosts.push(name);
    if (port > 0) {
      hosts.push(`${name}:${port}`);
    }
  }
  return hosts;
}

/**
 * GHSA-c583-5mg8-qmwc / GHSA-r9h6-wmq3-mvjv: Origin policy for the extension
 * WebSocket bridge. Browser pages must not be able to open the bridge socket
 * (CSWSH), and neither may pages that reach it via DNS rebinding.
 *
 * Allowed origins: browser extension schemes (the shipped extension), `file:`
 * (draw.io desktop plugin), loopback http(s) (the bundled editor at
 * http://localhost:<httpPort>), and anything in `--cors-origin` (custom drawio
 * hosting pages). Connections with no Origin header are non-browser clients;
 * they are rejected unless `--allow-headerless-ws-clients` is set.
 */
const ALLOWED_WS_ORIGIN_PROTOCOLS = new Set([
  "chrome-extension:",
  "moz-extension:",
  "safari-web-extension:",
  "file:",
]);

const WS_LOOPBACK_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function isAllowedWebSocketOrigin(
  origin: string | undefined,
  allowedOrigins?: string[],
): boolean {
  if (origin === undefined || origin === "") {
    return false;
  }
  if (allowedOrigins?.includes(origin)) {
    return true;
  }
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    // `Origin: null` (sandboxed iframes / opaque origins) lands here.
    return false;
  }
  if (url.username || url.password) {
    return false;
  }
  if (ALLOWED_WS_ORIGIN_PROTOCOLS.has(url.protocol)) {
    return true;
  }
  return (
    (url.protocol === "http:" || url.protocol === "https:") &&
    WS_LOOPBACK_HOSTNAMES.has(url.hostname)
  );
}

/**
 * Hostname part of a Host header, lowercased: "localhost:3333" -> "localhost",
 * "[::1]:3333" -> "[::1]", "127.0.0.1" -> "127.0.0.1".
 */
export function hostHeaderHostname(hostHeader: string): string {
  const trimmed = hostHeader.trim().toLowerCase();
  if (trimmed.startsWith("[")) {
    const close = trimmed.indexOf("]");
    return close === -1 ? trimmed : trimmed.slice(0, close + 1);
  }
  const colon = trimmed.lastIndexOf(":");
  // IPv6 without brackets or a plain name without a port both land here.
  return colon === -1 ? trimmed : trimmed.slice(0, colon);
}

/**
 * DNS-rebinding guard for the WebSocket handshake: the Host header's
 * hostname must be a loopback name, the configured bind address
 * (wildcards add nothing — there is no specific identity to allow),
 * or a hostname explicitly opted in with `--allowed-host`.
 * Port is deliberately ignored; see startWebSocketServer.
 */
export function isAllowedWebSocketHost(
  hostHeader: string,
  bindHost?: string,
  allowedHosts?: readonly string[],
): boolean {
  const hostname = hostHeaderHostname(hostHeader);
  if (WS_LOOPBACK_HOSTNAMES.has(hostname)) {
    return true;
  }
  if (allowedHosts?.includes(hostname)) {
    return true;
  }
  if (bindHost && !WILDCARD_HOSTS.has(bindHost)) {
    const form =
      bindHost.includes(":") && !bindHost.startsWith("[")
        ? `[${bindHost}]`
        : bindHost;
    return form === hostname;
  }
  return false;
}

function registerMcpRoute(
  app: Hono,
  config: ServerConfig,
  getBoundPort: () => number,
  createServer: () => McpServer,
  disposeMcpServer: (server: McpServer) => void,
): void {
  app.all("/mcp", async (c) => {
    const transport = new WebStandardStreamableHTTPServerTransport({
      // Explicit stateless mode (one transport per request, as before).
      sessionIdGenerator: undefined,
      // GHSA-jvqm-g5ch-jh76: reject DNS-rebind/spoofed Host headers and,
      // when a CORS allowlist is configured, browser Origins not in it.
      enableDnsRebindingProtection: true,
      allowedHosts: deriveAllowedHosts(
        config.host,
        getBoundPort(),
        config.allowedHosts,
      ),
      allowedOrigins: config.corsOrigins ?? [],
    });
    const server = createServer();
    await server.connect(transport);
    // Remove the server from the tracking set immediately so it does not
    // prevent garbage collection.  We intentionally do *not* call
    // server.close() here because the response may be a long-lived SSE
    // stream (e.g. for GET requests).  The transport / server will be
    // collected once the response is fully consumed.
    disposeMcpServer(server);
    return transport.handleRequest(c.req.raw);
  });
}

function createHttpApp(
  log: AppLogger,
  config: ServerConfig,
  getBoundPort: () => number,
  features: HttpFeatureConfig,
  createServer: () => McpServer,
  disposeMcpServer: (server: McpServer) => void,
  tlsMaterial: ResolvedTlsMaterial | null,
): { app: Hono } {
  const app = new Hono();
  setupCors(app, config.corsOrigins);
  const scheme = tlsMaterial ? "https" : "http";

  if (features.enableHealth) registerHealthRoute(app);
  if (features.enableConfig) registerConfigRoute(app, config, scheme);
  if (features.enableMcp)
    registerMcpRoute(app, config, getBoundPort, createServer, disposeMcpServer);
  if (features.enableEditor) registerEditorRoutes(app, config, log);

  return { app };
}

async function startHttpServer(
  createServer: () => McpServer,
  disposeMcpServer: (server: McpServer) => void,
  log: AppLogger,
  httpPort: number,
  config: ServerConfig,
  features: HttpFeatureConfig,
  tlsMaterial: ResolvedTlsMaterial | null,
): Promise<{
  server: ReturnType<typeof serve>;
  port: number;
}> {
  let boundPort = 0;
  const getBoundPort = () => boundPort;

  const { app } = createHttpApp(
    log,
    config,
    getBoundPort,
    features,
    createServer,
    disposeMcpServer,
    tlsMaterial,
  );

  const httpServer = serve({
    fetch: app.fetch,
    port: httpPort,
    hostname: config.host ?? "127.0.0.1",
    ...(tlsMaterial
      ? {
          createServer: createHttpsServer,
          serverOptions: { cert: tlsMaterial.cert, key: tlsMaterial.key },
        }
      : {}),
  });

  // `serve()` calls `listen()` synchronously; wait for the outcome so a failed
  // bind surfaces as a clean, fatal error instead of an unhandled 'error'
  // event (or, worse, silence).
  await new Promise<void>((resolve, reject) => {
    httpServer.once("error", (error) => {
      reject(
        new Error(
          `Failed to bind HTTP server on port ${httpPort}: ${error instanceof Error ? error.message : String(error)}`,
          { cause: error },
        ),
      );
    });
    if (httpServer.listening) {
      resolve();
    } else {
      httpServer.once("listening", () => resolve());
    }
  });

  const listeningPort =
    httpPort === 0
      ? ((httpServer.address() as AddressInfo | null)?.port ?? httpPort)
      : httpPort;

  boundPort = listeningPort;

  const scheme = tlsMaterial ? "https" : "http";
  log.debug(
    `Draw.io MCP Server HTTP active on port ${listeningPort} (${scheme})`,
  );
  if (features.enableMcp) {
    log.debug(`MCP endpoint: ${scheme}://localhost:${listeningPort}/mcp`);
  }
  if (features.enableEditor) {
    log.debug(`Editor: ${scheme}://localhost:${listeningPort}/`);
  }

  return {
    server: httpServer,
    port: listeningPort,
  };
}

export function createDrawioMcpApp(options?: {
  config?: ServerConfig;
  log?: AppLogger;
}): DrawioMcpApp {
  const config = options?.config ?? defaultConfig();
  const emitter = new EventEmitter();
  const connectionIdGenerator = nanoid_id_generator();
  const mcpServers = new Set<McpServer>();

  const capabilities: {
    resources: Record<string, unknown>;
    tools: Record<string, unknown>;
    logging?: {
      setLevels: true;
      levels: typeof validLogLevels;
    };
  } = {
    resources: {},
    tools: {},
  };
  if (config.logger === "mcp-server") {
    capabilities.logging = {
      setLevels: true,
      levels: validLogLevels,
    };
  }

  type ConnectionEntry = {
    connection_id: string;
    ws: WebSocket;
    documents: Map<string, ConnectedDocumentInfo>;
    updated_at: number;
    sync_waiters: Set<() => void>;
  };

  const conns = new Map<string, ConnectionEntry>();
  const DOCUMENT_SYNC_TIMEOUT_MS = 1000;

  // Lazily resolved log — uses console logger until a server logger is
  // explicitly requested via --logger mcp-server, in which case the first
  // McpServer created will be used for the logger binding.
  let _log: AppLogger | undefined = options?.log;
  let _serverLoggerBound = false;

  function getLog(): AppLogger {
    if (_log) return _log;
    _log = create_console_logger();
    return _log;
  }

  // Proxy logger that lazily resolves to the real logger, allowing the
  // mcp_server_logger to be bound after the first McpServer is created.
  const lazyLog: AppLogger = {
    log: (level, message, ...data) => getLog().log(level, message, ...data),
    debug: (message, ...data) => getLog().debug(message, ...data),
  };

  const bus = create_bus(lazyLog)(emitter);
  const id_generator = nanoid_id_generator();
  const request_queue = create_request_queue(lazyLog);

  function normalizeOptionalString(value: unknown): string | null {
    if (value === undefined || value === null || value === "") {
      return null;
    }

    return String(value);
  }

  function normalizeCurrentPage(
    value: unknown,
  ): CurrentDocumentPageInfo | null {
    if (!value || typeof value !== "object") {
      return null;
    }

    const record = value as Record<string, unknown>;
    const id = normalizeOptionalString(record.id);
    const name = normalizeOptionalString(record.name);
    const index = Number(record.index);

    if (!id || !name || !Number.isInteger(index) || index < 0) {
      return null;
    }

    return {
      index,
      id,
      name,
      is_current: true,
    };
  }

  function normalizeDocumentState(
    value: unknown,
  ): ConnectedDocumentInfo | null {
    if (!value || typeof value !== "object") {
      return null;
    }

    const record = value as Record<string, unknown>;
    const id = normalizeOptionalString(record.id);

    if (!id) {
      return null;
    }

    const page_count = Number(record.page_count);

    return {
      id,
      title: normalizeOptionalString(record.title),
      mode: normalizeOptionalString(record.mode),
      hash: normalizeOptionalString(record.hash),
      file_url: normalizeOptionalString(record.file_url),
      page_count:
        Number.isInteger(page_count) && page_count >= 0 ? page_count : 0,
      current_page: normalizeCurrentPage(record.current_page),
    };
  }

  function listKnownDocuments(): ConnectedDocumentInfo[] {
    return [...conns.values()].flatMap((entry) => [
      ...entry.documents.values(),
    ]);
  }

  function findConnectionByDocumentId(
    documentId: string,
  ): ConnectionEntry | undefined {
    return [...conns.values()].find((entry) => entry.documents.has(documentId));
  }

  function flushSyncWaiters(entry: ConnectionEntry) {
    for (const resolve of [...entry.sync_waiters]) {
      try {
        resolve();
      } catch {
        // ignore
      }
    }
    entry.sync_waiters.clear();
  }

  function sendControlMessage(entry: ConnectionEntry, control: string) {
    if (entry.ws.readyState !== WebSocket.OPEN) {
      return false;
    }

    entry.ws.send(
      JSON.stringify({
        __control: control,
      }),
    );
    return true;
  }

  function broadcastDocumentsChanged() {
    const documents = listKnownDocuments();
    const frame = JSON.stringify({
      __control: "documents-changed",
      documents,
    });
    for (const entry of conns.values()) {
      if (entry.ws.readyState !== WebSocket.OPEN) {
        continue;
      }
      try {
        entry.ws.send(frame);
      } catch (error) {
        getLog().debug(`[ws] documents-changed send failed`, error);
      }
    }
  }

  function requestDocumentSync(entry: ConnectionEntry): Promise<void> {
    return new Promise((resolve) => {
      let settled = false;
      let timeout: ReturnType<typeof setTimeout> | undefined;

      const wrappedFinish = () => {
        if (settled) {
          return;
        }

        settled = true;
        if (timeout) {
          clearTimeout(timeout);
        }
        entry.sync_waiters.delete(wrappedFinish);
        resolve();
      };

      entry.sync_waiters.add(wrappedFinish);
      timeout = setTimeout(() => {
        wrappedFinish();
      }, DOCUMENT_SYNC_TIMEOUT_MS);

      if (!sendControlMessage(entry, "sync-document-state")) {
        wrappedFinish();
      }
    });
  }

  async function syncAllDocuments() {
    await Promise.all(
      [...conns.values()].map((entry) => requestDocumentSync(entry)),
    );
  }

  const document_routing = {
    list_documents: async (): Promise<ConnectedDocumentInfo[]> => {
      await syncAllDocuments();
      return listKnownDocuments();
    },
    resolve_target_document: async (
      args: Record<string, unknown>,
    ): Promise<ResolvedDocumentTarget> => {
      const rawSelector = args.target_document;

      if (rawSelector && typeof rawSelector === "object") {
        const selector = rawSelector as Partial<TargetDocumentSelector>;
        const documentId = normalizeOptionalString(selector.id);

        if (!documentId) {
          throw new Error("`target_document.id` is required");
        }

        let entry = findConnectionByDocumentId(documentId);

        if (!entry) {
          await syncAllDocuments();
          entry = findConnectionByDocumentId(documentId);
        }

        const document = entry?.documents.get(documentId);
        if (!entry || !document) {
          throw new Error(`Document with ID ${documentId} was not found`);
        }

        return {
          connection_id: entry.connection_id,
          target_document: { id: documentId },
          document,
        };
      }

      await syncAllDocuments();
      const documents = listKnownDocuments();

      if (documents.length === 0) {
        throw new Error("No connected Draw.io documents");
      }

      if (documents.length > 1) {
        throw new Error(
          "Multiple Draw.io documents are connected. Call `list-documents` and retry with `target_document`.",
        );
      }

      const document = documents[0];
      const entry = findConnectionByDocumentId(document.id);

      if (!entry) {
        throw new Error(`Document with ID ${document.id} was not found`);
      }

      return {
        connection_id: entry.connection_id,
        target_document: { id: document.id },
        document,
      };
    },
  };

  const exportDir = resolveExportDir({
    override: config.exportDir,
    platform: process.platform,
    env: process.env,
    home: homedir(),
  });

  const context: Context = {
    bus,
    id_generator,
    request_queue,
    document_routing,
    export_dir: exportDir,
    get log() {
      return getLog();
    },
  };

  function createDocumentScopedServer(server: McpServer): McpServer {
    return new Proxy(server, {
      get(target, prop, receiver) {
        if (prop !== "tool" && prop !== "registerTool") {
          return Reflect.get(target, prop, receiver);
        }

        // High-level server.tool(name, description, params, handler)
        if (prop === "tool") {
          return (
            name: string,
            description: string,
            params: Record<string, unknown>,
            handler: unknown,
          ) => {
            const scopedParams =
              name === "list-documents"
                ? params
                : {
                    ...params,
                    target_document: target_document_field().optional(),
                  };

            return (
              target.tool as (
                ...args: [string, string, Record<string, unknown>, unknown]
              ) => unknown
            ).call(target, name, description, scopedParams, handler);
          };
        }

        // server.registerTool(name, config, cb) — used by ext-apps'
        // registerAppTool for MCP Apps tools like show-diagram. The
        // callback MUST be forwarded: ext-apps calls
        // registerTool(name, config, cb) and dropping cb leaves
        // tool.handler undefined, crashing tools/call with
        // `Cannot use 'in' operator to search for 'createTask' in
        // undefined`.
        return (name: string, config: Record<string, unknown>, cb: unknown) => {
          const rawShape =
            (
              config.inputSchema as
                | { shape?: Record<string, unknown> }
                | undefined
            )?.shape ?? {};
          const scopedConfig =
            name === "list-documents"
              ? config
              : {
                  ...config,
                  inputSchema: z.object({
                    ...rawShape,
                    target_document: target_document_field().optional(),
                  }),
                };
          return (
            target.registerTool as (
              ...args: [string, Record<string, unknown>, unknown]
            ) => unknown
          ).call(target, name, scopedConfig, cb);
        };
      },
    }) as McpServer;
  }

  /**
   * Factory: creates a new McpServer instance with all tools registered.
   * Each transport must use its own McpServer since the MCP SDK only
   * allows a single transport connection per Protocol instance.
   */
  function createMcpServer(): McpServer {
    const server = new McpServer(
      {
        name: "drawio-mcp-server",
        version: VERSION,
      },
      {
        capabilities,
      },
    );

    // Bind the mcp_server logger to the first server created when the
    // mcp-server logger mode was selected.
    if (
      config.logger === "mcp-server" &&
      !_serverLoggerBound &&
      !options?.log
    ) {
      _log = create_server_logger(server);
      _serverLoggerBound = true;
    }

    registerTools(
      createDocumentScopedServer(createServerWithSchemaStripping(server)),
      context,
    );

    // MCP Apps: serve the self-contained editor shell at
    // ui://drawio/editor.html on the raw server — the doc-scoped proxy
    // passes registerResource through untouched, but registering on the
    // raw McpServer keeps the resource out of tool scoping entirely.
    registerAppShellResource(server, config);

    mcpServers.add(server);
    return server;
  }

  /**
   * Remove a previously created McpServer from the tracking set.
   * Used by the HTTP route handler to prevent unbounded growth of
   * the set when creating per-request servers in stateless mode.
   */
  function disposeMcpServer(server: McpServer): void {
    mcpServers.delete(server);
  }

  function createDisconnectedDocumentError(event: Record<string, unknown>) {
    const targetDocumentId =
      typeof (event.target_document as { id?: unknown } | undefined)?.id ===
        "string" && (event.target_document as { id?: string }).id
        ? (event.target_document as { id: string }).id
        : null;
    const targetConnectionId =
      typeof event.__target_connection_id === "string"
        ? event.__target_connection_id
        : null;
    const targetLabel = targetDocumentId
      ? `Target document ${targetDocumentId}`
      : targetConnectionId
        ? `Target connection ${targetConnectionId}`
        : "Target Draw.io connection";

    return new Error(
      `${targetLabel} is no longer connected; call list-documents and retry`,
    );
  }

  const bus_to_ws_forwarder_listener = (event: any) => {
    const targetConnectionId =
      typeof event?.__target_connection_id === "string"
        ? event.__target_connection_id
        : null;

    if (targetConnectionId) {
      const entry = conns.get(targetConnectionId);
      getLog().debug(
        `[bridge] forwarding message to #${targetConnectionId}`,
        event,
      );

      if (!entry) {
        getLog().debug(
          `[bridge] target connection ${targetConnectionId} not found`,
        );
        throw createDisconnectedDocumentError(event);
      }

      if (entry.ws.readyState !== WebSocket.OPEN) {
        flushSyncWaiters(entry);
        conns.delete(targetConnectionId);
        throw createDisconnectedDocumentError(event);
      }

      try {
        entry.ws.send(JSON.stringify(event));
      } catch (error) {
        getLog().debug("[bridge] error forwarding request", error);
        flushSyncWaiters(entry);
        conns.delete(targetConnectionId);
        throw createDisconnectedDocumentError(event);
      }
      return;
    }

    getLog().debug(
      `[bridge] received; forwarding message to #${conns.size} clients`,
      event,
    );
    for (const [connectionId, entry] of [...conns.entries()]) {
      if (entry.ws.readyState !== WebSocket.OPEN) {
        flushSyncWaiters(entry);
        conns.delete(connectionId);
        continue;
      }

      try {
        entry.ws.send(JSON.stringify(event));
      } catch (error) {
        getLog().debug("[bridge] error forwarding request", error);
        flushSyncWaiters(entry);
        conns.delete(connectionId);
      }
    }
  };
  emitter.on(bus_request_stream, bus_to_ws_forwarder_listener);

  const tlsMaterial: ResolvedTlsMaterial | null = resolveTlsMaterial({
    config: {
      tlsEnabled: config.tlsEnabled,
      tlsAuto: config.tlsAuto,
      tlsCert: config.tlsCert,
      tlsKey: config.tlsKey,
      tlsDir: config.tlsDir,
      host: config.host,
    },
    log: (msg) => getLog().log("info", msg),
  });

  let wsServer: WebSocketServer | undefined;
  let wssHttpsServer: ReturnType<typeof createHttpsServer> | undefined;
  let httpServer: ReturnType<typeof serve> | undefined;

  async function startWebSocketServer(extensionPort = 3333, host?: string) {
    getLog().debug(
      `Draw.io MCP Server (${VERSION}) starting (${tlsMaterial ? "WSS" : "WebSocket"} extension port: ${extensionPort})`,
    );

    if (extensionPort !== 0) {
      const isPortAvailable = await checkPortAvailable(extensionPort, host);
      if (!isPortAvailable) {
        throw new Error(
          `[start_websocket_server] Error: Port ${extensionPort} is already in use. Please stop the process using this port and try again.`,
        );
      }
    }

    // GHSA-c583-5mg8-qmwc / GHSA-r9h6-wmq3-mvjv: validate the upgrade the
    // same way the HTTP /mcp route validates its requests — Host against
    // the DNS-rebinding allowlist, Origin against the bridge allowlist.
    // The Host check is hostname-based (not hostname:port): reverse
    // proxies such as the dev Caddy terminate the browser's
    // wss://localhost:<proxyPort> on a different upstream port, and the
    // rebinding threat is a foreign *hostname*, not a different loopback
    // port. Runs only once the socket is listening, so address() is
    // populated even for ephemeral (port 0) binds.
    const verifyClient = (
      info: { req: { headers: { host?: string; origin?: string } } },
      cb: (res: boolean, code?: number, message?: string) => void,
    ) => {
      const reqHost = info.req.headers.host?.toLowerCase();
      const origin = info.req.headers.origin;
      const hostOk =
        reqHost !== undefined &&
        isAllowedWebSocketHost(reqHost, host, config.allowedHosts);
      const originOk =
        config.allowHeaderlessWsClients === true
          ? origin === undefined ||
            isAllowedWebSocketOrigin(origin, config.corsOrigins)
          : isAllowedWebSocketOrigin(origin, config.corsOrigins);
      cb(hostOk && originOk, 403, "Forbidden");
    };

    if (tlsMaterial) {
      const httpsServer = createHttpsServer({
        cert: tlsMaterial.cert,
        key: tlsMaterial.key,
      });
      // Destroy sockets that send plain-text to the TLS port so clients get
      // a prompt close rather than a half-open connection.
      httpsServer.on("tlsClientError", (_err, tlsSocket) => {
        tlsSocket.destroy();
      });
      await new Promise<void>((resolve, reject) => {
        httpsServer.once("error", reject);
        httpsServer.listen(
          {
            port: extensionPort,
            host: host ?? "127.0.0.1",
          },
          () => {
            httpsServer.off("error", reject);
            resolve();
          },
        );
      });
      wssHttpsServer = httpsServer;
      wsServer = new WebSocketServer({ server: httpsServer, verifyClient });
    } else {
      wsServer = new WebSocketServer({
        port: extensionPort,
        host: host ?? "127.0.0.1",
        verifyClient,
      });
    }

    wsServer.on("connection", (ws) => {
      const connection_id = connectionIdGenerator.generate();
      const entry: ConnectionEntry = {
        connection_id,
        ws,
        documents: new Map(),
        updated_at: Date.now(),
        sync_waiters: new Set(),
      };

      getLog().debug(
        `[ws_handler] WebSocket client ${connection_id} connected, presumably MCP Extension!`,
      );
      conns.set(connection_id, entry);

      sendControlMessage(entry, "sync-document-state");

      ws.on("message", (data) => {
        const str = typeof data === "string" ? data : data.toString();
        try {
          const json = JSON.parse(str);
          getLog().debug(`[ws] received from Extension`, json);

          if (json?.__control === "document-state") {
            const document = normalizeDocumentState(json.document);
            if (document) {
              entry.documents.set(document.id, document);
            }
            entry.updated_at = Date.now();
            flushSyncWaiters(entry);
            broadcastDocumentsChanged();
            return;
          }

          if (json?.__control === "document-removed") {
            const removedId = normalizeOptionalString(json.document_id);
            if (removedId) {
              entry.documents.delete(removedId);
              entry.updated_at = Date.now();
              broadcastDocumentsChanged();
            }
            return;
          }

          if (json?.__control === "compat-report") {
            handleCompatReport(json, getLog());
            return;
          }

          emitter.emit(bus_reply_stream, json);
        } catch (error) {
          getLog().debug(`[ws] failed to parse message`, error);
        }
      });

      ws.on("close", (code) => {
        flushSyncWaiters(entry);
        conns.delete(connection_id);
        broadcastDocumentsChanged();
        getLog().debug(
          `[ws_handler] WebSocket client ${connection_id} closed with code ${code}`,
        );
      });

      ws.on("error", (error) => {
        getLog().debug(`[ws_handler] WebSocket client error`, error);
        flushSyncWaiters(entry);
        conns.delete(connection_id);
        broadcastDocumentsChanged();
      });
    });

    if (!tlsMaterial) {
      await new Promise<void>((resolve, reject) => {
        const onListening = () => {
          wsServer?.off("error", onError);
          resolve();
        };
        const onError = (error: Error) => {
          wsServer?.off("listening", onListening);
          reject(error);
        };
        wsServer?.once("listening", onListening);
        wsServer?.once("error", onError);
      });
    }

    const address = wsServer?.address() as AddressInfo | null;
    getLog().debug(
      `[start_websocket_server] Listening to port ${address?.port ?? extensionPort}`,
    );

    // wsServer is always set by one of the two branches above
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    return wsServer!;
  }

  async function close() {
    getLog().debug(`[close] begin`);
    emitter.off(bus_request_stream, bus_to_ws_forwarder_listener);
    // ws.close() is graceful and waits for the peer close frame; a dead or
    // slow peer keeps the underlying TCP socket alive, which in turn keeps
    // the ws server's internal http.Server from firing its close callback.
    // terminate() destroys the socket immediately.
    for (const entry of [...conns.values()]) {
      try {
        flushSyncWaiters(entry);
        entry.ws.terminate();
      } catch {
        // ignore
      }
    }
    conns.clear();
    getLog().debug(`[close] tracked ws clients terminated`);

    for (const s of mcpServers) {
      await s.close();
    }
    mcpServers.clear();
    getLog().debug(`[close] mcp servers closed`);

    if (wsServer) {
      // Also terminate any straggler clients that connected but never
      // completed our handshake (not in `conns`).
      for (const client of wsServer.clients) {
        try {
          client.terminate();
        } catch {
          // ignore
        }
      }
      // For port-created WebSocketServer, `_server` is the underlying
      // http.Server; force-close any lingering TCP connections so its
      // close() callback fires promptly.
      const internal = (
        wsServer as unknown as {
          _server?: { closeAllConnections?: () => void };
        }
      )._server;
      internal?.closeAllConnections?.();
      await new Promise<void>((resolve, reject) => {
        wsServer?.close((error) => {
          if (error) {
            reject(error);
            return;
          }
          resolve();
        });
      });
      wsServer = undefined;
      getLog().debug(`[close] wsServer closed`);
    }

    if (wssHttpsServer) {
      const hs = wssHttpsServer;
      wssHttpsServer = undefined;
      // Forcefully terminate all connections (including half-open TLS
      // connections from clients that called socket.end() before the
      // WebSocket upgrade) so the server closes immediately.
      hs.closeAllConnections?.();
      await new Promise<void>((resolve) => hs.close(() => resolve()));
      getLog().debug(`[close] wssHttpsServer closed`);
    }

    if (httpServer) {
      // Node http.Server.close() waits for keep-alive TCP sockets to drain;
      // MCP HTTP clients keep them open. Force them shut like wssHttpsServer.
      const hs = httpServer as unknown as {
        closeAllConnections?: () => void;
      };
      hs.closeAllConnections?.();
      await new Promise<void>((resolve, reject) => {
        httpServer?.close((error?: Error) => {
          if (error) {
            reject(error);
            return;
          }
          resolve();
        });
      });
      httpServer = undefined;
      getLog().debug(`[close] httpServer closed`);
    }
    getLog().debug(`[close] done`);
  }

  return {
    createMcpServer,
    get log() {
      return getLog();
    },
    context,
    emitter,
    close,
    startWebSocketServer,
    startStdioTransport: async () => {
      await start_stdio_transport(createMcpServer, getLog());
    },
    startHttpServer: async (httpPort, config, features) => {
      const started = await startHttpServer(
        createMcpServer,
        disposeMcpServer,
        getLog(),
        httpPort,
        config,
        features,
        tlsMaterial,
      );
      httpServer = started.server;
      return started;
    },
  };
}

async function runInstallDesktopPlugin(): Promise<void> {
  try {
    const result = await installDesktopPlugin();
    fatalLog.log(
      "info",
      `Plugin installed at ${result.installedPath}${result.overwrote ? " (overwrote existing)" : ""}.

To enable in draw.io desktop:
  1. Launch draw.io with: --enable-plugins
  2. Open: Extras -> Configuration -> Preferences (Configuration JSON dialog)
  3. Add this entry to the JSON (merge with any existing keys):
       { "plugins": ["mcp-plugin.js"] }
  4. Click Save and restart draw.io.

Continuing with normal server startup...`,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    fatalLog.log("error", `Failed to install desktop plugin: ${message}`);
    process.exit(1);
  }
}

async function main() {
  const cliArgs = process.argv.slice(2);

  // Check if help was requested (before parsing config)
  if (shouldShowHelp(cliArgs)) {
    showHelp();
    // never returns
  }

  // Run install side-effect before normal startup, so users can keep a single
  // command in their MCP host config (install once, then run every time).
  if (hasFlag(cliArgs, "--install-desktop-plugin")) {
    await runInstallDesktopPlugin();
  }

  // Build configuration from command line args
  const configResult = buildConfig();

  // Handle errors from configuration parsing
  if (configResult instanceof Error) {
    fatalLog.log("error", `Error: ${configResult.message}`);
    process.exit(1);
  }

  const config: ServerConfig = configResult;
  const features = getHttpFeatureConfig(config);

  const app = createDrawioMcpApp({ config });

  // Initialize assets if needed
  if (features.enableEditor) {
    app.log.debug("Initializing draw.io assets...");
    const assetConfig: AssetConfig = {
      assetPath: config.assetPath,
    };
    await ensureAssets(assetConfig, app.log);
    app.log.debug("Assets ready!");
  }

  await app.startWebSocketServer(config.extensionPort, config.host);

  let shuttingDown = false;
  const shutdown = async (reason: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    app.log.debug(`[shutdown] triggered by ${reason}`);
    try {
      await app.close();
    } catch (error) {
      app.log.log("error", "[shutdown] error while closing app", error);
    }
    process.exit(0);
  };
  process.on("SIGTERM", () => {
    void shutdown("SIGTERM");
  });
  process.on("SIGINT", () => {
    void shutdown("SIGINT");
  });
  process.on("SIGHUP", () => {
    void shutdown("SIGHUP");
  });

  if (config.transports.indexOf("stdio") > -1) {
    await app.startStdioTransport();
    // MCP hosts (e.g. Claude Desktop on Windows) signal disconnect by
    // closing the stdio pipe rather than sending a POSIX signal. Without
    // this, the WebSocket server keeps the event loop alive and port
    // 3333 leaks across host restarts.
    process.stdin.once("end", () => {
      void shutdown("stdin-end");
    });
    process.stdin.once("close", () => {
      void shutdown("stdin-close");
    });
  }
  // Only open the HTTP listener when something will actually be served on
  // it. A stdio-only run previously bound port 3000 unconditionally,
  // colliding with common dev servers while serving nothing useful
  // (see upstream issue #66).
  if (features.enableMcp || features.enableEditor) {
    await app.startHttpServer(config.httpPort, config, features);
  } else {
    app.log.debug(
      "HTTP server not started: no HTTP surface enabled (stdio-only run). Use --transport http or --editor to serve HTTP.",
    );
    const httpPortExplicit =
      cliArgs.includes("--http-port") ||
      Boolean(process.env.DRAWIO_MCP_HTTP_PORT?.length);
    if (httpPortExplicit) {
      app.log.log(
        "warning",
        `--http-port was set but no HTTP surface is enabled; port ${config.httpPort} stays free. Use --transport http or --editor to serve HTTP.`,
      );
    }
  }

  app.log.debug(`Draw.io MCP Server running on ${config.transports}`);
}

const isMainModule = process.argv[1]
  ? realpathSync(fileURLToPath(import.meta.url)) ===
    realpathSync(process.argv[1])
  : false;

if (isMainModule) {
  main().catch((error) => {
    fatalLog.log("error", "Fatal error in main():", error);
    process.exit(1);
  });
}
