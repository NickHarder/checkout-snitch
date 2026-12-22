/**
 * Build the extension into `dist/`, the folder Chrome loads unpacked and the end-to-end test runs:
 * the manifest, the popup, the past receipts page and the service worker each bundled into one
 * classic script, the welcome and privacy pages with their stylesheet, and the icons' PNGs (`tools/make-icons.ts` draws them).
 *
 * Run: `node tools/build-extension.ts` (or `npm run build`).
 */
import { copyFileSync, cpSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";

import { rolldown } from "rolldown";

/** The repository's root, one folder above this tool. */
const REPOSITORY_ROOT = join(import.meta.dirname, "..");

/** Where the extension's source is. */
const SOURCE_FOLDER = join(REPOSITORY_ROOT, "src");

/** Where the built extension goes; it is rebuilt whole each time. */
const BUILT_EXTENSION_FOLDER = join(REPOSITORY_ROOT, "dist");

/** Bundle one entry of `src/` into one classic script in `dist/`. */
async function bundleScript(entryFileName: string, builtFileName: string): Promise<void> {
  const bundle = await rolldown({ input: join(SOURCE_FOLDER, entryFileName) });
  try {
    await bundle.write({
      file: join(BUILT_EXTENSION_FOLDER, builtFileName),
      format: "iife",
      minify: true,
    });
  } finally {
    await bundle.close();
  }
}

/** Write `dist/` from `src/`. */
async function main(): Promise<void> {
  rmSync(BUILT_EXTENSION_FOLDER, { recursive: true, force: true });
  mkdirSync(BUILT_EXTENSION_FOLDER, { recursive: true });
  for (const copiedFileName of [
    "manifest.json",
    "popup.html",
    "receipts.html",
    "welcome.html",
    "privacy.html",
    "page-style.css",
  ]) {
    copyFileSync(join(SOURCE_FOLDER, copiedFileName), join(BUILT_EXTENSION_FOLDER, copiedFileName));
  }
  await bundleScript("receipts.ts", "receipts.js");
  await bundleScript("popup.ts", "popup.js");
  await bundleScript("background.ts", "background.js");
  cpSync(join(SOURCE_FOLDER, "icons"), join(BUILT_EXTENSION_FOLDER, "icons"), {
    recursive: true,
    filter: (sourcePath) => !sourcePath.endsWith(".svg"),
  });
  console.log(`built the extension in ${BUILT_EXTENSION_FOLDER}`);
}

await main();
