/**
 * Zip the built extension for the Chrome Web Store: `checkout-snitch-<version>.zip` in the repository's
 * root, from `dist/` (run `npm run package`, which builds first).
 */
import { execFileSync } from "node:child_process";
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

/** The repository's root, one folder above this tool. */
const REPOSITORY_ROOT = join(import.meta.dirname, "..");

/** The built extension. */
const BUILT_EXTENSION_FOLDER = join(REPOSITORY_ROOT, "dist");

const manifest = JSON.parse(
  readFileSync(join(BUILT_EXTENSION_FOLDER, "manifest.json"), "utf8"),
) as { version: string };
const zipPath = join(REPOSITORY_ROOT, `checkout-snitch-${manifest.version}.zip`);
rmSync(zipPath, { force: true });
execFileSync("zip", ["-r", "-X", zipPath, "."], { cwd: BUILT_EXTENSION_FOLDER, stdio: "inherit" });
console.log(`packaged ${zipPath}`);
