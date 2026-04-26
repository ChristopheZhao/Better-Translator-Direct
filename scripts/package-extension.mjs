import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { copyFile, mkdir, readFile, rm, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const extensionRoot = path.join(repoRoot, "extension");
const distRoot = path.join(repoRoot, "dist");
const packageDir = path.join(distRoot, "chrome-extension");
const manifestPath = path.join(extensionRoot, "manifest.json");
const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
const zipPath = path.join(distRoot, `better-translator-direct-${manifest.version}.zip`);

const packageEntries = ["manifest.json", "icons", "src"];
const ignoredNames = new Set([".DS_Store"]);

async function copyEntry(source, target) {
  if (ignoredNames.has(path.basename(source))) {
    return;
  }

  const info = await stat(source);
  if (info.isDirectory()) {
    await mkdir(target, { recursive: true });
    const { readdir } = await import("node:fs/promises");
    for (const name of await readdir(source)) {
      await copyEntry(path.join(source, name), path.join(target, name));
    }
    return;
  }

  if (info.isFile()) {
    await mkdir(path.dirname(target), { recursive: true });
    await copyFile(source, target);
  }
}

await rm(packageDir, { recursive: true, force: true });
await rm(zipPath, { force: true });
await mkdir(packageDir, { recursive: true });

for (const entry of packageEntries) {
  await copyEntry(path.join(extensionRoot, entry), path.join(packageDir, entry));
}

if (!existsSync(path.join(packageDir, "manifest.json"))) {
  throw new Error("Packaged extension is missing manifest.json");
}

const zipResult = spawnSync("zip", ["-qr", zipPath, "."], {
  cwd: packageDir,
  stdio: "inherit"
});

if (zipResult.error || zipResult.status !== 0) {
  console.warn("Packaged folder created, but zip generation failed. Zip it manually from dist/chrome-extension if needed.");
} else {
  console.log(`Created ${path.relative(repoRoot, zipPath)}`);
}

console.log(`Created ${path.relative(repoRoot, packageDir)}`);
