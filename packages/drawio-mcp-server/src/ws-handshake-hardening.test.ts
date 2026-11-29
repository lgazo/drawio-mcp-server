import WebSocket from "ws";

import { defaultConfig } from "./config.js";
import {
  createDrawioMcpApp,
  hostHeaderHostname,
  isAllowedWebSocketHost,
  isAllowedWebSocketOrigin,
  type DrawioMcpApp,
} from "./index.js";
import { MemoryLogger } from "./real-environment/logger.js";

const HOST = "127.0.0.1";

/**
 * Resolves "open" when the upgrade succeeds, or the HTTP status code the
 * server answered the handshake with (e.g. 403) when rejected.
 */
async function upgradeResult(
  port: number,
  headers: Record<string, string>,
): Promise<"open" | number> {
  const ws = new WebSocket(`ws://${HOST}:${port}`, { headers });
  const result = await new Promise<"open" | number>((resolve, reject) => {
    const timer = setTimeout(() => {
      ws.terminate();
      reject(new Error("timeout waiting for WebSocket upgrade result"));
    }, 3000);
    ws.once("open", () => {
      clearTimeout(timer);
      resolve("open");
    });
    ws.once("unexpected-response", (_req, res) => {
      clearTimeout(timer);
      resolve(res.statusCode ?? -1);
    });
    ws.once("error", (err) => {
      clearTimeout(timer);
      // Some ws versions surface a rejected handshake as an error carrying
      // the status code in the message rather than unexpected-response.
      const match = /(?:Unexpected server response: )(\d+)/.exec(err.message);
      ws.terminate();
      if (match) {
        resolve(Number.parseInt(match[1], 10));
        return;
      }
      reject(err);
    });
  });
  ws.close();
  return result;
}

async function startApp(
  overrides: Partial<ReturnType<typeof defaultConfig>> = {},
): Promise<{ app: DrawioMcpApp; port: number }> {
  const app = createDrawioMcpApp({
    log: new MemoryLogger(),
    config: { ...defaultConfig(), ...overrides },
  });
  const wsServer = await app.startWebSocketServer(0, HOST);
  const port = (wsServer.address() as { port: number }).port;
  return { app, port };
}

describe("isAllowedWebSocketHost (DNS-rebinding guard)", () => {
  test("hostname extraction handles ports and IPv6 brackets", () => {
    expect(hostHeaderHostname("localhost:3333")).toBe("localhost");
    expect(hostHeaderHostname("LOCALHOST")).toBe("localhost");
    expect(hostHeaderHostname("127.0.0.1:3333")).toBe("127.0.0.1");
    expect(hostHeaderHostname("[::1]:3333")).toBe("[::1]");
    expect(hostHeaderHostname("rebind.attacker.example.com:3333")).toBe(
      "rebind.attacker.example.com",
    );
  });

  test("loopback names allowed regardless of port (proxied setups)", () => {
    expect(isAllowedWebSocketHost("localhost:3333")).toBe(true);
    expect(isAllowedWebSocketHost("localhost:8443")).toBe(true);
    expect(isAllowedWebSocketHost("127.0.0.1:8443")).toBe(true);
    expect(isAllowedWebSocketHost("[::1]:8443")).toBe(true);
  });

  test("foreign hostnames rejected (rebinding)", () => {
    expect(isAllowedWebSocketHost("rebind.attacker.example.com:3333")).toBe(
      false,
    );
    expect(isAllowedWebSocketHost("attacker.example.com")).toBe(false);
  });

  test("explicit bind host allowed; wildcard adds nothing", () => {
    expect(isAllowedWebSocketHost("192.168.1.5:3333", "192.168.1.5")).toBe(
      true,
    );
    expect(isAllowedWebSocketHost("127.0.0.1:3333", "0.0.0.0")).toBe(true);
    expect(isAllowedWebSocketHost("192.168.1.6:3333", "192.168.1.5")).toBe(
      false,
    );
  });

  test("configured allowed host accepted regardless of port", () => {
    expect(
      isAllowedWebSocketHost("myserver.lan:3333", "0.0.0.0", [
        "myserver.lan",
      ]),
    ).toBe(true);
    expect(
      isAllowedWebSocketHost("myserver.lan:8443", undefined, ["myserver.lan"]),
    ).toBe(true);
    expect(isAllowedWebSocketHost("myserver.lan", undefined, [
      "myserver.lan",
    ])).toBe(true);
  });

  test("unconfigured names still rejected with allowed hosts present", () => {
    expect(
      isAllowedWebSocketHost("rebind.attacker.example.com:3333", "0.0.0.0", [
        "myserver.lan",
      ]),
    ).toBe(false);
    expect(
      isAllowedWebSocketHost("myserver.lan.evil.example.com:3333", undefined, [
        "myserver.lan",
      ]),
    ).toBe(false);
  });

  test("allowed host comparison is exact, not suffix-based", () => {
    expect(
      isAllowedWebSocketHost("lan:3333", undefined, ["myserver.lan"]),
    ).toBe(false);
  });
});

describe("isAllowedWebSocketOrigin (policy unit)", () => {
  test("extension schemes allowed", () => {
    expect(isAllowedWebSocketOrigin("chrome-extension://abcdef")).toBe(true);
    expect(isAllowedWebSocketOrigin("moz-extension://1234-5678")).toBe(true);
    expect(isAllowedWebSocketOrigin("safari-web-extension://xyz")).toBe(true);
  });

  test("file origin allowed (draw.io desktop plugin)", () => {
    expect(isAllowedWebSocketOrigin("file://")).toBe(true);
  });

  test("loopback http(s) allowed (bundled editor)", () => {
    expect(isAllowedWebSocketOrigin("http://localhost:3000")).toBe(true);
    expect(isAllowedWebSocketOrigin("http://127.0.0.1:3000")).toBe(true);
    expect(isAllowedWebSocketOrigin("https://localhost:3000")).toBe(true);
    expect(isAllowedWebSocketOrigin("http://[::1]:3000")).toBe(true);
  });

  test("remote web origins rejected", () => {
    expect(isAllowedWebSocketOrigin("https://attacker.example.com")).toBe(
      false,
    );
    expect(isAllowedWebSocketOrigin("https://app.diagrams.net")).toBe(false);
    expect(isAllowedWebSocketOrigin("http://192.168.1.5:3000")).toBe(false);
  });

  test("opaque/null origin rejected", () => {
    expect(isAllowedWebSocketOrigin("null")).toBe(false);
  });

  test("empty and missing origin rejected", () => {
    expect(isAllowedWebSocketOrigin("")).toBe(false);
    expect(isAllowedWebSocketOrigin(undefined)).toBe(false);
  });

  test("cors-origin allowlist extends the policy", () => {
    const allowed = ["https://app.diagrams.net"];
    expect(isAllowedWebSocketOrigin("https://app.diagrams.net", allowed)).toBe(
      true,
    );
    expect(
      isAllowedWebSocketOrigin("https://attacker.example.com", allowed),
    ).toBe(false);
  });
});

describe("WebSocket handshake hardening (CSWSH / DNS rebinding)", () => {
  let app: DrawioMcpApp;
  let port: number;

  beforeEach(async () => {
    const started = await startApp();
    app = started.app;
    port = started.port;
  });

  afterEach(async () => {
    await app.close();
  });

  it("accepts the bundled editor's loopback origin", async () => {
    expect(
      await upgradeResult(port, {
        Origin: "http://localhost:3000",
      }),
    ).toBe("open");
  });

  it("accepts a browser extension origin", async () => {
    expect(
      await upgradeResult(port, {
        Origin: "chrome-extension://abcdefghijklmnop",
      }),
    ).toBe("open");
  });

  it("rejects a cross-site web page (CSWSH)", async () => {
    expect(
      await upgradeResult(port, { Origin: "https://attacker.example.com" }),
    ).toBe(403);
  });

  it("rejects the opaque null origin", async () => {
    expect(await upgradeResult(port, { Origin: "null" })).toBe(403);
  });

  it("rejects headerless non-browser clients by default", async () => {
    expect(await upgradeResult(port, {})).toBe(403);
  });

  it("rejects a rebound DNS Host header", async () => {
    expect(
      await upgradeResult(port, {
        Host: `rebind.attacker.example.com:${port}`,
      }),
    ).toBe(403);
  });

  it("accepts a proxied loopback Host on a different port (dev-proxy)", async () => {
    expect(
      await upgradeResult(port, {
        Host: "localhost:8443",
        Origin: "https://localhost:8443",
      }),
    ).toBe("open");
  });

  it("rejects a spoofed Host despite a valid Origin", async () => {
    expect(
      await upgradeResult(port, {
        Host: `attacker.example.com:${port}`,
        Origin: "http://localhost:3000",
      }),
    ).toBe(403);
  });

  it("accepts a configured --allowed-host name in the Host header", async () => {
    const started = await startApp({ allowedHosts: ["myserver.lan"] });
    try {
      expect(
        await upgradeResult(started.port, {
          Host: `myserver.lan:${started.port}`,
          Origin: "chrome-extension://abcdefghijklmnop",
        }),
      ).toBe("open");
    } finally {
      await started.app.close();
    }
  });

  it("still rejects an unconfigured hostname when --allowed-host is set", async () => {
    const started = await startApp({ allowedHosts: ["myserver.lan"] });
    try {
      expect(
        await upgradeResult(started.port, {
          Host: `rebind.attacker.example.com:${started.port}`,
          Origin: "chrome-extension://abcdefghijklmnop",
        }),
      ).toBe(403);
    } finally {
      await started.app.close();
    }
  });
});

describe("WebSocket handshake — --allow-headerless-ws-clients", () => {
  let app: DrawioMcpApp;
  let port: number;

  beforeEach(async () => {
    const started = await startApp({ allowHeaderlessWsClients: true });
    app = started.app;
    port = started.port;
  });

  afterEach(async () => {
    await app.close();
  });

  it("accepts a headerless client when opted in", async () => {
    expect(await upgradeResult(port, {})).toBe("open");
  });

  it("still rejects cross-site origins when opted in", async () => {
    expect(
      await upgradeResult(port, { Origin: "https://attacker.example.com" }),
    ).toBe(403);
  });
});

describe("WebSocket handshake — --cors-origin for plugin pages", () => {
  let app: DrawioMcpApp;
  let port: number;

  beforeEach(async () => {
    const started = await startApp({
      corsOrigins: ["https://app.diagrams.net"],
    });
    app = started.app;
    port = started.port;
  });

  afterEach(async () => {
    await app.close();
  });

  it("accepts the configured drawio hosting origin", async () => {
    expect(
      await upgradeResult(port, { Origin: "https://app.diagrams.net" }),
    ).toBe("open");
  });

  it("rejects other remote origins", async () => {
    expect(
      await upgradeResult(port, { Origin: "https://attacker.example.com" }),
    ).toBe(403);
  });
});
