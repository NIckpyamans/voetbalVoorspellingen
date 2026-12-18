#!/usr/bin/env node

import fs from "fs";
import path from "path";

const ROOT = process.cwd();
const OUTPUT = path.join(ROOT, "monitor", "snapshot-db-context.json");
const trainingPath = path.join(ROOT, "training", "training-snapshot.json");
const training = fs.existsSync(trainingPath) ? JSON.parse(fs.readFileSync(trainingPath, "utf8")) : { rows: [] };
const rows = (Array.isArray(training?.rows) ? training.rows : []).filter((row) => row?.snapshotBacked);
const withContext = rows.filter((row) => row?.dbFeatureContext && Object.keys(row.dbFeatureContext).length > 0);
const summary = {
  snapshots: rows.length,
  snapshots_with_db_context: withContext.length,
  snapshots_with_db_sources: withContext.filter((row) => Array.isArray(row.dbFeatureContext?.featureSources) && row.dbFeatureContext.featureSources.length > 0).length,
  latest_snapshot_at: rows.map((row) => row.generatedAt).filter(Boolean).sort().at(-1) || null,
};
const total = Math.max(Number(summary.snapshots || 0), 1);
const report = {
  generatedAt: new Date().toISOString(),
  source: "immutable_training_r2_only",
  database: { configured: false, available: false, error: null },
  snapshots: Number(summary.snapshots || 0),
  snapshotsWithDbContext: Number(summary.snapshots_with_db_context || 0),
  snapshotsWithDbSources: Number(summary.snapshots_with_db_sources || 0),
  dbContextCoverage: Number((Number(summary.snapshots_with_db_context || 0) / total).toFixed(3)),
  dbSourceCoverage: Number((Number(summary.snapshots_with_db_sources || 0) / total).toFixed(3)),
  latestSnapshotAt: summary.latest_snapshot_at || null,
  recommendation: "Databasecontext is al in de immutable R2-ledger opgenomen; analyse leest geen Neon meer.",
};
fs.mkdirSync(path.dirname(OUTPUT), { recursive: true });
fs.writeFileSync(OUTPUT, JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify(report, null, 2));
