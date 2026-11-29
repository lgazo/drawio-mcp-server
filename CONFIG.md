# Configuration

## CLI Flags & Environment Variables

Every CLI flag has a matching environment variable. CLI flags take precedence over environment variables.

| Flag | Environment Variable | Description | Default |
|------|----------------------|-------------|---------|
| `--editor`, `-e` | `DRAWIO_MCP_EDITOR` | Enable built-in Draw.io editor (`true`/`false`) | disabled |
| `--extension-port`, `-p` | `DRAWIO_MCP_EXTENSION_PORT` | WebSocket port for browser extension | 3333 |
| `--http-port` | `DRAWIO_MCP_HTTP_PORT` | HTTP transport port | 3000 |
| `--transport` | `DRAWIO_MCP_TRANSPORT` | Transport type: `stdio`, `http`, or `stdio,http` | `stdio` |
| `--asset-path` | `DRAWIO_MCP_ASSET_PATH` | Custom path for downloaded assets | - |
| `--host` | `DRAWIO_MCP_HOST` | Explicit IPv4 or IPv6 bind address for all server endpoints (HTTP, WebSocket) | `127.0.0.1` |
| `--allowed-host <name>` | `DRAWIO_MCP_ALLOWED_HOSTS` | Extra Host-header hostname accepted by the Host guards on `/mcp` and the WebSocket handshake (repeatable; comma-separated in the env var) | none |
| `--cors-origin <origin>` | `DRAWIO_MCP_CORS_ORIGINS` | Allowed browser origin for HTTP routes and the WebSocket handshake (repeatable; comma-separated in the env var) | none (no CORS headers) |
| `--export-dir <path>` | `DRAWIO_MCP_EXPORT_DIR` | Directory that `export-diagram` may write files to | per-OS data dir |
| `--allow-headerless-ws-clients` | `DRAWIO_MCP_ALLOW_HEADERLESS_WS_CLIENTS` | Allow WebSocket clients that send no `Origin` header (non-browser tooling such as scripts and test harnesses) | disabled |
| `--websocket-url` | `DRAWIO_MCP_WEBSOCKET_URL` | Override WebSocket URL advertised to the editor (must be `ws://` or `wss://`) | derived from page |
| `--logger` | `DRAWIO_MCP_LOGGER` | Logger mode: `console` (writes to stderr) or `mcp-server` (sends MCP `notifications/message`). The legacy underscore form `mcp_server` is also accepted as a value alias. | `console` |
| `--tls` | `DRAWIO_MCP_TLS` | Enable TLS on HTTP and WebSocket endpoints (off by default) | disabled |
| `--tls-cert <path>` | `DRAWIO_MCP_TLS_CERT` | Manual TLS leaf cert PEM (requires `--tls`, mutually exclusive with `--tls-auto`) | - |
| `--tls-key <path>` | `DRAWIO_MCP_TLS_KEY` | Manual TLS leaf key PEM (requires `--tls`, mutually exclusive with `--tls-auto`) | - |
| `--tls-auto` | `DRAWIO_MCP_TLS_AUTO` | Auto-generate self-signed leaf cert via a persisted local CA (requires `--tls`) | disabled |
| `--tls-dir <path>` | `DRAWIO_MCP_TLS_DIR` | Override XDG data directory for auto-generated TLS material | per-OS XDG path |

## Custom WebSocket URL (reverse proxies, HTTPS)

By default, the built-in editor builds the WebSocket URL from the page it loads on: `wss://` if the page is HTTPS, otherwise `ws://`, with the page hostname and the `--extension-port` value. Behind a reverse proxy that terminates TLS and exposes the WebSocket on a different host, port, or path, set an explicit URL:

```sh
DRAWIO_MCP_WEBSOCKET_URL=wss://drawio.example.com/ws \
  npx -y drawio-mcp-server --editor --transport http
```

Or with the equivalent CLI flag:

```sh
npx -y drawio-mcp-server --editor --transport http \
  --websocket-url wss://drawio.example.com/ws
```

The browser extension has the same override under **Custom WebSocket URL** on its options page; use it when connecting through an HTTPS proxy.

## Host Binding

By default, the server binds to `127.0.0.1` (IPv4 loopback). To serve remote machines — e.g. the browser extension on another computer — pass `--host 0.0.0.0` (or a specific interface IP) explicitly. On IPv6-first setups where clients reach the server via `localhost` resolving to `::1`, pass `--host ::1`.

Use `--host` to explicitly set the bind address:

```sh
drawio-mcp-server --host 127.0.0.1
```

Or with the environment variable:

```sh
DRAWIO_MCP_HOST=127.0.0.1 drawio-mcp-server
```

Example values:
- `127.0.0.1` — IPv4 loopback (localhost IPv4 only)
- `0.0.0.0` — All IPv4 interfaces
- `::1` — IPv6 loopback (localhost IPv6 only)

### Connecting via DNS names

The Host guards on `/mcp` and the WebSocket handshake accept only loopback names and the literal bind address, so clients that reach the server by a DNS name are refused with `403` — even when the bind is `0.0.0.0`. `--allowed-host` (repeatable) opts specific hostnames in:

```sh
drawio-mcp-server --host 0.0.0.0 --allowed-host myserver.lan
# or
DRAWIO_MCP_ALLOWED_HOSTS=myserver.lan,other.example.com drawio-mcp-server
```

With the flag above, a client connecting to `ws://myserver.lan:3333` passes the Host check. Names must be plain DNS hostnames (no scheme, port, or path); the port in the client URL is ignored by the guard. The `Origin` policy is unchanged: the browser extension still passes automatically, while web pages and headerless clients need `--cors-origin` / `--allow-headerless-ws-clients` as before. Every other hostname is still refused, so DNS-rebinding protection for unconfigured names stays intact.

## CORS

The server sends no CORS headers by default, so a web page cannot call the HTTP routes cross-origin. `--cors-origin` (repeatable) opts specific browser origins in; every origin in the list is echoed back on all HTTP routes. The environment variable takes a comma-separated list:

```sh
DRAWIO_MCP_CORS_ORIGINS=https://editor.example,https://admin.example \
  drawio-mcp-server --transport http

drawio-mcp-server --transport http \
  --cors-origin https://editor.example \
  --cors-origin https://admin.example
```

WebSocket connections (browser extension, plugin) never need CORS.

## WebSocket handshake origin policy

The extension WebSocket bridge validates every upgrade handshake (GHSA-c583-5mg8-qmwc, GHSA-r9h6-wmq3-mvjv): the `Host` header's hostname must be a loopback name, the configured bind address, or a hostname explicitly opted in with `--allowed-host` (DNS-rebinding guard; the port is ignored so proxied setups like the dev HTTPS proxy keep working), and the `Origin` header must be one of:

- a browser extension scheme (`chrome-extension:`, `moz-extension:`, `safari-web-extension:`) — the shipped extension;
- `file:` — the draw.io desktop plugin;
- a loopback `http(s)` page — the built-in editor at `http://localhost:<httpPort>`;
- any origin configured with `--cors-origin` — e.g. `https://app.diagrams.net` when the drawio-mcp-plugin runs on a hosted drawio instance.

Any other origin is refused with `403`. Clients that send no `Origin` header at all are non-browser tooling (scripts, test harnesses); they are refused by default and allowed only with `--allow-headerless-ws-clients`.

## Export directory

`export-diagram` writes files only inside the export directory: relative `output_path`s resolve there, absolute paths are accepted only when they stay inside it, and paths that escape it (via `..`, an absolute path elsewhere, or a symlink) are rejected. The default is the per-OS data directory (`$XDG_DATA_HOME/drawio-mcp-server/exports` on Linux, `~/Library/Application Support/drawio-mcp-server/exports` on macOS, `%LOCALAPPDATA%\drawio-mcp-server\exports` on Windows). Use `--export-dir` or `DRAWIO_MCP_EXPORT_DIR` to change it.

## Built-in Editor

Enable the built-in editor to run Draw.io without a browser extension:

```json
{
  "mcpServers": {
    "drawio": {
      "command": "npx",
      "args": ["-y", "drawio-mcp-server", "--editor"]
    }
  }
}
```

The editor runs on the same port as the HTTP transport and is available at:

```
http://localhost:3000/
```

If you use a custom HTTP port with `--http-port`, the editor will be at that port instead.

### Editor + HTTP Transport

The `--editor` flag automatically enables the HTTP transport. If you need a custom port:

```json
{
  "mcpServers": {
    "drawio": {
      "command": "npx",
      "args": ["-y", "drawio-mcp-server", "--editor", "--http-port", "4000"]
    }
  }
}
```

Editor will be at: `http://localhost:4000/`

## HTTP Transport

For remote MCP clients or network access, enable the HTTP transport:

```json
{
  "mcpServers": {
    "drawio": {
      "command": "npx",
      "args": ["-y", "drawio-mcp-server", "--transport", "http"]
    }
  }
}
```

Available endpoints:
- MCP: `http://localhost:3000/mcp`
- Health: `http://localhost:3000/health`
- Editor: `http://localhost:3000/` (if `--editor` enabled)

## Browser Extension

The browser extension connects to the MCP server via WebSocket. It works alongside the built-in editor or independently.

Default WebSocket port is 3333. To customize:

```json
{
  "mcpServers": {
    "drawio": {
      "command": "npx",
      "args": ["-y", "drawio-mcp-server", "--extension-port", "8080"]
    }
  }
}
```

When using a custom port, ensure the browser extension is configured to connect to the same port. See the [extension documentation](./packages/drawio-mcp-extension/README.md) for port configuration instructions.

### Firefox: required TLS

Firefox auto-upgrades the extension's `ws://localhost:<port>` connection to `wss://` (active mixed-content upgrade from the `moz-extension://` secure context). The upgrade also fires when the extension stores an explicit `ws://` override. The plain-WebSocket server then refuses the TLS handshake and the extension stays disconnected with:

```
Firefox can't establish a connection to the server at wss://localhost:3333/
```

Run the server with TLS so the WebSocket endpoint actually speaks WSS. Two options:

1. **`--tls --tls-cert ./server.crt --tls-key ./server.key`** — bring your own cert (e.g. mkcert). Trust is already established by the issuing CA; nothing else to do in Firefox.
2. **`--tls --tls-auto`** — server generates a self-signed leaf via a per-user local CA. Firefox will reject the cert until the local CA is trusted. Pick one of:
   - Import `ca.crt` into Firefox's NSS store (Settings → Privacy & Security → Certificates → Authorities → Import). Recommended for ongoing use; survives restarts.
   - Open `https://localhost:<port>/` in Firefox once and click through the certificate warning ("Advanced → Accept the Risk and Continue"). Quick diagnostic; the override is per-host and persists, but Firefox occasionally drops it after profile changes.

The auto-mode CA path and renewal rules are documented in [TLS](#tls-https--wss).

The `dev:firefox` script (`web-ext run`) launches Firefox with relaxed dev prefs that skip this upgrade, which is why plain `ws://localhost:<port>` works there but not in a normal Firefox profile.

## MCP Client Configuration Examples

### Claude Desktop

Using npm:

```json
{
  "mcpServers": {
    "drawio": {
      "command": "npx",
      "args": ["-y", "drawio-mcp-server", "--editor"]
    }
  }
}
```

Using pnpm:

```json
{
  "mcpServers": {
    "drawio": {
      "command": "pnpm",
      "args": ["dlx", "drawio-mcp-server", "--editor"]
    }
  }
}
```

### Claude Code

Using npm:

```sh
claude mcp add-json drawio '{"type":"stdio","command":"npx","args":["-y","drawio-mcp-server","--editor"]}'
```

Using pnpm:

```sh
claude mcp add-json drawio '{"type":"stdio","command":"pnpm","args":["dlx","drawio-mcp-server","--editor"]}'
```

### Claude Code (HTTP transport)

```sh
npx -y drawio-mcp-server --transport http --editor --http-port 4000
claude mcp add-json drawio '{"type":"http","url":"http://localhost:4000/mcp"}'
```

### oterm

The configuration is usually in: `~/.local/share/oterm/config.json`

Using npm:

```json
{
  "mcpServers": {
    "drawio": {
      "command": "npx",
      "args": ["-y", "drawio-mcp-server", "--editor"]
    }
  }
}
```

Using pnpm:

```json
{
  "mcpServers": {
    "drawio": {
      "command": "pnpm",
      "args": ["dlx", "drawio-mcp-server", "--editor"]
    }
  }
}
```

### Zed

Using npm:

```json
{
  "drawio": {
    "command": "npx",
    "args": ["-y", "drawio-mcp-server", "--editor"],
    "env": {}
  }
}
```

Using pnpm:

```json
{
  "drawio": {
    "command": "pnpm",
    "args": ["dlx", "drawio-mcp-server", "--editor"],
    "env": {}
  }
}
```

### Codex

Using npm:

```toml
[mcp_servers.drawio]
command = "npx"
args = ["-y", "drawio-mcp-server", "--editor"]
```

Using pnpm:

```toml
[mcp_servers.drawio]
command = "pnpm"
args = ["dlx", "drawio-mcp-server", "--editor"]
```

### Codex (HTTP transport)

```toml
[mcp_servers.drawio]
url = "http://localhost:3000/mcp"
```

### OpenCode

Add to `opencode.json` in your project root or `~/.config/opencode/opencode.json`:

Using npm:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "drawio": {
      "type": "local",
      "command": ["npx", "-y", "drawio-mcp-server", "--editor"],
      "enabled": true
    }
  }
}
```

Using pnpm:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "drawio": {
      "type": "local",
      "command": ["pnpm", "dlx", "drawio-mcp-server", "--editor"],
      "enabled": true
    }
  }
}
```

### OpenCode (HTTP transport)

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "drawio": {
      "type": "remote",
      "url": "http://localhost:3000/mcp",
      "enabled": true
    }
  }
}
```

## Transport Options

The `--transport` flag controls which transports are enabled:

- `--transport stdio` - Only stdio transport (default, CLI-friendly)
- `--transport http` - Only HTTP transport (for remote clients)
- `--transport stdio,http` - Both transports

When using the built-in editor (`--editor`), HTTP transport is enabled automatically.

## TLS (HTTPS + WSS)

The server can terminate TLS on both endpoints (HTTP transport / built-in editor and WebSocket extension port). Two modes:

### Manual mode

Bring your own cert + key (e.g. via mkcert, Let's Encrypt, or a corporate CA):

```sh
drawio-mcp-server --transport http --editor \
  --tls --tls-cert ./server.crt --tls-key ./server.key
```

Both files must be PEM-encoded. The server does not chain or modify them; supply a complete chain in the cert file if needed.

### Auto mode (self-signed via local CA)

The server generates a per-user CA on first run and a leaf cert signed by it. Material is persisted so subsequent runs reuse it:

```sh
drawio-mcp-server --transport http --editor --tls --tls-auto
```

Default storage location (XDG-compliant):

| OS | Path |
|----|------|
| Linux | `${XDG_DATA_HOME:-~/.local/share}/drawio-mcp-server/tls/` |
| macOS | `~/Library/Application Support/drawio-mcp-server/tls/` |
| Windows | `%LOCALAPPDATA%\drawio-mcp-server\tls\` |

Files:

- `ca.crt` — local CA, install once into your OS / browser trust store
- `ca.key` — CA private key (mode `0600` on POSIX, never share)
- `server.crt` — leaf cert (1y validity, regenerated when SAN list changes)
- `server.key` — leaf private key (mode `0600` on POSIX)
- `meta.json` — generation timestamps + SAN hash for drift detection

Override the directory with `--tls-dir` or `DRAWIO_MCP_TLS_DIR` (e.g. for Docker volumes).

### Trust store install

On the first auto-mode run the server prints the OS-specific command to install `ca.crt` into your trust store. Without this, browsers will refuse the WSS connection (the browser extension will appear silently disconnected). Quick reference:

- **Linux (Debian/Ubuntu):** `sudo cp <ca.crt> /usr/local/share/ca-certificates/drawio-mcp-ca.crt && sudo update-ca-certificates`
- **Linux (Fedora/RHEL):** `sudo cp <ca.crt> /etc/pki/ca-trust/source/anchors/drawio-mcp-ca.crt && sudo update-ca-trust extract`
- **Linux (Arch/Manjaro):** `sudo trust anchor --store <ca.crt>`
- **macOS:** `sudo security add-trusted-cert -d -r trustRoot -k /Library/Keychains/System.keychain <ca.crt>`
- **Windows (admin):** `certutil -addstore -f ROOT <ca.crt>`
- **Firefox:** uses its own NSS store — import via Settings → Privacy & Security → Certificates → Authorities → Import
- **Chrome/Chromium on Linux:** reads the system trust store on most distributions but may require logout/login (or `nss-certutil -d sql:$HOME/.pki/nssdb -A -t "C,," -n drawio-mcp -i <ca.crt>`) to pick up new certs. As a temporary diagnostic, launch with `google-chrome --ignore-certificate-errors`.

Restart the browser after installing.

### Renewal

- Leaf cert is renewed automatically when within 30 days of expiry, or when the SAN list changes (e.g. you added `--host`).
- CA is renewed when within 30 days of its 10-year expiry. After CA renewal you must re-install `ca.crt` into the trust store.
- To force regeneration, delete the TLS directory.

## Logging

The server keeps stdout reserved for MCP JSON-RPC frames whenever the `stdio` transport is active. Diagnostic output is routed via one of two loggers, selected with `--logger`:

- `--logger console` (default) writes to **stderr**. Safe for stdio MCP clients (e.g. Claude Desktop, Codex CLI) that strictly enforce the spec.
- `--logger mcp-server` sends logs to the connected MCP client as `notifications/message`. This advertises the `logging` capability and lets the client adjust per-logger levels at runtime via `logging/setLevel`. Use this only when your client supports MCP logging notifications.

Examples:

```sh
drawio-mcp-server --editor --logger mcp-server
DRAWIO_MCP_LOGGER=mcp-server drawio-mcp-server --editor
```

> **Note (breaking change):** the previous `LOGGER_TYPE` environment variable has been removed. Use `--logger` or `DRAWIO_MCP_LOGGER` instead.

## Install subcommand

`drawio-mcp-server install <host>` writes and removes the MCP entry in each host's config file. Full reference in [docs/PLUGINS.md](./docs/PLUGINS.md).
