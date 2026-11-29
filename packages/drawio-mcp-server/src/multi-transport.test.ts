import { mkdtempSync, readFileSync } from "node:fs";
import { request } from "node:http";
import * as https from "node:https";
import { Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connect as tlsConnect } from "node:tls";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

import { createDrawioMcpApp, type DrawioMcpApp } from "./index.js";
import type { HttpFeatureConfig, ServerConfig } from "./config.js";
import { MemoryLogger } from "./real-environment/logger.js";
import { defaultConfig } from "./config.js";

describe("multi-transport support", () => {
  let app: DrawioMcpApp;
  let logger: MemoryLogger;

  beforeEach(() => {
    logger = new MemoryLogger();
    app = createDrawioMcpApp({ log: logger });
  });

  afterEach(async () => {
    await app.close();
  });

  it("createMcpServer returns distinct instances", () => {
    const server1 = app.createMcpServer();
    const server2 = app.createMcpServer();

    expect(server1).not.toBe(server2);
  });

  it("each McpServer instance has tools registered", async () => {
    const [ct1, st1] = InMemoryTransport.createLinkedPair();
    const [ct2, st2] = InMemoryTransport.createLinkedPair();

    const server1 = app.createMcpServer();
    const server2 = app.createMcpServer();

    const client1 = new Client({ name: "test-client-1", version: "1.0.0" });
    const client2 = new Client({ name: "test-client-2", version: "1.0.0" });

    await Promise.all([
      server1.connect(st1),
      client1.connect(ct1),
      server2.connect(st2),
      client2.connect(ct2),
    ]);

    const tools1 = await client1.listTools();
    const tools2 = await client2.listTools();

    expect(tools1.tools.length).toBeGreaterThan(0);
    expect(tools2.tools.length).toBeGreaterThan(0);

    const names1 = tools1.tools.map((t) => t.name).sort();
    const names2 = tools2.tools.map((t) => t.name).sort();
    expect(names1).toEqual(names2);

    await client1.close();
    await client2.close();
  });

  it("two InMemoryTransport connections work simultaneously without 'Already connected' error", async () => {
    const [ct1, st1] = InMemoryTransport.createLinkedPair();
    const [ct2, st2] = InMemoryTransport.createLinkedPair();

    const server1 = app.createMcpServer();
    const server2 = app.createMcpServer();

    const client1 = new Client({ name: "test-client-1", version: "1.0.0" });
    const client2 = new Client({ name: "test-client-2", version: "1.0.0" });

    // This is the exact scenario that was failing before the fix:
    // connecting two transports should not throw.
    await expect(
      Promise.all([
        server1.connect(st1),
        client1.connect(ct1),
        server2.connect(st2),
        client2.connect(ct2),
      ]),
    ).resolves.not.toThrow();

    // Both clients can independently list tools
    const [tools1, tools2] = await Promise.all([
      client1.listTools(),
      client2.listTools(),
    ]);

    expect(tools1.tools.length).toBeGreaterThan(0);
    expect(tools2.tools.length).toBeGreaterThan(0);

    await client1.close();
    await client2.close();
  });

  it("close() shuts down all created McpServer instances", async () => {
    const [ct1, st1] = InMemoryTransport.createLinkedPair();
    const [ct2, st2] = InMemoryTransport.createLinkedPair();

    const server1 = app.createMcpServer();
    const server2 = app.createMcpServer();

    const client1 = new Client({ name: "test-client-1", version: "1.0.0" });
    const client2 = new Client({ name: "test-client-2", version: "1.0.0" });

    await Promise.all([
      server1.connect(st1),
      client1.connect(ct1),
      server2.connect(st2),
      client2.connect(ct2),
    ]);

    // close() should succeed without errors even with multiple servers
    await expect(app.close()).resolves.not.toThrow();

    // After close, listing tools should fail because the servers are shut down
    await expect(client1.listTools()).rejects.toThrow();
    await expect(client2.listTools()).rejects.toThrow();
  });

  it("connecting the same McpServer instance to two transports still throws", async () => {
    const [_ct1, st1] = InMemoryTransport.createLinkedPair();
    const [_ct2, st2] = InMemoryTransport.createLinkedPair();

    const server = app.createMcpServer();
    await server.connect(st1);

    // The SDK constraint hasn't changed — a single Protocol instance
    // still rejects a second connect().
    await expect(server.connect(st2)).rejects.toThrow(/already connected/i);
  });
});

describe("HTTP transport (stateless per-request)", () => {
  let app: DrawioMcpApp;
  let logger: MemoryLogger;
  let httpServer:
    | Awaited<ReturnType<DrawioMcpApp["startHttpServer"]>>["server"]
    | undefined;
  let port: number;

  const config: ServerConfig = {
    extensionPort: 0,
    httpPort: 0,
    transports: ["http"],
    editorEnabled: false,
    logger: "console",
    tlsEnabled: false,
    tlsAuto: false,
    host: "127.0.0.1",
    corsOrigins: ["https://good.example"],
  };

  const features: HttpFeatureConfig = {
    enableMcp: true,
    enableEditor: false,
    enableHealth: false,
    enableConfig: false,
  };

  beforeEach(async () => {
    logger = new MemoryLogger();
    app = createDrawioMcpApp({ log: logger });
    const started = await app.startHttpServer(0, config, features);
    httpServer = started.server;
    port = started.port;
  });

  afterEach(async () => {
    await app.close();
  });

  it("binds to the loopback interface when host is configured", async () => {
    const address = httpServer?.address();
    expect(address).toMatchObject({ address: "127.0.0.1" });
  });

  it("rejects a spoofed Host header with 403", async () => {
    const res = await new Promise<{
      statusCode: number;
      body: string;
    }>((resolve, reject) => {
      const req = request(
        {
          host: "127.0.0.1",
          port,
          method: "POST",
          path: "/mcp",
          headers: {
            Host: `rebind.example:${port}`,
            "Content-Type": "application/json",
            Accept: "application/json, text/event-stream",
          },
        },
        (res) => {
          let body = "";
          res.on("data", (chunk) => {
            body += chunk;
          });
          res.on("end", () =>
            resolve({ statusCode: res.statusCode ?? 0, body }),
          );
        },
      );
      req.on("error", reject);
      req.end(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/list",
        }),
      );
    });
    expect(res.statusCode).toBe(403);
    expect(res.body).toContain("Invalid Host header");
  });

  it("rejects a non-allowlisted Origin when an allowlist is configured", async () => {
    const res = await fetch(`http://127.0.0.1:${port}/mcp`, {
      method: "POST",
      headers: {
        Origin: "https://attacker.example.com",
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    expect(res.status).toBe(403);
    const text = await res.text();
    expect(text).toContain("Invalid Origin header");
  });

  it("handles a single HTTP client request", async () => {
    const client = new Client({ name: "http-test-1", version: "1.0.0" });
    const transport = new StreamableHTTPClientTransport(
      new URL(`http://localhost:${port}/mcp`),
    );
    await client.connect(transport);

    const tools = await client.listTools();
    expect(tools.tools.length).toBeGreaterThan(0);
    expect(tools.tools.map((tool) => tool.name)).toEqual(
      expect.arrayContaining(["set-document-title", "save-document"]),
    );

    await client.close();
  });

  it("handles multiple sequential HTTP client requests without reuse error", async () => {
    // First request
    const client1 = new Client({ name: "http-test-seq-1", version: "1.0.0" });
    const transport1 = new StreamableHTTPClientTransport(
      new URL(`http://localhost:${port}/mcp`),
    );
    await client1.connect(transport1);

    const tools1 = await client1.listTools();
    expect(tools1.tools.length).toBeGreaterThan(0);
    await client1.close();

    // Second request — this was the exact scenario that triggered the
    // "Stateless transport cannot be reused across requests" error.
    const client2 = new Client({ name: "http-test-seq-2", version: "1.0.0" });
    const transport2 = new StreamableHTTPClientTransport(
      new URL(`http://localhost:${port}/mcp`),
    );
    await client2.connect(transport2);

    const tools2 = await client2.listTools();
    expect(tools2.tools.length).toBeGreaterThan(0);
    await client2.close();
  });

  it("close() succeeds after HTTP requests (per-request servers are cleaned up)", async () => {
    const client = new Client({ name: "http-cleanup", version: "1.0.0" });
    const transport = new StreamableHTTPClientTransport(
      new URL(`http://localhost:${port}/mcp`),
    );
    await client.connect(transport);
    await client.listTools();
    await client.close();

    // close() should not hang or throw — the per-request McpServer
    // was already disposed and removed from the tracking set.
    await expect(app.close()).resolves.not.toThrow();
  });
});

describe("HTTP CORS policy", () => {
  let app: DrawioMcpApp;
  let logger: MemoryLogger;
  let port: number;

  const baseFeatures: HttpFeatureConfig = {
    enableMcp: true,
    enableEditor: false,
    enableHealth: true,
    enableConfig: true,
  };

  afterEach(async () => {
    await app.close();
  });

  it("emits no CORS headers by default", async () => {
    logger = new MemoryLogger();
    app = createDrawioMcpApp({ log: logger });
    const config: ServerConfig = {
      extensionPort: 0,
      httpPort: 0,
      transports: ["http"],
      editorEnabled: false,
      logger: "console",
      tlsEnabled: false,
      tlsAuto: false,
      host: "127.0.0.1",
    };
    const started = await app.startHttpServer(0, config, baseFeatures);
    port = started.port;

    const res = await fetch(`http://127.0.0.1:${port}/mcp`, {
      method: "OPTIONS",
      headers: {
        Origin: "https://attacker.example.com",
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "content-type",
      },
    });
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("echoes an allowlisted origin", async () => {
    logger = new MemoryLogger();
    app = createDrawioMcpApp({ log: logger });
    const config: ServerConfig = {
      extensionPort: 0,
      httpPort: 0,
      transports: ["http"],
      editorEnabled: false,
      logger: "console",
      tlsEnabled: false,
      tlsAuto: false,
      host: "127.0.0.1",
      corsOrigins: ["https://editor.example"],
    };
    const started = await app.startHttpServer(0, config, baseFeatures);
    port = started.port;

    const res = await fetch(`http://127.0.0.1:${port}/mcp`, {
      method: "OPTIONS",
      headers: {
        Origin: "https://editor.example",
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "content-type",
      },
    });
    expect(res.headers.get("access-control-allow-origin")).toBe(
      "https://editor.example",
    );
    expect(res.headers.get("vary")).toContain("Origin");
  });

  it("does not emit allow-origin for a non-listed origin", async () => {
    logger = new MemoryLogger();
    app = createDrawioMcpApp({ log: logger });
    const config: ServerConfig = {
      extensionPort: 0,
      httpPort: 0,
      transports: ["http"],
      editorEnabled: false,
      logger: "console",
      tlsEnabled: false,
      tlsAuto: false,
      host: "127.0.0.1",
      corsOrigins: ["https://editor.example"],
    };
    const started = await app.startHttpServer(0, config, baseFeatures);
    port = started.port;

    const res = await fetch(`http://127.0.0.1:${port}/mcp`, {
      method: "OPTIONS",
      headers: {
        Origin: "https://attacker.example.com",
        "Access-Control-Request-Method": "POST",
      },
    });
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
  });
});

describe("WebSocket TLS", () => {
  let app: DrawioMcpApp;
  let logger: MemoryLogger;
  let wsPort: number;
  let tlsDir: string;

  beforeEach(async () => {
    logger = new MemoryLogger();
    tlsDir = mkdtempSync(join(tmpdir(), "tls-ws-"));
    const baseCfg = defaultConfig();
    app = createDrawioMcpApp({
      log: logger,
      config: { ...baseCfg, tlsEnabled: true, tlsAuto: true, tlsDir },
    });
    const wsServer = await app.startWebSocketServer(0);
    wsPort = (wsServer.address() as { port: number }).port;
  });

  afterEach(async () => {
    await app.close();
  });

  it("accepts TLS handshakes (wss)", async () => {
    // Validate the certificate chain instead of disabling validation: the
    // auto-generated material includes a local CA whose SANs cover loopback.
    const ca = readFileSync(join(tlsDir, "ca.crt"), "utf8");
    await new Promise<void>((resolve, reject) => {
      const socket = tlsConnect(
        { port: wsPort, host: "127.0.0.1", ca, rejectUnauthorized: true },
        () => {
          expect(socket.authorized).toBe(true);
          socket.end();
          resolve();
        },
      );
      socket.on("error", reject);
    });
  });

  it("rejects plain TCP traffic", async () => {
    await new Promise<void>((resolve) => {
      const s = new Socket();
      s.connect(wsPort, "127.0.0.1", () => {
        s.write("plain text\r\n");
      });
      // The server sends a TLS alert and destroys the socket.
      // In Jest's ESM VM environment "close" can be slow to propagate,
      // so we also resolve on "data" (the TLS alert bytes) and "end".
      const done = () => {
        s.destroy();
        resolve();
      };
      s.on("error", done);
      s.on("close", done);
      s.on("data", done);
      s.on("end", done);
    });
  });
});

describe("HTTP transport — TLS (https)", () => {
  let app: DrawioMcpApp;
  let logger: MemoryLogger;
  let httpServer:
    | Awaited<ReturnType<DrawioMcpApp["startHttpServer"]>>["server"]
    | undefined;
  let port: number;
  let tlsDir: string;

  beforeEach(async () => {
    logger = new MemoryLogger();
    tlsDir = mkdtempSync(join(tmpdir(), "tls-http-"));
    const cfg: ServerConfig = {
      ...defaultConfig(),
      extensionPort: 0,
      httpPort: 0,
      transports: ["http"],
      editorEnabled: false,
      tlsEnabled: true,
      tlsAuto: true,
      tlsDir,
    };

    app = createDrawioMcpApp({ log: logger, config: cfg });
    const features: HttpFeatureConfig = {
      enableMcp: true,
      enableEditor: false,
      enableHealth: true,
      enableConfig: false,
    };
    const started = await app.startHttpServer(0, cfg, features);
    httpServer = started.server;
    port = started.port;
  });

  afterEach(async () => {
    await app.close();
  });

  it("serves /health over HTTPS", async () => {
    // Validate the certificate chain instead of disabling validation: the
    // auto-generated material includes a local CA with a localhost SAN.
    const ca = readFileSync(join(tlsDir, "ca.crt"), "utf8");
    const body = await new Promise<string>((resolve, reject) => {
      const req = https.request(
        {
          hostname: "localhost",
          port,
          path: "/health",
          method: "GET",
          ca,
          rejectUnauthorized: true,
        },
        (res) => {
          expect(res.statusCode).toBe(200);
          let data = "";
          res.on("data", (chunk) => {
            data += chunk;
          });
          res.on("end", () => resolve(data));
        },
      );
      req.on("error", reject);
      req.end();
    });
    expect(JSON.parse(body)).toEqual({ status: "ok" });
  });

  it("rejects plain HTTP", async () => {
    await expect(fetch(`http://localhost:${port}/health`)).rejects.toThrow();
  });
});
