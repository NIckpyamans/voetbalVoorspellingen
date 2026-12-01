#!/usr/bin/env node

// Bewaart de leerartefacten buiten git: de volledige exports als immutable
// R2-objecten en een compact manifest in Neon (app_state_segments). De workflow
// had hiervoor alleen een echo-step, waardoor "opslag" nooit werd uitgevoerd.

import crypto from "crypto";
import fs from "fs";
import path from "path";
import { createGzip } from "zlib";
import { Writable } from "stream";
import { pipeline } from "stream/promises";
import { getSql, loadLocalEnv } from "../shared/database.js";
import { buildR2ObjectKey, getR2Config, putR2Object } from "../shared/cloudflare-r2.js";

const ROOT = process.cwd();
const REPORT_PATH = path.join(ROOT, "monitor", "learning-data-persistence.json");
const FILES = [
  "training/training-snapshot.json",
  "training/catboost-ready.json",
].filter((file) => fs.existsSync(path.join(ROOT, file)));

function sha256File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash("sha256");
    fs.createReadStream(filePath)
      .on("error", reject)
      .on("data", (chunk) => hash.update(chunk))
      .on("end", () => resolve(hash.digest("hex")));
  });
}

async function gzipFile(filePath) {
  const chunks = [];
  const sink = new Writable({
    write(chunk, encoding, done) {
      chunks.push(chunk);
      done();
    },
  });
  await pipeline(fs.createReadStream(filePath), createGzip({ level: 9 }), sink);
  return Buffer.concat(chunks);
}

async function main() {
  loadLocalEnv(ROOT);
  const generatedAt = new Date().toISOString();
  const r2Config = getR2Config();
  const sql = getSql();
  const uploads = [];

  for (const relativePath of FILES) {
    const absolutePath = path.join(ROOT, relativePath);
    const stat = fs.statSync(absolutePath);
    const hash = await sha256File(absolutePath);
    const compressed = await gzipFile(absolutePath);
    const baseName = path.basename(relativePath, ".json");
    const key = buildR2ObjectKey(r2Config, `training/active/${baseName}-${hash.slice(0, 16)}.json.gz`);
    const upload = r2Config.configured
      ? await putR2Object({
          config: r2Config,
          key,
          body: compressed,
          contentType: "application/json",
          metadata: {
            source: "footyai-learning",
            file: relativePath,
            sha256: hash,
            uncompressedBytes: String(stat.size),
          },
        }).catch((error) => ({ ok: false, error: error?.message || String(error) }))
      : { ok: false, skipped: true, reason: "r2_not_configured" };
    uploads.push({
      file: relativePath,
      modifiedAt: stat.mtime.toISOString(),
      bytes: stat.size,
      compressedBytes: compressed.length,
      sha256: hash,
      objectKey: key,
      configured: r2Config.configured,
      ok: Boolean(upload?.ok),
      skipped: Boolean(upload?.skipped),
      error: upload?.error || upload?.reason || null,
    });
  }

  const summary = {
    generatedAt,
    files: uploads.map(({ file, modifiedAt, bytes, compressedBytes, sha256, objectKey, ok }) => ({
      file, modifiedAt, bytes, compressedBytes, sha256, objectKey, uploaded: ok,
    })),
  };

  let neon = { configured: Boolean(sql), written: false, error: null };
  if (sql) {
    try {
      const payload = JSON.stringify(summary);
      await sql.query(
        `insert into app_state_segments(segment_group, segment_key, payload, payload_bytes, updated_at)
         values('root','learningDataManifest',$1::jsonb,$2,now())
         on conflict(segment_group, segment_key) do update set
           payload = excluded.payload,
           payload_bytes = excluded.payload_bytes,
           updated_at = now()`,
        [payload, Buffer.byteLength(payload, "utf8")]
      );
      neon.written = true;
    } catch (error) {
      neon.error = error?.message || String(error);
    }
  }

  let manifestUpload = null;
  if (r2Config.configured) {
    manifestUpload = await putR2Object({
      config: r2Config,
      key: buildR2ObjectKey(r2Config, "training/active/manifest.json"),
      body: `${JSON.stringify(summary, null, 2)}\n`,
      contentType: "application/json",
      metadata: { source: "footyai-learning", files: String(uploads.length) },
    }).catch((error) => ({ ok: false, error: error?.message || String(error) }));
  }

  // Zonder leerartefact is er niets om te bewaren; een leeg Neon-manifest mag
  // deze stap niet als geslaagd laten doorgaan.
  const persisted = FILES.length > 0 && (uploads.some((upload) => upload.ok) || neon.written);
  const configuredFailures =
    uploads.filter((upload) => upload.configured && !upload.ok).length +
    (neon.configured && !neon.written ? 1 : 0) +
    (r2Config.configured && !manifestUpload?.ok ? 1 : 0);
  const report = {
    ok: persisted && configuredFailures === 0,
    generatedAt,
    r2Configured: r2Config.configured,
    neon,
    uploads,
    manifest: manifestUpload
      ? { ok: Boolean(manifestUpload.ok), key: buildR2ObjectKey(r2Config, "training/active/manifest.json"), error: manifestUpload.error || manifestUpload.reason || null }
      : { ok: false, skipped: true, reason: "r2_not_configured" },
    persisted,
    configuredFailures,
  };

  fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true });
  fs.writeFileSync(REPORT_PATH, `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify(report, null, 2));
  if (!report.ok) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error?.stack || error);
  process.exit(1);
});
