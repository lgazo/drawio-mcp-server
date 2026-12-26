import { afterEach, beforeEach, describe, expect, it } from "@jest/globals";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, posix, win32 } from "node:path";
import { fileURLToPath } from "node:url";
import { resolveZedPath, zedAdapter } from "./zed.js";

const ENTRY = {
  command: "npx",
  args: ["-y", "drawio-mcp-server", "--editor"],
  env: {},
  transport: "stdio" as const,
};

describe("zedAdapter.merge", () => {
  it("adds context_servers.drawio to empty file", () => {
    const out = zedAdapter.merge("", ENTRY, "drawio", { uninstall: false });
    const parsed = JSON.parse(out);
    expect(parsed.context_servers.drawio).toEqual({
      command: "npx",
      args: ["-y", "drawio-mcp-server", "--editor"],
      env: {},
    });
  });

  it("preserves other keys", () => {
    const source = JSON.stringify(
      { theme: "One Dark", context_servers: { other: { command: "x" } } },
      null,
      2,
    );
    const out = zedAdapter.merge(source, ENTRY, "drawio", { uninstall: false });
    const parsed = JSON.parse(out);
    expect(parsed.theme).toBe("One Dark");
    expect(parsed.context_servers.other).toEqual({ command: "x" });
    expect(parsed.context_servers.drawio.command).toBe("npx");
  });

  it("uninstall removes the entry", () => {
    const source = JSON.stringify({
      context_servers: { drawio: { command: "old" } },
    });
    const out = zedAdapter.merge(source, ENTRY, "drawio", { uninstall: true });
    expect(JSON.parse(out).context_servers).toEqual({});
  });

  it("uninstall on missing entry is a no-op", () => {
    const source = JSON.stringify({
      context_servers: { other: { command: "x" } },
    });
    const out = zedAdapter.merge(source, ENTRY, "drawio", { uninstall: true });
    expect(JSON.parse(out).context_servers.other).toEqual({ command: "x" });
  });
});

describe("resolveZedPath platform simulation", () => {
  const home = "C:\\Synthetic home";

  it.each([
    "C:\\Profiles\\Fixture\\AppData\\Roaming",
    "D:\\Redirected profile\\Roaming Data",
    "\\\\config-server\\profiles\\Synthetic home\\Roaming",
    "\\\\?\\D:\\Redirected profile\\Roaming Data",
    "\\\\?\\UNC\\config-server\\profiles\\Synthetic home\\Roaming",
  ])("uses the Windows APPDATA directory %s", (APPDATA) => {
    expect(resolveZedPath("win32", home, { APPDATA })).toBe(
      win32.join(APPDATA, "Zed", "settings.json"),
    );
  });

  it.each([
    undefined,
    "",
    "   ",
    "relative\\Roaming",
    "C:Roaming",
    "\\Roaming",
    "C:\\Roaming\0",
    "\\\\?\\C:Roaming",
    "\\\\?\\UNC\\config-server",
  ])("has no Windows default for APPDATA %p", (APPDATA) => {
    expect(resolveZedPath("win32", home, { APPDATA })).toBeUndefined();
  });

  it.each([
    ["linux", "/home/fixture"],
    ["darwin", "/Users/fixture"],
  ] as const)("preserves the %s settings path", (platform, home) => {
    expect(resolveZedPath(platform, home, { APPDATA: "D:\\Roaming" })).toBe(
      posix.join(home, ".config", "zed", "settings.json"),
    );
  });

  it.each(["linux", "freebsd"] as const)(
    "honors an absolute XDG_CONFIG_HOME on %s",
    (platform) => {
      expect(
        resolveZedPath(platform, "/home/fixture", {
          XDG_CONFIG_HOME: "/custom/xdg",
        }),
      ).toBe("/custom/xdg/zed/settings.json");
    },
  );

  it.each(["linux", "freebsd"] as const)(
    "ignores a non-absolute XDG_CONFIG_HOME on %s",
    (platform) => {
      expect(
        resolveZedPath(platform, "/home/fixture", {
          XDG_CONFIG_HOME: "relative/xdg",
        }),
      ).toBe("/home/fixture/.config/zed/settings.json");
      expect(
        resolveZedPath(platform, "/home/fixture", { XDG_CONFIG_HOME: "" }),
      ).toBe("/home/fixture/.config/zed/settings.json");
    },
  );

  it("ignores XDG_CONFIG_HOME on non-XDG platforms", () => {
    expect(
      resolveZedPath("darwin", "/Users/fixture", {
        XDG_CONFIG_HOME: "/custom/xdg",
      }),
    ).toBe("/Users/fixture/.config/zed/settings.json");
  });
});

const describeWindows = process.platform === "win32" ? describe : describe.skip;

describeWindows("Zed installer on native Windows", () => {
  const bin = fileURLToPath(new URL("../../index.js", import.meta.url));
  const existing = {
    theme: "One Dark",
    context_servers: { other: { command: "other-mcp" } },
  };
  let home: string;
  let roaming: string;
  let target: string;

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), "drawio-zed-test-"));
    roaming = join(home, "Redirected Roaming");
    target = join(roaming, "Zed", "settings.json");
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, JSON.stringify(existing), "utf8");
  });

  afterEach(() => {
    rmSync(home, { recursive: true, force: true });
  });

  function runNode(args: string[], appData: string | null = roaming) {
    return spawnSync(process.execPath, args, {
      cwd: home,
      encoding: "utf8",
      env: {
        SystemRoot: process.env.SystemRoot,
        HOME: home,
        USERPROFILE: home,
        APPDATA: appData ?? undefined,
        LOCALAPPDATA: join(home, "Local"),
        TEMP: home,
        TMP: home,
      },
      timeout: 5_000,
    });
  }

  function runInstall(args: string[], appData: string | null = roaming) {
    return runNode([bin, "install", ...args], appData);
  }

  it("detects Zed and labels its default file under redirected APPDATA", () => {
    const adapterModule = new URL("./zed.js", import.meta.url).href;
    const result = runNode([
      "--input-type=module",
      "--eval",
      `const { zedAdapter } = await import(process.argv[1]);
       process.stdout.write(JSON.stringify({
         paths: zedAdapter.defaultPaths(),
         label: zedAdapter.diffLabel(),
         detected: await zedAdapter.detect(),
       }));`,
      adapterModule,
    ]);
    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({
      paths: [target],
      label: target,
      detected: "installed",
    });
  });

  it("installs into existing Zed settings under redirected APPDATA", () => {
    const result = runInstall(["zed", "--yes"]);
    expect(result.stderr).not.toContain("ENOENT");
    expect(result.status).toBe(0);
    expect(JSON.parse(readFileSync(target, "utf8"))).toEqual({
      ...existing,
      context_servers: {
        ...existing.context_servers,
        drawio: { command: ENTRY.command, args: ENTRY.args, env: ENTRY.env },
      },
    });
    expect(existsSync(join(home, ".config", "zed", "settings.json"))).toBe(
      false,
    );
  });

  it("requires --config-path when APPDATA is unavailable", () => {
    const result = runInstall(["zed", "--yes"], null);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("APPDATA");
    expect(result.stderr).toContain("--config-path");
    expect(readFileSync(target, "utf8")).toBe(JSON.stringify(existing));
  });

  it("uses --config-path even without APPDATA", () => {
    const override = join(home, "Explicit Zed settings.json");
    const result = runInstall(
      ["zed", "--yes", "--config-path", override],
      null,
    );
    expect(result.status).toBe(0);
    expect(JSON.parse(readFileSync(override, "utf8"))).toEqual({
      context_servers: {
        drawio: { command: ENTRY.command, args: ENTRY.args, env: ENTRY.env },
      },
    });
    expect(readFileSync(target, "utf8")).toBe(JSON.stringify(existing));
  });

  it("previews the update without writing the settings or a backup", () => {
    const result = runInstall(["zed", "--dry-run"]);
    expect(result.status).toBe(0);
    expect(result.stderr).toContain('"drawio"');
    expect(readFileSync(target, "utf8")).toBe(JSON.stringify(existing));
    expect(readdirSync(dirname(target))).toEqual(["settings.json"]);
  });

  it("uninstalls Draw.io while preserving unrelated Zed settings and servers", () => {
    writeFileSync(
      target,
      JSON.stringify({
        ...existing,
        context_servers: {
          ...existing.context_servers,
          drawio: { command: "drawio-mcp-server" },
        },
      }),
      "utf8",
    );
    const result = runInstall(["zed", "--uninstall", "--yes"]);
    expect(result.status).toBe(0);
    expect(JSON.parse(readFileSync(target, "utf8"))).toEqual(existing);
  });

  it("install all skips Zed without APPDATA and continues to OpenCode", () => {
    const opencode = join(home, "opencode.json");
    writeFileSync(opencode, "{}", "utf8");
    const result = runInstall(["all", "--yes"], null);
    expect(result.status).toBe(0);
    expect(result.stderr).toContain("skip zed: not installed");
    expect(JSON.parse(readFileSync(opencode, "utf8"))).toMatchObject({
      mcp: { drawio: { command: [ENTRY.command, ...ENTRY.args] } },
    });
    expect(readFileSync(target, "utf8")).toBe(JSON.stringify(existing));
  });
});
