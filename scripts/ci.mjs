import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
function npm(args, cwd = root) {
  console.log("$ npm", ...args);
  execFileSync("npm", args, { cwd, stdio: "inherit" });
}

const scan = spawnSync(
  "git",
  ["--no-pager", "grep", "--untracked", "-nIF", "\u2014", "--", "."],
  {
    cwd: root,
    stdio: "inherit",
  },
);
if (scan.error) throw scan.error;
if (scan.status !== 1) {
  console.error(
    scan.status === 0
      ? "Remove em dashes from repository files."
      : "Git text scan failed.",
  );
  process.exit(1);
}

npm(["test"]); // Also compiles TypeScript and generates declarations.

// The tarball changes with each build. Refresh its integrity in a disposable
// example copy so pre-push never modifies the developer's lockfile or install.
const temp = mkdtempSync(join(tmpdir(), "astro-forms-ci-"));
try {
  const example = join(temp, "example");
  const ignored = new Set([
    "node_modules",
    ".astro",
    ".cloudflare",
    ".wrangler",
    "dist",
  ]);
  cpSync(join(root, "example"), example, {
    recursive: true,
    filter: (path) => {
      const name = path.split("/").at(-1);
      return (
        !ignored.has(name) &&
        !name.startsWith(".dev.vars") &&
        !name.startsWith(".env")
      );
    },
  });
  const tarball = execFileSync(
    "npm",
    ["pack", "--silent", "--ignore-scripts", "--pack-destination", temp],
    { cwd: root, encoding: "utf8" },
  ).trim();
  npm(
    ["install", "--package-lock-only", "--no-audit", "../" + tarball],
    example,
  );
  npm(["ci", "--no-audit"], example);
  npm(["test"], example);
} finally {
  rmSync(temp, { recursive: true, force: true });
}
