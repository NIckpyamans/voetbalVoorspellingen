#!/usr/bin/env node
import fs from "node:fs";

function fix(file, fn) {
  const raw = fs.readFileSync(file, "utf8");
  const crlf = raw.includes("\r\n");
  const next = fn(raw.replace(/\r\n/g, "\n"));
  fs.writeFileSync(file, crlf ? next.replace(/\n/g, "\r\n") : next);
}

fix("scripts/tmp-apply-neon-reduction-2.mjs", (text) => text
  .replace(/(scripts\/[A-Za-z0-9-]+)\.\r?\njs/g, "$1.js")
  .replace(/from\r?\n"\.\.\/shared\/database\.js"/g, 'from "../shared/database.js"')
);

console.log("[patch] syntax preflight applied");
