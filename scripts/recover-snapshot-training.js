#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { randomUUID } from "node:crypto";
import {
  SNAPSHOT_LEDGER_LOCAL_FILE,
  streamLocalSnapshotLedger,
  streamR2SnapshotLedger,
} from "../shared/predictionSnapshotLedger.js";
import { encodeStreamingLedger, parseStreamingLedger } from "../shared/streamingLedger.js";
import { mergeTrainingSnapshots } from "./worker/training-snapshot.js";
import {
  buildLocalRecoveryLedger,
  compactRecoveryEvaluation,
  compactRecoveryReview,
  compactRecoverySnapshot,
  recoverTrainingRows,
  serializeBoundedRecoveryLedger,
} from "./worker/training-recovery.js";

const MAX_LOCAL_RECOVERY_BYTES = Number(process.env.MAX_LOCAL_RECOVERY_BYTES || 64 * 1024 * 1024);

function writeAtomic(filePath, contents) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const temporaryPath = `${filePath}.${process.pid}.${randomUUID()}.tmp`;
  try {
    fs.writeFileSync(temporaryPath, contents, { flag: "wx" });
    fs.renameSync(temporaryPath, filePath);
  } catch (error) {
    try { fs.rmSync(temporaryPath, { force: true }); } catch {}
    throw error;
  }
}

const ROOT = process.cwd();
const SERVER_DATA_FILE = path.join(ROOT, "server_data.json");
const TRAINING_FILE = path.join(ROOT, "training", "training-snapshot.json");

function readJson(filePath, fallback) {
  if (!fs.existsSync(filePath)) return fallback;
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function newerRecord(left, right) {
  if (!left) return right;
  if (!right) return left;
  const leftTime = Date.parse(left.evaluatedAt || left.createdAt || left.generatedAt || "") || 0;
  const rightTime = Date.parse(right.evaluatedAt || right.createdAt || right.generatedAt || "") || 0;
  return rightTime >= leftTime ? right : left;
}

// Eén compacte accumulator voor alle bronnen. De volledige ledger (met
// inputSnapshot/prediction-payloads) komt hier nooit in: per record bewaren we
// alleen wat training, review en evaluatie nodig hebben.
function createRecordAccumulator() {
  const accumulated = {
    predictionSnapshots: {},
    postMatchReviews: {},
    evaluations: {},
  };
  const ingest = (field, key, record) => {
    if (!key || !record) return;
    if (field === "predictionSnapshots") {
      if (accumulated.predictionSnapshots[key]) return;
      const compact = compactRecoverySnapshot(record);
      if (compact) accumulated.predictionSnapshots[key] = compact;
      return;
    }
    if (field === "postMatchReviews") {
      accumulated.postMatchReviews[key] = newerRecord(accumulated.postMatchReviews[key], compactRecoveryReview(record));
      return;
    }
    if (field === "evaluations" || field === "predictionEvaluations") {
      accumulated.evaluations[key] = newerRecord(accumulated.evaluations[key], compactRecoveryEvaluation(record));
    }
  };
  return { accumulated, ingest };
}

async function main() {
  const { accumulated, ingest } = createRecordAccumulator();

  // R2 is de canonieke, immutable bron. Maandshards worden één voor één
  // gestreamd en daarna vrijgegeven.
  const r2 = await streamR2SnapshotLedger({ onRecord: ingest });
  const local = await streamLocalSnapshotLedger(ROOT, { onRecord: ingest });

  // Legacy server_data.json kan nog records bevatten die niet in R2 staan. Ook
  // dit bestand gaat via de stream-parser, niet via JSON.parse van het geheel.
  let serverDataRecords = 0;
  let serverDataError = null;
  if (fs.existsSync(SERVER_DATA_FILE)) {
    try {
      await parseStreamingLedger(fs.createReadStream(SERVER_DATA_FILE), null, {
        collect: false,
        dictionaries: ["predictionSnapshots", "postMatchReviews", "evaluations", "predictionEvaluations"],
        onRecord: (field, key, record) => {
          serverDataRecords += 1;
          ingest(field, key, record);
        },
      });
    } catch (error) {
      serverDataError = error?.message || String(error);
    }
  }

  const ledger = buildLocalRecoveryLedger(accumulated);
  const encodedLedger = await encodeStreamingLedger(ledger, {
    maxBytes: MAX_LOCAL_RECOVERY_BYTES,
    label: "Local snapshot recovery projection",
  });
  const ledgerPath = path.resolve(ROOT, SNAPSHOT_LEDGER_LOCAL_FILE);

  const previousTraining = readJson(TRAINING_FILE, { rows: [] });
  const recoveredRows = recoverTrainingRows(ledger);
  const training = mergeTrainingSnapshots(previousTraining, {
    generatedAt: new Date().toISOString(),
    reviewCount: Object.keys(ledger.postMatchReviews).length,
    rows: recoveredRows,
    source: "immutable-r2-ledger-recovery",
  });
  const serializedTraining = serializeBoundedRecoveryLedger(training, {
    maxBytes: MAX_LOCAL_RECOVERY_BYTES,
    label: "Recovered training snapshot",
  });
  const trainingChecksum = crypto.createHash("sha256").update(serializedTraining).digest("hex");
  writeAtomic(ledgerPath, encodedLedger.body);
  writeAtomic(TRAINING_FILE, `${serializedTraining}\n`);

  console.log(JSON.stringify({
    ledgerPath,
    snapshots: Object.keys(ledger.predictionSnapshots).length,
    compactRecords: Object.keys(accumulated.predictionSnapshots).length,
    reviews: Object.keys(ledger.postMatchReviews).length,
    evaluations: Object.keys(ledger.evaluations).length,
    localRecoveryLedgerBytes: encodedLedger.body.length,
    localRecoveryLedgerSha256: encodedLedger.sha256,
    recoveredRows: recoveredRows.length,
    recoveredFromReviews: recoveredRows.filter((row) => row.recoverySource === "post_match_review").length,
    recoveredFromEvaluations: recoveredRows.filter((row) => row.recoverySource === "immutable_evaluation").length,
    trainingRows: training.rows.length,
    snapshotBackedRows: training.rows.filter((row) => row.snapshotBacked).length,
    outputBytes: Buffer.byteLength(serializedTraining),
    trainingChecksumSha256: trainingChecksum,
    sources: {
      r2Available: r2.available,
      r2Months: r2.months,
      r2Records: r2.records,
      r2Error: r2.error || null,
      localAvailable: local.available,
      localRecords: local.records,
      localError: local.error || null,
      serverDataRecords,
      serverDataError,
    },
  }, null, 2));
}

main().catch((error) => {
  console.error(error?.stack || error);
  process.exit(1);
});
