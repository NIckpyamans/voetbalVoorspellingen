#!/usr/bin/env node

// Bewijst de unique-key-fix uit backfill-upcoming-h2h.js met een echte write in
// Neon. De H2H-run schreef 0 rijen, waardoor de upsert op
// (home_club_id, away_club_id, competition_id) nooit echt is uitgevoerd.
// Deze proef gebruikt dezelfde functie als de backfill en forceert alle paden:
//   1. een decoy-rij met dezelfde h2h_edge_id maar omgekeerde clubs (de botsing
//      die de oude insert liet klappen),
//   2. de insert nadat die decoy is opgeruimd,
//   3. de update op de natuurlijke sleutel.
// De proef kiest een vrij clubpaar zonder toekomstige fixture, zodat een
// gelijktijdige voorspelling de testrij nooit leest. De rij en het source_record
// worden in een finally altijd verwijderd.

import crypto from "crypto";
import fs from "fs";
import path from "path";
import { pathToFileURL } from "url";
import { getSql, loadLocalEnv } from "../shared/database.js";
import { writeJsonAtomic } from "../shared/data-publication.js";

const ROOT = process.cwd();
const OUTPUT_JSON = path.join(ROOT, "monitor", "h2h-upsert-selftest.json");

// De proef moet de echte upsert uitvoeren, niet een kopie van de SQL. De
// backfill exporteert die functie niet (die draait als script). We laden de
// bronbestand-tekst en importeren een tijdelijke kopie naast het origineel met
// een extra export erachter; zo blijven de relatieve imports werken en testen we
// exact de code die de run gebruikt. De kopie wordt direct weer verwijderd.
async function loadBackfillUpsert() {
  const sourcePath = path.join(ROOT, "scripts", "backfill-upcoming-h2h.js");
  const source = fs.readFileSync(sourcePath, "utf8");
  const guard = 'if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {';
  if (!source.includes(guard)) {
    throw new Error("kon de direct-execution guard in backfill-upcoming-h2h.js niet vinden");
  }
  // De guard vergelijkt import.meta.url met process.argv[1]; in de kopie is dat
  // nooit gelijk, dus main() start niet tijdens de import.
  const temporaryPath = path.join(path.dirname(sourcePath), `.h2h-upsert-selftest-${process.pid}-${Date.now()}.mjs`);
  fs.writeFileSync(temporaryPath, `${source}\nexport { upsertH2HEdge, edgeIds };\n`, { flag: "wx" });
  try {
    const loaded = await import(pathToFileURL(temporaryPath).href);
    if (typeof loaded.upsertH2HEdge !== "function" || typeof loaded.edgeIds !== "function") {
      throw new Error("backfill-upcoming-h2h.js exporteert de upsert niet");
    }
    return { upsertH2HEdge: loaded.upsertH2HEdge, edgeIds: loaded.edgeIds };
  } finally {
    fs.rmSync(temporaryPath, { force: true });
  }
}

function digest(value, size = 20) {
  return crypto.createHash("sha1").update(String(value || "")).digest("hex").slice(0, size);
}

function buildProfile(matchId, scores, contentTag) {
  const results = scores.map(([date, homeScore, awayScore]) => ({
    date,
    league: "H2H upsert selftest",
    homeTeam: "Selftest Home",
    awayTeam: "Selftest Away",
    homeScore,
    awayScore,
    source: "h2h-upsert-selftest",
  }));
  return {
    matchId,
    status: "available",
    source: "h2h-upsert-selftest",
    asOf: new Date().toISOString(),
    contentHash: digest(`${matchId}|${contentTag}`, 64),
    results,
  };
}

// Een clubpaar met afgeronde historie heeft na een H2H-rebuild vrijwel altijd al
// een rij, dus zo'n paar is geen betrouwbare proefbasis. We nemen daarom elk
// vrij paar uit een bestaande competitie (FK's blijven geldig) en eisen alleen
// dat er geen rij in beide orientaties bestaat en dat er geen toekomstige
// fixture van dat paar is; zo leest geen enkele voorspelling de testrij.
async function pickFixture(sql) {
  const rows = await sql.query(
    `with candidate_competition as (
       select competition_id from competitions order by competition_id limit 1
     ), candidate_clubs as (
       select club_id from clubs order by club_id limit 50
     )
     select comp.competition_id, a.club_id as home_club_id, b.club_id as away_club_id
     from candidate_competition comp
     join candidate_clubs a on true
     join candidate_clubs b on b.club_id > a.club_id
     where not exists (
         select 1 from h2h_edges e
         where e.competition_id is not distinct from comp.competition_id
           and ((e.home_club_id = a.club_id and e.away_club_id = b.club_id)
             or (e.home_club_id = b.club_id and e.away_club_id = a.club_id))
       )
       and not exists (
         select 1 from matches u
         where u.kickoff_at >= now()
           and ((u.home_club_id = a.club_id and u.away_club_id = b.club_id)
             or (u.home_club_id = b.club_id and u.away_club_id = a.club_id))
       )
     order by a.club_id, b.club_id
     limit 1`,
  );
  return rows[0] || null;
}

async function readEdgeRow(sql, clubA, clubB, competitionId) {
  const rows = await sql.query(
    `select h2h_edge_id, home_club_id, away_club_id, competition_id, played,
       jsonb_array_length(results) as results_len
     from h2h_edges
     where home_club_id = $1 and away_club_id = $2 and competition_id is not distinct from $3`,
    [clubA, clubB, competitionId],
  );
  return rows;
}

async function countNaturalKeyRows(sql, clubA, clubB, competitionId) {
  const rows = await sql.query(
    `select count(*)::int as rows
     from h2h_edges
     where ((home_club_id = $1 and away_club_id = $2) or (home_club_id = $2 and away_club_id = $1))
       and competition_id is not distinct from $3`,
    [clubA, clubB, competitionId],
  );
  return Number(rows[0]?.rows || 0);
}

async function main() {
  loadLocalEnv(ROOT);
  const sql = getSql();
  const steps = [];
  let databaseWrites = 0;
  const record = (name, ok, detail = {}) => steps.push({ name, ok, ...detail });
  const report = {
    generatedAt: new Date().toISOString(),
    schemaVersion: "h2h-upsert-selftest-v1",
    ok: false,
    databaseConfigured: Boolean(sql),
    steps,
  };

  if (!sql) {
    report.error = "database_not_configured";
    writeJsonAtomic(OUTPUT_JSON, report, { pretty: true });
    console.error("[h2h-upsert-selftest] DATABASE_URL ontbreekt; de unique-key-fix kan niet worden bewezen.");
    process.exitCode = 1;
    return;
  }

  const fixture = await pickFixture(sql);
  if (!fixture) {
    report.error = "no_eligible_fixture_pair";
    writeJsonAtomic(OUTPUT_JSON, report, { pretty: true });
    console.error("[h2h-upsert-selftest] geen vrij clubpaar zonder toekomstige fixture gevonden.");
    process.exitCode = 1;
    return;
  }

  const { upsertH2HEdge, edgeIds } = await loadBackfillUpsert();
  const competitionId = fixture.competition_id;
  const homeClubId = String(fixture.home_club_id);
  const awayClubId = String(fixture.away_club_id);
  const matchId = `h2h_selftest_${Date.now()}`;
  const match = {
    match_id: matchId,
    date_key: new Date().toISOString().slice(0, 10),
    kickoff_at: new Date().toISOString(),
    league: "H2H upsert selftest",
    competition_id: competitionId,
    home_team_name: "Selftest Home",
    away_team_name: "Selftest Away",
    home_club_id: homeClubId,
    away_club_id: awayClubId,
  };
  const { clubA, clubB, edgeId } = edgeIds(homeClubId, awayClubId, competitionId);
  const contentHashes = [];
  Object.assign(report, {
    fixture: { matchId, competitionId, homeClubId, awayClubId, clubA, clubB, edgeId },
  });

  try {
    const indexes = await sql.query(
      `select indexname, indexdef from pg_indexes
       where schemaname = current_schema() and tablename = 'h2h_edges'
         and indexdef ilike '%unique%'
         and indexdef ilike '%home_club_id%' and indexdef ilike '%away_club_id%'
         and indexdef ilike '%competition_id%'`,
    );
    record("unique_index_present", indexes.length > 0, { indexes: indexes.map((row) => row.indexname) });
    if (!indexes.length) throw new Error("unique index op (home_club_id, away_club_id, competition_id) ontbreekt");

    const existing = await countNaturalKeyRows(sql, clubA, clubB, competitionId);
    record("fixture_clean_before_write", existing === 0, { existingRows: existing });
    if (existing !== 0) throw new Error("gekozen clubpaar heeft al een h2h_edges-rij");

    // Decoy met dezelfde h2h_edge_id, andere natuurlijke sleutel: precies de
    // botsing waarvoor de delete-tak in de upsert bestaat.
    await sql.query(
      `insert into h2h_edges(h2h_edge_id, home_club_id, away_club_id, competition_id, played, results)
       values($1,$2,$3,$4,99,'[]'::jsonb)`,
      [edgeId, clubB, clubA, competitionId],
    );
    record("decoy_edge_id_row_inserted", true, { decoyHome: clubB, decoyAway: clubA });

    const firstProfile = buildProfile(matchId, [["2025-01-10", 2, 1], ["2025-02-14", 0, 0]], "insert");
    contentHashes.push(firstProfile.contentHash);
    await upsertH2HEdge(sql, match, firstProfile);
    databaseWrites += 1;
    const afterInsert = await readEdgeRow(sql, clubA, clubB, competitionId);
    // De decoy staat op de omgekeerde orientatie; tel daarom beide kanten. Bleef
    // de decoy staan, dan is dit 2 en is de delete-tak niet bewezen.
    const totalAfterInsert = await countNaturalKeyRows(sql, clubA, clubB, competitionId);
    const insertCorrect =
      afterInsert.length === 1 &&
      totalAfterInsert === 1 &&
      String(afterInsert[0].h2h_edge_id) === edgeId &&
      Number(afterInsert[0].played) === 2 &&
      Number(afterInsert[0].results_len) === 2;
    record("insert_path_after_decoy_conflict", insertCorrect, {
      rows: afterInsert.length,
      rowsAcrossBothOrientations: totalAfterInsert,
      played: afterInsert[0]?.played ?? null,
      resultsLength: afterInsert[0]?.results_len ?? null,
      decoyRemoved: totalAfterInsert === 1,
    });
    if (!insertCorrect) throw new Error("insert-pad na edge_id-conflict niet correct");

    const secondProfile = buildProfile(
      matchId,
      [["2025-01-10", 2, 1], ["2025-02-14", 0, 0], ["2025-03-01", 1, 3]],
      "update",
    );
    contentHashes.push(secondProfile.contentHash);
    await upsertH2HEdge(sql, match, secondProfile);
    databaseWrites += 1;
    const afterUpdate = await readEdgeRow(sql, clubA, clubB, competitionId);
    const totalAfterUpdate = await countNaturalKeyRows(sql, clubA, clubB, competitionId);
    const updateCorrect =
      afterUpdate.length === 1 &&
      totalAfterUpdate === 1 &&
      Number(afterUpdate[0].played) === 3 &&
      Number(afterUpdate[0].results_len) === 3;
    record("update_path_on_natural_key", updateCorrect, {
      rows: afterUpdate.length,
      rowsAcrossBothOrientations: totalAfterUpdate,
      played: afterUpdate[0]?.played ?? null,
      resultsLength: afterUpdate[0]?.results_len ?? null,
      uniqueViolation: false,
    });
    if (!updateCorrect) throw new Error("update-pad op de natuurlijke sleutel niet correct");

    report.databaseWrites = databaseWrites;
    report.ok = true;
  } catch (error) {
    report.error = error?.message || String(error);
  } finally {
    try {
      await sql.query(
        `delete from h2h_edges
         where h2h_edge_id = $1
            or (home_club_id = $2 and away_club_id = $3 and competition_id is not distinct from $4)
            or (home_club_id = $3 and away_club_id = $2 and competition_id is not distinct from $4)`,
        [edgeId, clubA, clubB, competitionId],
      );
      await sql.query(
        `delete from source_records
         where entity_type = 'h2h' and entity_key = $1 and content_hash = any($2::text[])`,
        [matchId, contentHashes],
      );
      const leftover = await countNaturalKeyRows(sql, clubA, clubB, competitionId);
      record("cleanup", leftover === 0, { remainingRows: leftover });
      if (leftover !== 0) report.ok = false;
    } catch (error) {
      record("cleanup", false, { error: error?.message || String(error) });
      report.ok = false;
    }
  }

  writeJsonAtomic(OUTPUT_JSON, report, { pretty: true });
  console.log(JSON.stringify(report, null, 2));
  if (!report.ok) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
