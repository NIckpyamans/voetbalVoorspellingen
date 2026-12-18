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
  .replace(/replaceOnce\("scripts\/recalibrate-underperforming-models\.js",[^\n]*app_state_segments te zetten[\s\S]*?\);\n/, "")
);
fix("scripts/tmp-apply-neon-reduction-1b.mjs", (text) => text
  .replace(/replaceOnce\("scripts\/audit-prediction-sources\.js",[\s\S]*?\);\r?\n/, "")
  .replace("const predictionPayload = snapshot.prediction || {}\n", "const predictionPayload = snapshot.prediction || {};\n")
);
fix("scripts/recalibrate-underperforming-models.js", (text) => text.replace(
  '? "Run met --apply-live om accepted profielen in app_state_segments te zetten."',
  '? "Run met --apply-live om accepted profielen naar R2 (model/calibration/active.json) te publiceren."'
));

console.log("[patch] syntax preflight applied");
