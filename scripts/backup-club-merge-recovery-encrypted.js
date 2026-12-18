#!/usr/bin/env node
import crypto from "crypto";
import { getSql, loadLocalEnv } from "../shared/database.js";
import { buildR2ObjectKey, getR2Config, putR2Object } from "../shared/cloudflare-r2.js";

loadLocalEnv(process.cwd());
const sql = getSql();
if (!sql) process.exit(2);
const secret = process.env.CLUB_MERGE_BACKUP_KEY;
if (!secret || secret.length < 32) throw new Error("CLUB_MERGE_BACKUP_KEY must contain at least 32 characters");
const audits = await sql.query("select club_merge_audit_id, canonical_club_id, merged_club_ids, canonical_snapshot, merged_club_snapshots, reference_counts, reference_snapshot, merge_reason, merge_status, merged_at, rollback_status, rollback_reason, rolled_back_at from club_merge_audit order by club_merge_audit_id limit 500");
const clubs = await sql.query("select club_id, name, country_id, country_name, stadium, venue_id, founded_year, provider_ids, history, created_at, updated_at from clubs order by club_id limit 5000");
const aliases = await sql.query("select alias_id, club_id, alias, normalized_alias, source, created_at from club_aliases order by club_id, normalized_alias limit 20000");
const payload = Buffer.from(JSON.stringify({ generatedAt: new Date().toISOString(), audits, clubs, aliases }));
const key = crypto.createHash("sha256").update(secret).digest();
const iv = crypto.randomBytes(12);
const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
const ciphertext = Buffer.concat([cipher.update(payload), cipher.final()]);
const authTag = cipher.getAuthTag();
const backupId = "club_merge_" + new Date().toISOString().replace(/[^0-9]/g, "").slice(0, 14);
const config = getR2Config();
if (!config.configured) throw new Error("Cloudflare R2 is niet geconfigureerd; versleutelde backup wordt niet in Neon opgeslagen.");
const r2Key = buildR2ObjectKey(config, "backups/encrypted/" + backupId + ".bin");
const ciphertextSha256 = crypto.createHash("sha256").update(ciphertext).digest("hex");
const upload = await putR2Object({ config, key: r2Key, body: ciphertext, contentType: "application/octet-stream", metadata: { backupId, algorithm: "aes-256-gcm", ciphertextSha256 } });
if (!upload?.ok) throw new Error("R2 upload van versleutelde backup mislukt: " + (upload?.reason || "unknown"));
const reference = "r2://" + r2Key;
await sql.query(
  "insert into encrypted_database_backups(backup_id,backup_type,algorithm,key_reference,iv,auth_tag,ciphertext,record_count,metadata) values($1,'club_merge_recovery','aes-256-gcm','CLUB_MERGE_BACKUP_KEY',$2,$3,$4,$5,$6::jsonb) on conflict(backup_id) do nothing",
  [backupId, iv.toString("base64"), authTag.toString("base64"), reference, audits.length + clubs.length + aliases.length, JSON.stringify({ formatVersion: 3, plaintextStored: false, r2Key, ciphertextSha256, ciphertextBytes: ciphertext.length, auditRows: audits.length, clubRows: clubs.length, aliasRows: aliases.length })]
);
console.log(JSON.stringify({ backupId, records: audits.length + clubs.length + aliases.length, audits: audits.length, clubs: clubs.length, aliases: aliases.length, algorithm: "aes-256-gcm", plaintextStored: false, r2Key, ciphertextSha256 }, null, 2));
