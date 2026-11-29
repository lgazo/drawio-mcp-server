import { describe, it, expect } from "@jest/globals";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
// Tests run from build/, so src/ is the sibling directory.
const SRC_ROOT = join(here, "..", "src");

// AGENTS.md rule 3 allowlist, plus tests.
// `src/install/index.ts` may call `process.stdout.write` for `--print` output,
// but never `process.stderr.write`.
const STDOUT_ALLOWLIST = new Set(["install/index.ts"]);
const STDERR_ALLOWLIST = new Set<string>([]);

function listTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...listTsFiles(full));
    } else if (entry.name.endsWith(".ts")) {
      out.push(full);
    }
  }
  return out;
}

function relPath(file: string): string {
  return relative(SRC_ROOT, file).split(sep).join("/");
}

describe("stream write discipline (AGENTS.md rules 1 and 5)", () => {
  it("src/** has no raw process.(stdout|stderr).write outside the allowlist", () => {
    const violations: string[] = [];
    for (const file of listTsFiles(SRC_ROOT)) {
      const rel = relPath(file);
      const isTest = rel.endsWith(".test.ts");
      if (isTest) continue;
      const text = readFileSync(file, "utf8");
      if (
        /process\s*\.\s*stdout\s*\.\s*write/.test(text) &&
        !STDOUT_ALLOWLIST.has(rel)
      ) {
        violations.push(`${rel}: process.stdout.write`);
      }
      if (
        /process\s*\.\s*stderr\s*\.\s*write/.test(text) &&
        !STDERR_ALLOWLIST.has(rel)
      ) {
        violations.push(`${rel}: process.stderr.write`);
      }
    }
    expect(violations).toEqual([]);
  });

  it("src/install/index.ts writes stdout only (never stderr)", () => {
    const file = join(SRC_ROOT, "install", "index.ts");
    const text = readFileSync(file, "utf8");
    expect(text).not.toMatch(/process\s*\.\s*stderr\s*\.\s*write/);
    expect(text).toMatch(/process\s*\.\s*stdout\s*\.\s*write/);
  });
});
