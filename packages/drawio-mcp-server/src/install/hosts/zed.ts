import { existsSync, promises as fs } from "node:fs";
import { homedir, platform } from "node:os";
import { posix, win32 } from "node:path";
import { applyEdits, modify, parse } from "jsonc-parser";
import type { HostAdapter, McpEntry } from "../types.js";

export function resolveZedPath(
  plat: NodeJS.Platform,
  home: string,
  env: NodeJS.ProcessEnv,
): string | undefined {
  if (plat !== "win32") {
    // Upstream Zed resolves its config directory via the `dirs` crate, which
    // honors an absolute `$XDG_CONFIG_HOME` on Linux/FreeBSD and ignores the
    // variable everywhere else (macOS uses `~/.config` unconditionally).
    if (plat === "linux" || plat === "freebsd") {
      const configHome = env.XDG_CONFIG_HOME;
      if (configHome && posix.isAbsolute(configHome)) {
        return posix.join(configHome, "zed", "settings.json");
      }
    }
    return posix.join(home, ".config", "zed", "settings.json");
  }

  const appData = env.APPDATA?.replaceAll("/", "\\");
  if (!appData) return undefined;

  // Validate extended-length drive and UNC paths in their ordinary form.
  const directory = appData
    .replace(/^\\\\\?\\UNC\\/i, "\\\\")
    .replace(/^\\\\\?\\(?=[a-z]:\\)/i, "");
  if (
    !win32.isAbsolute(directory) ||
    win32.parse(directory).root.length <= 1 ||
    directory.startsWith("\\\\.\\")
  ) {
    return undefined;
  }

  for (const character of directory.replace(/^[a-z]:/i, "")) {
    if (character.charCodeAt(0) < 32 || '<>:"|?*'.includes(character)) {
      return undefined;
    }
  }
  return win32.join(appData, "Zed", "settings.json");
}

function defaultPath(): string | undefined {
  return resolveZedPath(platform(), homedir(), process.env);
}

export const zedAdapter: HostAdapter = {
  id: "zed",
  displayName: "Zed",
  defaultPaths() {
    const path = defaultPath();
    if (!path) {
      throw new Error(
        "Cannot resolve Zed settings without a valid absolute APPDATA path. Use --config-path to specify the settings file.",
      );
    }
    return [path];
  },
  async detect() {
    const path = defaultPath();
    return path && existsSync(path) ? "installed" : "absent";
  },
  async read(path: string) {
    return existsSync(path) ? fs.readFile(path, "utf8") : "";
  },
  merge(source, entry, name, { uninstall }) {
    let text = source.trim() === "" ? "{}\n" : source;
    const parsed = parse(text) as Record<string, unknown> | undefined;
    if (!parsed || typeof parsed !== "object") text = "{}\n";
    const edits = uninstall
      ? modify(text, ["context_servers", name], undefined, {
          formattingOptions: { insertSpaces: true, tabSize: 2 },
        })
      : modify(text, ["context_servers", name], toValue(entry), {
          formattingOptions: { insertSpaces: true, tabSize: 2 },
        });
    return applyEdits(text, edits);
  },
  diffLabel() {
    return zedAdapter.defaultPaths()[0];
  },
};

function toValue(entry: McpEntry) {
  return { command: entry.command, args: entry.args, env: entry.env };
}
