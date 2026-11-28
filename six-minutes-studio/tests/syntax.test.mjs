// Every module must at least parse: app.js needs a browser so no other test loads it, and a parse error
// there (a duplicate name, say) stops Studio at the Films page.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const js = fileURLToPath(new URL("../js/", import.meta.url));
const files = readdirSync(js, { recursive: true }).filter((f) => String(f).endsWith(".js")).map((f) => join(js, String(f)));

test("every Studio module parses", () => {
  assert.ok(files.some((f) => f.endsWith("app.js")));
  for (const f of files) {
    try { execFileSync(process.execPath, ["--check", f], { stdio: "pipe" }); }
    catch (e) { assert.fail(`${f} doesn't parse:\n${String(e.stderr)}`); }
  }
});
