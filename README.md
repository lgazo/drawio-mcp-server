# Draw.io MCP server

[English](./README.md) · [简体中文](./README.zh-CN.md)

Let's do some Vibe Diagramming with the most wide-spread diagramming tool called Draw.io (Diagrams.net).

[![Discord channel](https://shields.io/static/v1?logo=discord&message=draw.io%20mcp&label=chat&color=5865F2&logoColor=white)](https://discord.gg/dM4PWdf42q)
[![Build project](https://github.com/lgazo/drawio-mcp-server/actions/workflows/server-ci.yml/badge.svg)](https://github.com/lgazo/drawio-mcp-server/actions/workflows/server-ci.yml)
[![Verified on MseeP](https://mseep.ai/badge.svg)](https://mseep.ai/app/5fc2b7fe-8ceb-4683-97bd-6d31e07b5888)
[![Version](https://img.shields.io/npm/v/drawio-mcp-server)](https://npmjs.com/package/drawio-mcp-server)
[![Bundle size](https://img.shields.io/bundlephobia/minzip/drawio-mcp-server)](https://bundlephobia.com/package/drawio-mcp-server)

## Key Highlights

- `import-diagram` loads diagrams embedded in draw.io files: the SVG `content` attribute, PNG `tEXt`/`zTXt`/`iTXt` chunks, and compressed diagram pages all import now, where they used to report success while loading nothing ![v2.6.1](https://img.shields.io/badge/v2.6.1-blue)
- Security hardening (GHSA-c583-5mg8-qmwc / GHSA-r9h6-wmq3-mvjv): the extension WebSocket handshake validates the `Host` and `Origin` headers — cross-site pages, spoofed hosts, and the opaque `null` origin are refused with 403; headerless non-browser clients need the new `--allow-headerless-ws-clients` flag, and the new `--allowed-host` flag opts DNS names into the Host guards ![v2.6.0](https://img.shields.io/badge/v2.6.0-blue)
- `export-diagram` revalidates the draw.io view of a page in a background tab before exporting, so exports no longer capture a stale view
- Security hardening (GHSA-jvqm-g5ch-jh76): HTTP transport binds to `127.0.0.1` by default, emits no CORS headers unless `--cors-origin` is configured, validates `Host`/`Origin` on `/mcp`, and confines `export-diagram` writes to the export directory (`--export-dir`, XDG data dir by default)
- Browser extension UI and documentation localized to Simplified Chinese (zh-CN)
- Claude Code plugin: `/plugin marketplace add lgazo/drawio-mcp-server` then `/plugin install drawio`, with `/drawio-open` and `/drawio-status` slash commands
- `npx drawio-mcp-server install <host>` writes the MCP config for `claude-code`, `claude-desktop`, `codex`, `zed`, `opencode`, or `all`
- Document persistence tools: `set-document-title` and `save-document`
- Draw.io library API version compatibility mechanism
- Enable Draw.io MCP in IFrames
- AWS, GCP, Azure, Cisco19, and CiscoSafe stencils auto-discovered at runtime from drawio's sidebar
- Multi-document targeting with `list-documents` and `target_document` selectors for multi-tab workflows
- Multi-page targeting with required `target_page` selectors for page-scoped tools
- Per-document FIFO serialization for live operations, so multiple agents can work on different files safely
- Page management tools: `list-pages`, `get-current-page`, `create-page`, `copy-page`, `rename-page`
- Import, embed, or expand [Mermaid](https://mermaid.js.org/) diagrams
- Firefox support is back, TLS mode is necessary
- Server supports TLS mode and optionally generates self-signed certificates

- Import and export diagrams from/to XML, SVG (with embedded XML), or PNG (with embedded XML)
- Edge geometry control with waypoints and automatic self-connector routing
- Parent-child relationships for nested shapes and grouping
- Unified Server and Extension in the same mono-repo
- Built-in Draw.io editor - no browser extension required
- MCP server that lets AI agents control Draw.io diagrams
- Programmatic diagram creation, inspection, and modification via MCP tools
- Layer management for complex diagrams
- Works with any MCP client (Claude Desktop, Claude Code, Zed, Codex, etc.)

## Introduction

The Draw.io MCP server brings Draw.io diagramming capabilities to AI agents. It provides MCP tools that can create, read, update, and delete diagram elements - letting AI assistants build architectural diagrams, flowcharts, and visual documentation automatically.

Two ways to use:
1. **Built-in editor** - Server hosts Draw.io directly, accessible in your browser
2. **Browser extension** - Connect to Draw.io running in your browser via extension

Experimental: integration with the **draw.io desktop (Electron) app** is in progress but currently blocked by an upstream CSP issue — see [DESKTOP.md](./DESKTOP.md).

## Requirements

- **Node.js** (v22 or higher; tested against v22 LTS and v24 LTS) - Runtime environment for the MCP server
- **MCP client** - Claude Desktop, Claude Code, Zed, Codex, OpenCode, or any MCP-compatible host

### For Built-in Editor
No additional requirements - runs out of the box with `--editor` flag.

### For Browser Extension
- **Browser extension** - [drawio-mcp-extension](./packages/drawio-mcp-extension/README.md)
- Draw.io open in your browser

### Optional
- **pnpm** - Preferred package manager (npm works fine too)

## Quick Start

### 1. Configure your MCP host

**Fastest path:**

- **Claude Code:** `/plugin marketplace add lgazo/drawio-mcp-server` then `/plugin install drawio`.
- **Any other host:** `npx drawio-mcp-server install <host>` where `<host>` is `claude-code`, `claude-desktop`, `codex`, `zed`, `opencode`, or `all`.

See [docs/PLUGINS.md](./docs/PLUGINS.md) for the full reference, flags, and uninstall, and [docs/release.md](./docs/release.md) for how releases are cut.

<details>
  <summary>Manual install (JSON snippet, Claude Desktop example)</summary>

Edit `~/Library/Application Support/Claude/claude_desktop_config.json`:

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

</details>

For other MCP clients and detailed configuration (including pnpm options), see [Configuration](./CONFIG.md).

### 2. Open the editor

After restarting your MCP host, open: **http://localhost:3000/**

### 3. Start diagramming

Example prompts you can try:

> "Create an event-driven architecture diagram showing a message queue with producers, consumers, and three backend services"

> "Create a three-page event-driven architecture diagram. Use three agents in parallel for service topology, message flow, and retry/failure handling, with each agent assigned to a separate target page."

> "Draw a CRUD API diagram with a database, API gateway, and four microservices with their endpoints"

> "Add a new layer called 'Background' and move all decorative elements to it, then create a new layer for annotations"

Your AI assistant can now control the diagram using MCP tools.

## Features

The server provides MCP tools for:

- **Document discovery** - list connected Draw.io document instances and route later calls to a specific tab/file instance
- **Diagram inspection** - read shapes, pages, layers, and cell properties
- **Diagram modification** - add/edit/delete shapes, edges, and labels on a target page
- **Page management** - list pages, inspect the current page, create pages, copy pages, and rename pages without forcing a visible page switch on supported runtimes
- **Layer management** - create, switch, and organize layers
- **Vendor shape coverage** - AWS, GCP, Azure, Cisco19, and CiscoSafe stencils auto-discovered at runtime from drawio's sidebar, so agents can place icons like `mxgraph.gcp2.cloud_run` or `mxgraph.cisco19.router` without hand-curated catalogs
- **Built-in TLS** — opt-in HTTPS + WSS with manual cert/key or auto-generated self-signed material via a per-user local CA. See [CONFIG.md → TLS](./CONFIG.md#tls-https--wss).

See [Tools Reference](./TOOLS.md) for the complete list of available tools.

## MCP Apps support

On MCP Apps-capable hosts (Claude Desktop, QuixiDesk, MCPJam, VS Code Copilot), the `show-diagram` tool opens the diagram as an interactive draw.io editor directly inside the conversation. The framed editor displays the diagram, connects to the server's WebSocket bridge, and registers there as a live document: it appears in `list-documents` (in embed mode) and agent tool calls (e.g. `add-rectangle`) apply to it, verified in headless E2E. Syncing user-side edits made in the framed editor so the agent sees them remains pending real-browser verification.

Enable it by running the server with the `--editor` flag; no other configuration is needed. On hosts without MCP Apps support, `show-diagram` falls back to returning plain diagram XML text.

Limitation: the MCP host must be able to reach `http://localhost:<http-port>`, where the locally served draw.io editor is framed. Native desktop hosts like Claude Desktop work; remote browser sessions may not be able to.

See the [`show-diagram` tool](./TOOLS.md#mcp-apps-tools) for details.

## Installation

The server runs as part of your MCP host. Detailed configuration for all supported clients (Claude Desktop, Claude Code, Zed, Codex, oterm) including npm and pnpm options is available in [Configuration](./CONFIG.md).

## Alternative: Browser Extension

Instead of the built-in editor, you can use the [browser extension](./packages/drawio-mcp-extension/README.md) to connect to Draw.io running in your browser. This works with or without the `--editor` flag.

1. Open [Draw.io in your browser](https://app.diagrams.net/)
2. Install the Draw.io MCP Browser Extension:
   - [Chrome Web Store](https://chrome.google.com/webstore/detail/drawio-mcp-extension/okdbbjbbccdhhfaefmcmekalmmdjjide)
   - [Firefox Add-ons](https://addons.mozilla.org/en-US/firefox/addon/drawio-mcp-extension/)
3. Ensure the extension is connected (green signal overlay on icon)

Configuration without `--editor`:

```json
{
  "mcpServers": {
    "drawio": {
      "command": "npx",
      "args": ["-y", "drawio-mcp-server"]
    }
  }
}
```

See the [extension documentation](./packages/drawio-mcp-extension/README.md) for more details.

## Experimental: Draw.io Desktop

Integration with the [draw.io desktop](https://github.com/jgraph/drawio-desktop) (Electron) app is **experimental** and currently blocked end-to-end by an upstream CSP issue. The plugin loads inside draw.io desktop, but its WebSocket connection back to the MCP server is rejected by draw.io's hard-coded `connect-src 'self'` policy.

See [DESKTOP.md](./DESKTOP.md) for the full setup steps and the current limitation.

## Related Resources

[Configuration](./CONFIG.md) - CLI flags and advanced options

[Tools Reference](./TOOLS.md) - Complete MCP tools documentation

[Troubleshooting](./TROUBLESHOOTING.md)

[Prompt examples](./docs/examples/index.md)

[Contributing](./CONTRIBUTING.md)

[Architecture](./ARCHITECTURE.md)

[Development](./DEVELOPMENT.md)

[Draw.io Desktop (experimental)](./DESKTOP.md) - install path and known CSP limitation

## Star History

<a href="https://star-history.dera.page/#lgazo/drawio-mcp-server&type=Date">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://star-history.dera.page/svg?repos=lgazo/drawio-mcp-server&type=Date&theme=dark" />
   <source media="(prefers-color-scheme: light)" srcset="https://star-history.dera.page/svg?repos=lgazo/drawio-mcp-server&type=Date" />
   <img alt="Star History Chart" src="https://star-history.dera.page/svg?repos=lgazo/drawio-mcp-server&type=Date" />
 </picture>
</a>

## Assessments

[![MSeeP.ai Security Assessment Badge](https://mseep.net/pr/lgazo-drawio-mcp-server-badge.png)](https://mseep.ai/app/lgazo-drawio-mcp-server)
