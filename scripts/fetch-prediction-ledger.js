#!/usr/bin/env node
// Haalt de recente prediction-snapshot-ledger uit R2 via streaming maandshards en
// schrijft een compacte gzip-JSON naar data/recovery/ledger-latest.json.gz. De
// monitor gebruikt alleen de snapshots die bij recente reviews horen en een klein
// deel van de snapshotvelden; de volledige ledger blijft zo buiten de heap.
// Faalt hard als R2 niet geconfigureerd is of de ledger leeg is.

import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { getR2Config } from "../shared/cloudflare-r2.js";
import { SNAPSHOT_LEDGER_MONTH_INDEX_R2_KEY, streamR2SnapshotLedger } from "../shared/predictionSnapshotLedger.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outFile = path.join(root, "data", "recovery", "ledger-latest.json.gz");

function monthWindowStart(dateKey) {
  const parsed = Date.parse(`${dateKey}T00:00:00Z`);
  if (!Number.isFinite(parsed)) return null;
  const shifted = new Date(parsed);
  shifted.setUTCDate(shifted.getUTCDate() - 2);
  return shifted.toISOString().slice(0, 7);
}

function compactMonitorSnapshot(snapshot) {
  const sourcePrediction = snapshot?.prediction && typeof snapshot.prediction === "object" ? snapshot.prediction : snapshot;
  const prediction = sourcePrediction ? {
    homeXG: sourcePrediction.homeXG,
    awayXG: sourcePrediction.awayXG,
    homeRestDays: sourcePrediction.homeRestDays,
    awayRestDays: sourcePrediction.awayRestDays,
    homeClubElo: sourcePrediction.homeClubElo,
    awayClubElo: sourcePrediction.awayClubElo,
    predHomeGoals: sourcePrediction.predHomeGoals,
    predAwayGoals: sourcePrediction.predAwayGoals,
    homeProb: sourcePrediction.homeProb,
    drawProb: sourcePrediction.drawProb,
    awayProb: sourcePrediction.awayProb,
    modelVersion: sourcePrediction.modelVersion,
  } : undefined;
  return {
    predictionId: snapshot.predictionId,
    matchId: snapshot.matchId,
    generatedAt: snapshot.generatedAt || null,
    cutoffAt: snapshot.cutoffAt || null,
    kickoff: snapshot.kickoff || null,
    date: snapshot.date || null,
    league: snapshot.league || null,
    homeTeam: snapshot.homeTeam || null,
    awayTeam: snapshot.awayTeam || null,
    status: snapshot.status || null,
    modelVersion: snapshot.modelVersion || null,
    probabilities: snapshot.probabilities || null,
    expectedScore: snapshot.expectedScore || null,
    oddsAtPrediction: snapshot.oddsAtPrediction || null,
    prediction,
  };
}

async function main() {
  const config = getR2Config();
  if (!config.configured) {
    throw new Error("R2 is niet geconfigureerd (CLOUDFLARE_R2_* ontbreekt); ledger niet opgehaald.");
  }

  const requestedDays = Number(process.env.MONITOR_WINDOW_DAYS || 30);
  const days = Number.isFinite(requestedDays) && requestedDays > 0 ? requestedDays : 30;
  const cutoff = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
  const postMatchReviews = {};
  const snapshotCandidates = new Map();
  let scannedSnapshots = 0;

  const r2 = await streamR2SnapshotLedger({
    config,
    sinceMonth: monthWindowStart(cutoff),
    onRecord: (field, key, record) => {
      if (field === "predictionSnapshots") {
        if (!record?.predictionId) return;
        scannedSnapshots += 1;
        const date = String(record.date || record.kickoff || "").slice(0, 10);
        if (date && date < cutoff) return;
        snapshotCandidates.set(String(record.predictionId), compactMonitorSnapshot(record));
        return;
      }
      if (field !== "postMatchReviews") return;
      if (!record) return;
      if (String(record?.date || "") < cutoff) return;
      postMatchReviews[key] = record;
    },
  });

  if (!r2.available) {
    throw new Error(`R2-ledger niet beschikbaar (key ${r2.key || SNAPSHOT_LEDGER_MONTH_INDEX_R2_KEY}, reden ${r2.error || "onbekend"})`);
  }
  const totalSnapshots = Number(r2.totalSnapshots || 0) || scannedSnapshots;
  if (totalSnapshots === 0) {
    throw new Error("R2-ledger is leeg (0 snapshots); weigeren om verder te gaan.");
  }
  console.log(`R2-bron: maandshards (${r2.months}/${r2.totalMonths ?? r2.months} recente maanden gestreamd; totaal ${totalSnapshots} snapshots), key ${r2.key}`);

  const wantedIds = new Set(Object.values(postMatchReviews).map((review) => review?.predictionId).filter(Boolean));
  const predictionSnapshots = {};
  for (const predictionId of wantedIds) {
    const snapshot = snapshotCandidates.get(String(predictionId));
    if (snapshot) predictionSnapshots[predictionId] = snapshot;
  }
  const reviews = Object.keys(postMatchReviews).length;

  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  const payload = zlib.gzipSync(
    Buffer.from(JSON.stringify({ generatedAt: new Date().toISOString(), window: { days, cutoff }, predictionSnapshots, postMatchReviews }), "utf8")
  );
  fs.writeFileSync(outFile, payload);
  console.log(`Ledger opgehaald: ${totalSnapshots} snapshots totaal; venster ${cutoff}+ bewaard: ${Object.keys(predictionSnapshots).length} snapshots, ${reviews} reviews -> data/recovery/ledger-latest.json.gz (${payload.length} bytes)`);
}

main().catch((error) => {
  console.error(error.message || error);
  process.exit(1);
});
