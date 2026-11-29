import {
  parseExtensionPortValue,
  parseHttpPortValue,
  findArgValue,
  hasFlag,
  shouldShowHelp,
  parseConfig,
  buildConfig,
  parseTransports,
  parseWebSocketUrlValue,
  parseHostValue,
  parseAllowedHostValue,
  parseLoggerValue,
  envToArgs,
  defaultConfig,
} from "./config.js";
import type { ServerConfig } from "./config.js";

describe("parseExtensionPortValue", () => {
  test("valid port returns number", () => {
    expect(parseExtensionPortValue("8080")).toBe(8080);
  });

  test("undefined input returns Error", () => {
    expect(parseExtensionPortValue(undefined)).toBeInstanceOf(Error);
  });

  test("non-numeric string returns Error", () => {
    expect(parseExtensionPortValue("abc")).toBeInstanceOf(Error);
  });

  test("out of range (too low) returns Error", () => {
    expect(parseExtensionPortValue("0")).toBeInstanceOf(Error);
  });

  test("out of range (too high) returns Error", () => {
    expect(parseExtensionPortValue("70000")).toBeInstanceOf(Error);
  });

  test("port 1 is valid", () => {
    expect(parseExtensionPortValue("1")).toBe(1);
  });

  test("port 65535 is valid", () => {
    expect(parseExtensionPortValue("65535")).toBe(65535);
  });
});

describe("parseHttpPortValue", () => {
  test("valid port returns number", () => {
    expect(parseHttpPortValue("3000")).toBe(3000);
  });

  test("undefined input returns Error", () => {
    expect(parseHttpPortValue(undefined)).toBeInstanceOf(Error);
  });

  test("non-numeric string returns Error", () => {
    expect(parseHttpPortValue("abc")).toBeInstanceOf(Error);
  });

  test("out of range returns Error", () => {
    expect(parseHttpPortValue("70000")).toBeInstanceOf(Error);
  });
});

describe("parseTransports", () => {
  test("returns default when undefined", () => {
    expect(parseTransports(undefined)).toEqual(["stdio"]);
  });

  test("parses single transport", () => {
    expect(parseTransports(["stdio"])).toEqual(["stdio"]);
  });

  test("parses comma separated list", () => {
    expect(parseTransports(["stdio,http"])).toEqual(["stdio", "http"]);
  });

  test("deduplicates transports", () => {
    expect(parseTransports(["stdio", "stdio"])).toEqual(["stdio"]);
  });

  test("rejects empty string", () => {
    const result = parseTransports([""]);
    expect(result).toBeInstanceOf(Error);
  });

  test("rejects unknown transport", () => {
    const result = parseTransports(["foo"]);
    expect(result).toBeInstanceOf(Error);
  });
});

describe("findArgValue", () => {
  test("finds value after flag", () => {
    expect(findArgValue(["--port", "8080", "--help"], "--port")).toBe("8080");
  });

  test("returns undefined when flag not found", () => {
    expect(findArgValue(["--help"], "--port")).toBeUndefined();
  });

  test("returns undefined when flag is last argument", () => {
    expect(findArgValue(["--port"], "--port")).toBeUndefined();
  });

  test("finds value with short flag", () => {
    expect(findArgValue(["-p", "8080"], "-p")).toBe("8080");
  });

  test("works with readonly array", () => {
    const args = ["--port", "8080"] as const;
    expect(findArgValue(args, "--port")).toBe("8080");
  });
});

describe("hasFlag", () => {
  test("returns true when flag exists", () => {
    expect(hasFlag(["--help", "--port", "8080"], "--help")).toBe(true);
  });

  test("returns false when flag does not exist", () => {
    expect(hasFlag(["--port", "8080"], "--help")).toBe(false);
  });

  test("returns true with short flag", () => {
    expect(hasFlag(["-h"], "-h")).toBe(true);
  });

  test("works with multiple flags", () => {
    expect(hasFlag(["-h"], "-h", "--help")).toBe(true);
  });

  test("works with readonly array", () => {
    const args = ["--help"] as const;
    expect(hasFlag(args, "--help")).toBe(true);
  });
});

describe("shouldShowHelp", () => {
  test("returns true for --help", () => {
    expect(shouldShowHelp(["--help"])).toBe(true);
  });

  test("returns true for -h", () => {
    expect(shouldShowHelp(["-h"])).toBe(true);
  });

  test("returns false for no help flag", () => {
    expect(shouldShowHelp(["--extension-port", "8080"])).toBe(false);
  });

  test("returns false for empty args", () => {
    expect(shouldShowHelp([])).toBe(false);
  });
});

describe("parseConfig", () => {
  test("no args returns default config", () => {
    expect(parseConfig([])).toEqual({
      extensionPort: 3333,
      httpPort: 3000,
      transports: ["stdio"],
      editorEnabled: false,
      logger: "console",
      tlsEnabled: false,
      tlsAuto: false,
      host: "127.0.0.1",
    });
  });

  test("--extension-port flag sets custom port", () => {
    expect(parseConfig(["--extension-port", "8080"])).toEqual({
      extensionPort: 8080,
      httpPort: 3000,
      transports: ["stdio"],
      editorEnabled: false,
      logger: "console",
      tlsEnabled: false,
      tlsAuto: false,
      host: "127.0.0.1",
    });
  });

  test("-p flag sets custom port", () => {
    expect(parseConfig(["-p", "8080"])).toEqual({
      extensionPort: 8080,
      httpPort: 3000,
      transports: ["stdio"],
      editorEnabled: false,
      logger: "console",
      tlsEnabled: false,
      tlsAuto: false,
      host: "127.0.0.1",
    });
  });

  test("--http-port flag sets custom port", () => {
    expect(parseConfig(["--http-port", "4242"])).toEqual({
      extensionPort: 3333,
      httpPort: 4242,
      transports: ["stdio"],
      editorEnabled: false,
      logger: "console",
      tlsEnabled: false,
      tlsAuto: false,
      host: "127.0.0.1",
    });
  });

  test("both ports can be configured", () => {
    expect(
      parseConfig(["--extension-port", "8080", "--http-port", "4242"]),
    ).toEqual({
      extensionPort: 8080,
      httpPort: 4242,
      transports: ["stdio"],
      editorEnabled: false,
      logger: "console",
      tlsEnabled: false,
      tlsAuto: false,
      host: "127.0.0.1",
    });
  });

  test("help flag is ignored in config parsing", () => {
    expect(parseConfig(["--help"])).toEqual({
      extensionPort: 3333,
      httpPort: 3000,
      transports: ["stdio"],
      editorEnabled: false,
      logger: "console",
      tlsEnabled: false,
      tlsAuto: false,
      host: "127.0.0.1",
    });
  });

  test("invalid port returns Error", () => {
    const result = parseConfig(["--extension-port", "abc"]);
    expect(result).toBeInstanceOf(Error);
    expect((result as Error).message).toContain("Invalid port number");
  });

  test("missing port value returns Error", () => {
    const result = parseConfig(["--extension-port"]);
    expect(result).toBeInstanceOf(Error);
    expect((result as Error).message).toContain(
      "--extension-port flag requires a port number",
    );
  });

  test("missing http port value returns Error", () => {
    const result = parseConfig(["--http-port"]);
    expect(result).toBeInstanceOf(Error);
    expect((result as Error).message).toContain(
      "--http-port flag requires a port number",
    );
  });

  test("out of range port returns Error", () => {
    const result = parseConfig(["--extension-port", "70000"]);
    expect(result).toBeInstanceOf(Error);
    expect((result as Error).message).toContain("Invalid port number");
  });

  test("multiple --extension-port flags uses last one", () => {
    expect(
      parseConfig(["--extension-port", "8080", "--extension-port", "9090"]),
    ).toEqual({
      extensionPort: 9090,
      httpPort: 3000,
      transports: ["stdio"],
      editorEnabled: false,
      logger: "console",
      tlsEnabled: false,
      tlsAuto: false,
      host: "127.0.0.1",
    });
  });

  test("short and long form both work, last wins", () => {
    expect(parseConfig(["--extension-port", "8080", "-p", "9090"])).toEqual({
      extensionPort: 9090,
      httpPort: 3000,
      transports: ["stdio"],
      editorEnabled: false,
      logger: "console",
      tlsEnabled: false,
      tlsAuto: false,
      host: "127.0.0.1",
    });
  });

  test("last http-port flag wins", () => {
    expect(parseConfig(["--http-port", "4000", "--http-port", "5000"])).toEqual(
      {
        extensionPort: 3333,
        httpPort: 5000,
        transports: ["stdio"],
        editorEnabled: false,
        logger: "console",
        tlsEnabled: false,
        tlsAuto: false,
        host: "127.0.0.1",
      },
    );
  });

  test("sets single transport", () => {
    expect(parseConfig(["--transport", "stdio"])).toEqual({
      extensionPort: 3333,
      httpPort: 3000,
      transports: ["stdio"],
      editorEnabled: false,
      logger: "console",
      tlsEnabled: false,
      tlsAuto: false,
      host: "127.0.0.1",
    });
  });

  test("sets multiple transports", () => {
    expect(parseConfig(["--transport", "stdio,http"])).toEqual({
      extensionPort: 3333,
      httpPort: 3000,
      transports: ["stdio", "http"],
      editorEnabled: false,
      logger: "console",
      tlsEnabled: false,
      tlsAuto: false,
      host: "127.0.0.1",
    });
  });

  test("rejects unknown transport", () => {
    const result = parseConfig(["--transport", "foo"]);
    expect(result).toBeInstanceOf(Error);
  });

  test("--editor flag enables editor", () => {
    expect(parseConfig(["--editor"])).toEqual({
      extensionPort: 3333,
      httpPort: 3000,
      transports: ["stdio"],
      editorEnabled: true,
      logger: "console",
      tlsEnabled: false,
      tlsAuto: false,
      host: "127.0.0.1",
    });
  });

  test("-e flag enables editor", () => {
    expect(parseConfig(["-e"])).toEqual({
      extensionPort: 3333,
      httpPort: 3000,
      transports: ["stdio"],
      editorEnabled: true,
      logger: "console",
      tlsEnabled: false,
      tlsAuto: false,
      host: "127.0.0.1",
    });
  });

  test("--editor false disables editor explicitly", () => {
    expect(parseConfig(["--editor", "false"])).toEqual({
      extensionPort: 3333,
      httpPort: 3000,
      transports: ["stdio"],
      editorEnabled: false,
      logger: "console",
      tlsEnabled: false,
      tlsAuto: false,
      host: "127.0.0.1",
    });
  });

  test("--editor=true enables editor", () => {
    expect(parseConfig(["--editor=true"])).toEqual({
      extensionPort: 3333,
      httpPort: 3000,
      transports: ["stdio"],
      editorEnabled: true,
      logger: "console",
      tlsEnabled: false,
      tlsAuto: false,
      host: "127.0.0.1",
    });
  });

  test("--editor=false disables editor explicitly", () => {
    expect(parseConfig(["--editor=false"])).toEqual({
      extensionPort: 3333,
      httpPort: 3000,
      transports: ["stdio"],
      editorEnabled: false,
      logger: "console",
      tlsEnabled: false,
      tlsAuto: false,
      host: "127.0.0.1",
    });
  });
});

describe("parseConfig --host", () => {
  test("--host sets host in config", () => {
    const result = parseConfig(["--host", "127.0.0.1"]);
    expect(result).not.toBeInstanceOf(Error);
    expect((result as ServerConfig).host).toBe("127.0.0.1");
  });

  test("--host with IPv6 sets host in config", () => {
    const result = parseConfig(["--host", "::1"]);
    expect(result).not.toBeInstanceOf(Error);
    expect((result as ServerConfig).host).toBe("::1");
  });

  test("--host with invalid value returns Error", () => {
    const result = parseConfig(["--host", "localhost"]);
    expect(result).toBeInstanceOf(Error);
  });

  test("omitting --host defaults host to 127.0.0.1", () => {
    const result = parseConfig([]);
    expect(result).not.toBeInstanceOf(Error);
    expect((result as ServerConfig).host).toBe("127.0.0.1");
  });

  test("--host 0.0.0.0 overrides the loopback default", () => {
    const result = parseConfig(["--host", "0.0.0.0"]);
    expect(result).not.toBeInstanceOf(Error);
    expect((result as ServerConfig).host).toBe("0.0.0.0");
  });

  test("--host ::1 overrides the loopback default", () => {
    const result = parseConfig(["--host", "::1"]);
    expect(result).not.toBeInstanceOf(Error);
    expect((result as ServerConfig).host).toBe("::1");
  });

  test("--host without value returns Error", () => {
    const result = parseConfig(["--host"]);
    expect(result).toBeInstanceOf(Error);
    expect((result as Error).message).toContain(
      "--host flag requires an IP address",
    );
  });
});

describe("parseWebSocketUrlValue", () => {
  test("accepts ws:// URL", () => {
    expect(parseWebSocketUrlValue("ws://example.com:3333")).toBe(
      "ws://example.com:3333",
    );
  });

  test("accepts wss:// URL", () => {
    expect(parseWebSocketUrlValue("wss://example.com/ws")).toBe(
      "wss://example.com/ws",
    );
  });

  test("rejects http:// URL", () => {
    const result = parseWebSocketUrlValue("http://example.com");
    expect(result).toBeInstanceOf(Error);
  });

  test("rejects empty string", () => {
    const result = parseWebSocketUrlValue("");
    expect(result).toBeInstanceOf(Error);
  });

  test("rejects undefined", () => {
    const result = parseWebSocketUrlValue(undefined);
    expect(result).toBeInstanceOf(Error);
  });

  test("rejects garbage", () => {
    const result = parseWebSocketUrlValue("not a url");
    expect(result).toBeInstanceOf(Error);
  });
});

describe("parseLoggerValue", () => {
  test("accepts console", () => {
    expect(parseLoggerValue("console")).toBe("console");
  });

  test("accepts mcp-server", () => {
    expect(parseLoggerValue("mcp-server")).toBe("mcp-server");
  });

  test("normalises legacy mcp_server to mcp-server", () => {
    expect(parseLoggerValue("mcp_server")).toBe("mcp-server");
  });

  test("rejects unknown value", () => {
    expect(parseLoggerValue("foo")).toBeInstanceOf(Error);
  });

  test("rejects undefined", () => {
    expect(parseLoggerValue(undefined)).toBeInstanceOf(Error);
  });

  test("rejects empty string", () => {
    expect(parseLoggerValue("")).toBeInstanceOf(Error);
  });
});

describe("parseConfig --logger", () => {
  test("default logger is console", () => {
    const result = parseConfig([]);
    expect(result).not.toBeInstanceOf(Error);
    expect((result as ServerConfig).logger).toBe("console");
  });

  test("--logger console keeps default", () => {
    const result = parseConfig(["--logger", "console"]);
    expect((result as ServerConfig).logger).toBe("console");
  });

  test("--logger mcp-server is accepted", () => {
    const result = parseConfig(["--logger", "mcp-server"]);
    expect((result as ServerConfig).logger).toBe("mcp-server");
  });

  test("--logger mcp_server is normalised", () => {
    const result = parseConfig(["--logger", "mcp_server"]);
    expect((result as ServerConfig).logger).toBe("mcp-server");
  });

  test("--logger without value returns Error", () => {
    const result = parseConfig(["--logger"]);
    expect(result).toBeInstanceOf(Error);
    expect((result as Error).message).toContain(
      "--logger flag requires a mode",
    );
  });

  test("--logger with invalid value returns Error", () => {
    const result = parseConfig(["--logger", "syslog"]);
    expect(result).toBeInstanceOf(Error);
    expect((result as Error).message).toContain('Invalid logger "syslog"');
  });

  test("last --logger wins", () => {
    const result = parseConfig([
      "--logger",
      "mcp-server",
      "--logger",
      "console",
    ]);
    expect((result as ServerConfig).logger).toBe("console");
  });
});

describe("defaultConfig", () => {
  test("returns config with default logger", () => {
    const config = defaultConfig();
    expect(config.logger).toBe("console");
    expect(config.extensionPort).toBe(3333);
    expect(config.httpPort).toBe(3000);
    expect(config.transports).toEqual(["stdio"]);
    expect(config.editorEnabled).toBe(false);
  });
});

describe("parseHostValue", () => {
  test("undefined input returns Error", () => {
    expect(parseHostValue(undefined)).toBeInstanceOf(Error);
  });

  test("empty string returns Error", () => {
    expect(parseHostValue("")).toBeInstanceOf(Error);
  });

  test("valid IPv4 loopback returns value", () => {
    expect(parseHostValue("127.0.0.1")).toBe("127.0.0.1");
  });

  test("valid IPv4 wildcard returns value", () => {
    expect(parseHostValue("0.0.0.0")).toBe("0.0.0.0");
  });

  test("valid IPv6 loopback returns value", () => {
    expect(parseHostValue("::1")).toBe("::1");
  });

  test("valid IPv6 wildcard returns value", () => {
    expect(parseHostValue("::")).toBe("::");
  });

  test("hostname string returns Error", () => {
    expect(parseHostValue("localhost")).toBeInstanceOf(Error);
  });

  test("arbitrary string returns Error", () => {
    expect(parseHostValue("not-an-ip")).toBeInstanceOf(Error);
  });
});

describe("parseConfig --websocket-url", () => {
  test("accepts wss:// override", () => {
    const result = parseConfig(["--websocket-url", "wss://example.com/ws"]);
    expect(result).not.toBeInstanceOf(Error);
    expect((result as any).webSocketUrl).toBe("wss://example.com/ws");
  });

  test("rejects http:// scheme", () => {
    const result = parseConfig(["--websocket-url", "http://example.com"]);
    expect(result).toBeInstanceOf(Error);
  });

  test("missing value returns Error", () => {
    const result = parseConfig(["--websocket-url"]);
    expect(result).toBeInstanceOf(Error);
    expect((result as Error).message).toContain(
      "--websocket-url flag requires a URL",
    );
  });

  test("last --websocket-url wins", () => {
    const result = parseConfig([
      "--websocket-url",
      "ws://first.example/ws",
      "--websocket-url",
      "wss://second.example/ws",
    ]);
    expect((result as any).webSocketUrl).toBe("wss://second.example/ws");
  });
});

describe("envToArgs", () => {
  test("empty env yields empty args", () => {
    expect(envToArgs({})).toEqual([]);
  });

  test("maps DRAWIO_MCP_EXTENSION_PORT", () => {
    expect(envToArgs({ DRAWIO_MCP_EXTENSION_PORT: "8080" })).toEqual([
      "--extension-port",
      "8080",
    ]);
  });

  test("maps DRAWIO_MCP_HTTP_PORT", () => {
    expect(envToArgs({ DRAWIO_MCP_HTTP_PORT: "4242" })).toEqual([
      "--http-port",
      "4242",
    ]);
  });

  test("maps DRAWIO_MCP_TRANSPORT", () => {
    expect(envToArgs({ DRAWIO_MCP_TRANSPORT: "stdio,http" })).toEqual([
      "--transport",
      "stdio,http",
    ]);
  });

  test("maps DRAWIO_MCP_EDITOR true/false", () => {
    expect(envToArgs({ DRAWIO_MCP_EDITOR: "true" })).toEqual([
      "--editor",
      "true",
    ]);
    expect(envToArgs({ DRAWIO_MCP_EDITOR: "false" })).toEqual([
      "--editor",
      "false",
    ]);
  });

  test("ignores invalid DRAWIO_MCP_EDITOR value", () => {
    expect(envToArgs({ DRAWIO_MCP_EDITOR: "yes" })).toEqual([]);
  });

  test("maps DRAWIO_MCP_ASSET_PATH", () => {
    expect(envToArgs({ DRAWIO_MCP_ASSET_PATH: "/tmp/assets" })).toEqual([
      "--asset-path",
      "/tmp/assets",
    ]);
  });

  test("maps DRAWIO_MCP_WEBSOCKET_URL", () => {
    expect(
      envToArgs({ DRAWIO_MCP_WEBSOCKET_URL: "wss://example.com/ws" }),
    ).toEqual(["--websocket-url", "wss://example.com/ws"]);
  });

  test("ignores empty values", () => {
    expect(
      envToArgs({
        DRAWIO_MCP_EXTENSION_PORT: "",
        DRAWIO_MCP_WEBSOCKET_URL: "",
      }),
    ).toEqual([]);
  });

  test("maps multiple env vars together", () => {
    expect(
      envToArgs({
        DRAWIO_MCP_EXTENSION_PORT: "8080",
        DRAWIO_MCP_WEBSOCKET_URL: "wss://example.com/ws",
        DRAWIO_MCP_TRANSPORT: "http",
      }),
    ).toEqual([
      "--extension-port",
      "8080",
      "--transport",
      "http",
      "--websocket-url",
      "wss://example.com/ws",
    ]);
  });

  test("DRAWIO_MCP_HOST maps to --host", () => {
    const result = envToArgs({ DRAWIO_MCP_HOST: "0.0.0.0" });
    expect(result).toEqual(["--host", "0.0.0.0"]);
  });

  test("missing DRAWIO_MCP_HOST produces no args", () => {
    const result = envToArgs({});
    expect(result).toEqual([]);
  });

  test("DRAWIO_MCP_LOGGER maps to --logger", () => {
    expect(envToArgs({ DRAWIO_MCP_LOGGER: "mcp-server" })).toEqual([
      "--logger",
      "mcp-server",
    ]);
  });

  test("DRAWIO_MCP_LOGGER empty produces no args", () => {
    expect(envToArgs({ DRAWIO_MCP_LOGGER: "" })).toEqual([]);
  });
});

describe("buildConfig", () => {
  const originalArgv = process.argv;
  const originalEnv = process.env;

  beforeEach(() => {
    // Strip any host-set DRAWIO_MCP_* vars so they don't leak into tests
    const clean = { ...originalEnv };
    for (const key of Object.keys(clean)) {
      if (key.startsWith("DRAWIO_MCP_")) delete clean[key];
    }
    process.env = clean;
  });

  afterEach(() => {
    process.argv = originalArgv;
    process.env = originalEnv;
  });

  test("uses default config with empty args", () => {
    process.argv = ["node", "script.js"];
    const result = buildConfig();
    expect(result).toEqual({
      extensionPort: 3333,
      httpPort: 3000,
      transports: ["stdio"],
      editorEnabled: false,
      logger: "console",
      tlsEnabled: false,
      tlsAuto: false,
      host: "127.0.0.1",
    });
  });

  test("parses custom port from argv", () => {
    process.argv = ["node", "script.js", "--extension-port", "8080"];
    const result = buildConfig();
    expect(result).toEqual({
      extensionPort: 8080,
      httpPort: 3000,
      transports: ["stdio"],
      editorEnabled: false,
      logger: "console",
      tlsEnabled: false,
      tlsAuto: false,
      host: "127.0.0.1",
    });
  });

  test("parses custom http port from argv", () => {
    process.argv = ["node", "script.js", "--http-port", "4242"];
    const result = buildConfig();
    expect(result).toEqual({
      extensionPort: 3333,
      httpPort: 4242,
      transports: ["stdio"],
      editorEnabled: false,
      logger: "console",
      tlsEnabled: false,
      tlsAuto: false,
      host: "127.0.0.1",
    });
  });

  test("returns Error for invalid config", () => {
    process.argv = ["node", "script.js", "--extension-port", "abc"];
    const result = buildConfig();
    expect(result).toBeInstanceOf(Error);
  });

  test("env var DRAWIO_MCP_WEBSOCKET_URL is honored", () => {
    process.argv = ["node", "script.js"];
    process.env = {
      ...originalEnv,
      DRAWIO_MCP_WEBSOCKET_URL: "wss://env.example/ws",
    };
    const result = buildConfig();
    expect((result as any).webSocketUrl).toBe("wss://env.example/ws");
  });

  test("CLI flag overrides env var (last-wins)", () => {
    process.argv = [
      "node",
      "script.js",
      "--websocket-url",
      "wss://flag.example/ws",
    ];
    process.env = {
      ...originalEnv,
      DRAWIO_MCP_WEBSOCKET_URL: "wss://env.example/ws",
    };
    const result = buildConfig();
    expect((result as any).webSocketUrl).toBe("wss://flag.example/ws");
  });

  test("env var DRAWIO_MCP_EXTENSION_PORT is honored", () => {
    process.argv = ["node", "script.js"];
    process.env = { ...originalEnv, DRAWIO_MCP_EXTENSION_PORT: "9090" };
    const result = buildConfig();
    expect((result as any).extensionPort).toBe(9090);
  });

  test("CLI port overrides env var port", () => {
    process.argv = ["node", "script.js", "--extension-port", "7777"];
    process.env = { ...originalEnv, DRAWIO_MCP_EXTENSION_PORT: "9090" };
    const result = buildConfig();
    expect((result as any).extensionPort).toBe(7777);
  });

  test("env var DRAWIO_MCP_LOGGER is honored", () => {
    process.argv = ["node", "script.js"];
    process.env = { ...originalEnv, DRAWIO_MCP_LOGGER: "mcp-server" };
    const result = buildConfig();
    expect((result as ServerConfig).logger).toBe("mcp-server");
  });

  test("CLI --logger overrides DRAWIO_MCP_LOGGER", () => {
    process.argv = ["node", "script.js", "--logger", "console"];
    process.env = { ...originalEnv, DRAWIO_MCP_LOGGER: "mcp-server" };
    const result = buildConfig();
    expect((result as ServerConfig).logger).toBe("console");
  });
});

describe("TLS configuration", () => {
  it("--tls alone sets tlsEnabled with no mode", () => {
    const cfg = parseConfig(["--tls"]);
    expect(cfg).not.toBeInstanceOf(Error);
    if (cfg instanceof Error) return;
    expect(cfg.tlsEnabled).toBe(true);
    expect(cfg.tlsAuto).toBe(false);
    expect(cfg.tlsCert).toBeUndefined();
    expect(cfg.tlsKey).toBeUndefined();
  });

  it("--tls --tls-cert X --tls-key Y configures manual mode", () => {
    const cfg = parseConfig([
      "--tls",
      "--tls-cert",
      "/c.pem",
      "--tls-key",
      "/k.pem",
    ]);
    expect(cfg).not.toBeInstanceOf(Error);
    if (cfg instanceof Error) return;
    expect(cfg.tlsEnabled).toBe(true);
    expect(cfg.tlsCert).toBe("/c.pem");
    expect(cfg.tlsKey).toBe("/k.pem");
    expect(cfg.tlsAuto).toBe(false);
  });

  it("--tls --tls-auto configures auto mode", () => {
    const cfg = parseConfig(["--tls", "--tls-auto"]);
    expect(cfg).not.toBeInstanceOf(Error);
    if (cfg instanceof Error) return;
    expect(cfg.tlsEnabled).toBe(true);
    expect(cfg.tlsAuto).toBe(true);
  });

  it("--tls-dir captures override path", () => {
    const cfg = parseConfig(["--tls", "--tls-auto", "--tls-dir", "/data/tls"]);
    expect(cfg).not.toBeInstanceOf(Error);
    if (cfg instanceof Error) return;
    expect(cfg.tlsDir).toBe("/data/tls");
  });

  it("--tls-cert without --tls-key is an error", () => {
    expect(parseConfig(["--tls", "--tls-cert", "/c.pem"])).toBeInstanceOf(
      Error,
    );
  });

  it("--tls-key without --tls-cert is an error", () => {
    expect(parseConfig(["--tls", "--tls-key", "/k.pem"])).toBeInstanceOf(Error);
  });

  it("--tls-auto + --tls-cert is an error", () => {
    expect(
      parseConfig([
        "--tls",
        "--tls-auto",
        "--tls-cert",
        "/c",
        "--tls-key",
        "/k",
      ]),
    ).toBeInstanceOf(Error);
  });

  it("--tls-cert without --tls is an error", () => {
    expect(parseConfig(["--tls-cert", "/c", "--tls-key", "/k"])).toBeInstanceOf(
      Error,
    );
  });

  it("envToArgs maps DRAWIO_MCP_TLS=true to --tls", () => {
    expect(envToArgs({ DRAWIO_MCP_TLS: "true" })).toEqual(["--tls"]);
  });

  it("envToArgs maps DRAWIO_MCP_TLS_AUTO=true to --tls-auto", () => {
    expect(envToArgs({ DRAWIO_MCP_TLS_AUTO: "true" })).toEqual(["--tls-auto"]);
  });

  it("envToArgs maps cert/key/dir env vars to flags", () => {
    expect(
      envToArgs({
        DRAWIO_MCP_TLS_CERT: "/c.pem",
        DRAWIO_MCP_TLS_KEY: "/k.pem",
        DRAWIO_MCP_TLS_DIR: "/data/tls",
      }),
    ).toEqual([
      "--tls-cert",
      "/c.pem",
      "--tls-key",
      "/k.pem",
      "--tls-dir",
      "/data/tls",
    ]);
  });
});

describe("parseConfig --cors-origin", () => {
  test("--cors-origin accepts a valid http origin", () => {
    const result = parseConfig(["--cors-origin", "https://editor.example"]);
    expect((result as ServerConfig).corsOrigins).toEqual([
      "https://editor.example",
    ]);
  });

  test("--cors-origin is repeatable and keeps order", () => {
    const result = parseConfig([
      "--cors-origin",
      "https://a.example",
      "--cors-origin",
      "https://b.example",
    ]);
    expect((result as ServerConfig).corsOrigins).toEqual([
      "https://a.example",
      "https://b.example",
    ]);
  });

  test("--cors-origin normalizes to origin (strips path)", () => {
    const result = parseConfig([
      "--cors-origin",
      "https://a.example/some/path",
    ]);
    expect((result as ServerConfig).corsOrigins).toEqual(["https://a.example"]);
  });

  test("--cors-origin rejects non-http(s) origins", () => {
    const result = parseConfig(["--cors-origin", "ftp://bad.example"]);
    expect(result).toBeInstanceOf(Error);
  });

  test("--cors-origin rejects garbage", () => {
    const result = parseConfig(["--cors-origin", "not a url"]);
    expect(result).toBeInstanceOf(Error);
  });

  test("--cors-origin requires a value", () => {
    const result = parseConfig(["--cors-origin"]);
    expect(result).toBeInstanceOf(Error);
  });

  test("omitting --cors-origin leaves corsOrigins undefined", () => {
    const result = parseConfig([]);
    expect((result as ServerConfig).corsOrigins).toBeUndefined();
  });
});

describe("parseAllowedHostValue", () => {
  test("valid hostname returned lowercased", () => {
    expect(parseAllowedHostValue("MyServer.LAN")).toBe("myserver.lan");
  });

  test("valid multi-label hostname accepted", () => {
    expect(parseAllowedHostValue("host.example.com")).toBe("host.example.com");
  });

  test("undefined input returns Error", () => {
    expect(parseAllowedHostValue(undefined)).toBeInstanceOf(Error);
  });

  test("empty input returns Error", () => {
    expect(parseAllowedHostValue("")).toBeInstanceOf(Error);
  });

  test("URL with scheme returns Error", () => {
    expect(parseAllowedHostValue("http://myserver.lan")).toBeInstanceOf(Error);
  });

  test("value with port returns Error", () => {
    expect(parseAllowedHostValue("myserver.lan:3333")).toBeInstanceOf(Error);
  });

  test("value with path returns Error", () => {
    expect(parseAllowedHostValue("myserver.lan/path")).toBeInstanceOf(Error);
  });

  test("garbage returns Error", () => {
    expect(parseAllowedHostValue("not a hostname")).toBeInstanceOf(Error);
  });
});

describe("parseConfig --allowed-host", () => {
  test("--allowed-host stores the hostname", () => {
    const result = parseConfig(["--allowed-host", "myserver.lan"]);
    expect((result as ServerConfig).allowedHosts).toEqual(["myserver.lan"]);
  });

  test("--allowed-host is repeatable and keeps order", () => {
    const result = parseConfig([
      "--allowed-host",
      "myserver.lan",
      "--allowed-host",
      "other.example.com",
    ]);
    expect((result as ServerConfig).allowedHosts).toEqual([
      "myserver.lan",
      "other.example.com",
    ]);
  });

  test("--allowed-host lowercases the value", () => {
    const result = parseConfig(["--allowed-host", "MyServer.LAN"]);
    expect((result as ServerConfig).allowedHosts).toEqual(["myserver.lan"]);
  });

  test("--allowed-host rejects an invalid hostname", () => {
    const result = parseConfig(["--allowed-host", "myserver.lan:3333"]);
    expect(result).toBeInstanceOf(Error);
  });

  test("--allowed-host requires a value", () => {
    const result = parseConfig(["--allowed-host"]);
    expect(result).toBeInstanceOf(Error);
  });

  test("omitting --allowed-host leaves allowedHosts undefined", () => {
    const result = parseConfig([]);
    expect((result as ServerConfig).allowedHosts).toBeUndefined();
  });
});

describe("envToArgs cors/export", () => {
  test("DRAWIO_MCP_CORS_ORIGINS splits on commas", () => {
    const args = envToArgs({
      DRAWIO_MCP_CORS_ORIGINS: "https://a.example, https://b.example",
    });
    expect(args).toEqual([
      "--cors-origin",
      "https://a.example",
      "--cors-origin",
      "https://b.example",
    ]);
  });

  test("DRAWIO_MCP_EXPORT_DIR maps to --export-dir", () => {
    const args = envToArgs({ DRAWIO_MCP_EXPORT_DIR: "/data/exports" });
    expect(args).toEqual(["--export-dir", "/data/exports"]);
  });

  test("DRAWIO_MCP_ALLOWED_HOSTS splits on commas", () => {
    const args = envToArgs({
      DRAWIO_MCP_ALLOWED_HOSTS: "myserver.lan, other.example.com",
    });
    expect(args).toEqual([
      "--allowed-host",
      "myserver.lan",
      "--allowed-host",
      "other.example.com",
    ]);
  });

  test("CLI flags win over env vars", () => {
    const result = parseConfig([
      "--export-dir",
      "/data/exports",
      "--export-dir",
      "/cli/wins",
    ]);
    expect((result as ServerConfig).exportDir).toBe("/cli/wins");
  });
});

describe("parseConfig --export-dir", () => {
  test("--export-dir stores the path", () => {
    const result = parseConfig(["--export-dir", "/tmp/exports"]);
    expect((result as ServerConfig).exportDir).toBe("/tmp/exports");
  });

  test("--export-dir requires a value", () => {
    const result = parseConfig(["--export-dir"]);
    expect(result).toBeInstanceOf(Error);
  });
});

describe("parseConfig --allow-headerless-ws-clients", () => {
  test("defaults to off (field absent)", () => {
    const result = parseConfig([]);
    expect((result as ServerConfig).allowHeaderlessWsClients).toBeUndefined();
  });

  test("bare flag opts in", () => {
    const result = parseConfig(["--allow-headerless-ws-clients"]);
    expect((result as ServerConfig).allowHeaderlessWsClients).toBe(true);
  });

  test("explicit =true opts in", () => {
    const result = parseConfig(["--allow-headerless-ws-clients=true"]);
    expect((result as ServerConfig).allowHeaderlessWsClients).toBe(true);
  });

  test("explicit =false turns it back off", () => {
    const result = parseConfig([
      "--allow-headerless-ws-clients=true",
      "--allow-headerless-ws-clients=false",
    ]);
    expect((result as ServerConfig).allowHeaderlessWsClients).toBeUndefined();
  });

  test("DRAWIO_MCP_ALLOW_HEADERLESS_WS_CLIENTS maps to the flag", () => {
    const args = envToArgs({ DRAWIO_MCP_ALLOW_HEADERLESS_WS_CLIENTS: "true" });
    expect(args).toEqual(["--allow-headerless-ws-clients"]);
  });

  test("DRAWIO_MCP_ALLOW_HEADERLESS_WS_CLIENTS ignores non-true", () => {
    const args = envToArgs({ DRAWIO_MCP_ALLOW_HEADERLESS_WS_CLIENTS: "no" });
    expect(args).toEqual([]);
  });
});
