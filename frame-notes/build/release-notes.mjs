// Release notes for one version: its section of CHANGELOG.md plus how to get it.
//   node build/release-notes.mjs <version> [file to write]
// The GitHub workflow uses this when it publishes a release.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export function notesFor(changelog, version) {
  const lines = String(changelog).replace(/\r\n/g, "\n").split("\n");
  const start = lines.findIndex((l) => l.trim() === `## ${version}`);
  if (start < 0) throw new Error(`CHANGELOG.md has no "## ${version}" section. Write what changed first.`);
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => /^## /.test(l));
  const body = (end < 0 ? rest : rest.slice(0, end)).join("\n").trim();
  if (!body) throw new Error(`The "## ${version}" section of CHANGELOG.md is empty.`);
  return `${body}

**Have Frame Notes already?** Click **Update** at the top right of the app. Otherwise download \`Frame-Notes-Setup-${version}.exe\` below and double-click it. Windows may show "Windows protected your PC" because the installer isn't signed: click **More info**, then **Run anyway**.

Windows 10 or 11, 64-bit.
`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [version, out] = process.argv.slice(2);
  const here = path.dirname(fileURLToPath(import.meta.url));
  const notes = notesFor(fs.readFileSync(path.join(here, "..", "CHANGELOG.md"), "utf8"), version);
  if (out) fs.writeFileSync(out, notes, "utf8"); else process.stdout.write(notes);
}
