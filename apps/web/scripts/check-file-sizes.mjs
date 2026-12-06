import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join, relative } from "node:path";

const root = fileURLToPath(new URL("../", import.meta.url));
const ignored = new Set(["node_modules", "dist", ".git", ".vercel", "package-lock.json"]);
const failures = [];
let checked = 0;
let largest = { path: "", lines: 0 };

async function walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (ignored.has(entry.name)) continue;
    const path = join(dir, entry.name);
    if (entry.isSymbolicLink()) {
      failures.push(`${relative(root, path)}: unexpected symlink`);
    } else if (entry.isDirectory()) {
      await walk(path);
    } else if (entry.isFile()) {
      const body = await readFile(path, "utf8");
      const lines = body ? body.split("\n").length - Number(body.endsWith("\n")) : 0;
      checked++;
      if (lines > largest.lines) largest = { path: relative(root, path), lines };
      if (lines > 500) failures.push(`${relative(root, path)}: ${lines} lines (limit 500)`);
    }
  }
}

await walk(root);
if (failures.length) {
  console.error(failures.join("\n"));
  process.exitCode = 1;
} else {
  console.log(`Checked ${checked} files; largest: ${largest.path} (${largest.lines} lines).`);
  console.log("Generated package-lock.json and build/dependency directories are excluded.");
}
