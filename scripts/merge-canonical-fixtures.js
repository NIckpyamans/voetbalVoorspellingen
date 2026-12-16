#!/usr/bin/env node

import crypto from "crypto";
import { getSql, loadLocalEnv } from "../shared/database.js";

loadLocalEnv(process.cwd());
const sql = getSql();
if (!sql) process.exit(2);

const slug = (value) => String(value || "").toLowerCase().normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/[\s_]+/g, "-");
const keyFor = (row) => `${row.date_key}|${row.home_club_id || `name-${slug(row.home_team_name)}`}|${row.away_club_id || `name-${slug(row.away_team_name)}`}`;
const idFor = (row) => `fixture_${crypto.createHash("sha1").update(keyFor(row)).digest("hex").slice(0, 24)}`;
const quality = (row) => Number(Boolean(row.home_club_id)) * 8 + Number(Boolean(row.away_club_id)) * 8
  + Number(Boolean(row.competition_id)) * 6 + Number(Boolean(row.season_id)) * 4
  + Number(Boolean(row.has_result)) * 10 + Number(Boolean(row.has_stats)) * 6 + Number(row.odds_count || 0);

const SCAN_BATCH_SIZE = 2000;
const WRITE_BATCH_SIZE = 500;

function chunks(items, size) {
  const batches = [];
  for (let index = 0; index < items.length; index += size) {
    batches.push(items.slice(index, index + size));
  }
  return batches;
}

function kickoffText(value) {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : String(value);
}

// Identity fields only: payload JSON can exceed Neon's 64 MB response limit.
// Scan before mutating IDs so keyset pagination cannot skip a moved record.
// Quality fields are loaded later, only for groups that actually contain duplicates.
const rows = [];
let cursor = "";
while (true) {
  const batch = await sql.query(`
    select m.match_id, m.date_key, m.home_club_id, m.away_club_id,
      m.home_team_name, m.away_team_name, m.canonical_fixture_id,
      m.source_match_id, m.data_source, m.league
    from matches m where m.date_key is not null and m.match_id > $1
    order by m.match_id limit $2
  `, [cursor, SCAN_BATCH_SIZE]);
  if (!batch.length) break;
  rows.push(...batch);
  cursor = batch[batch.length - 1].match_id;
}

const groups = new Map();
for (const row of rows) {
  const id = idFor(row);
  const group = groups.get(id);
  if (group) group.push(row);
  else groups.set(id, [row]);
}

const duplicateGroups = [...groups.entries()].filter(([, group]) => group.length > 1);
const singleGroups = [...groups.entries()].filter(([canonicalFixtureId, group]) =>
  group.length === 1 && group[0].canonical_fixture_id !== canonicalFixtureId);

// Release stale IDs first so identity resolution cannot create transient unique-key collisions.
const releasedMatchIds = [...new Set([
  ...rows.filter((row) => row.canonical_fixture_id && row.canonical_fixture_id !== idFor(row)).map((row) => row.match_id),
  ...duplicateGroups.flatMap(([, group]) => group.map((row) => row.match_id)),
])];
for (const batch of chunks(releasedMatchIds, WRITE_BATCH_SIZE)) {
  await sql.query("update matches set canonical_fixture_id=null,updated_at=now() where match_id=any($1::text[])", [batch]);
}

function aliasValues(canonicalFixtureId, targetMatchId, row) {
  const sourceId = String(row.source_match_id || row.match_id);
  const provider = String(row.data_source || "unknown");
  return {
    aliasId: `alias_${crypto.createHash("sha1").update(`${provider}|${sourceId}`).digest("hex").slice(0, 24)}`,
    canonicalFixtureId,
    targetMatchId,
    sourceId,
    provider,
    conflictKey: `${provider}|${sourceId}`,
    payload: JSON.stringify({ originalMatchId: row.match_id, dateKey: row.date_key, league: row.league }),
  };
}

async function upsertFixtureAliases(entries) {
  for (const batch of chunks(entries, WRITE_BATCH_SIZE)) {
    const deduped = new Map();
    for (const entry of batch) deduped.set(entry.conflictKey, entry);
    const values = [...deduped.values()];
    await sql.query(`
      insert into fixture_source_aliases (
        fixture_source_alias_id, canonical_fixture_id, canonical_match_id, source_match_id, provider, source_payload
      )
      select v.alias_id, v.canonical_fixture_id, v.canonical_match_id, v.source_match_id, v.provider, v.source_payload::jsonb
      from unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[])
        as v(alias_id, canonical_fixture_id, canonical_match_id, source_match_id, provider, source_payload)
      on conflict (provider, source_match_id) do update set
        canonical_fixture_id=excluded.canonical_fixture_id,
        canonical_match_id=excluded.canonical_match_id,
        source_payload=excluded.source_payload,
        updated_at=now()
    `, [
      values.map((entry) => entry.aliasId),
      values.map((entry) => entry.canonicalFixtureId),
      values.map((entry) => entry.targetMatchId),
      values.map((entry) => entry.sourceId),
      values.map((entry) => entry.provider),
      values.map((entry) => entry.payload),
    ]);
  }
}

for (const batch of chunks(singleGroups, WRITE_BATCH_SIZE)) {
  await sql.query(`
    update matches m
    set canonical_fixture_id = v.canonical_fixture_id, updated_at = now()
    from unnest($1::text[], $2::text[]) as v(match_id, canonical_fixture_id)
    where m.match_id = v.match_id
      and m.canonical_fixture_id is distinct from v.canonical_fixture_id
  `, [
    batch.map(([, [row]]) => row.match_id),
    batch.map(([canonicalFixtureId]) => canonicalFixtureId),
  ]);
}
await upsertFixtureAliases(singleGroups.map(([canonicalFixtureId, [row]]) => aliasValues(canonicalFixtureId, row.match_id, row)));

let mergedFixtures = 0;
let removedMatches = 0;

if (duplicateGroups.length) {
  const duplicateRows = duplicateGroups.flatMap(([, group]) => group);
  const qualityById = new Map();
  for (const batch of chunks(duplicateRows.map((row) => row.match_id), 1000)) {
    const selected = await sql.query(`
      select m.match_id, m.competition_id, m.season_id,
        exists(select 1 from match_results mr where mr.match_id=m.match_id) as has_result,
        exists(select 1 from match_stats ms where ms.match_id=m.match_id) as has_stats,
        (select count(*)::int from historical_odds_snapshots hos where hos.match_id=m.match_id) as odds_count
      from matches m where m.match_id = any($1::text[])
    `, [batch]);
    for (const row of selected) qualityById.set(row.match_id, row);
  }
  for (const row of duplicateRows) {
    const extra = qualityById.get(row.match_id) || {};
    row.competition_id = extra.competition_id || null;
    row.season_id = extra.season_id || null;
    row.has_result = extra.has_result || false;
    row.has_stats = extra.has_stats || false;
    row.odds_count = Number(extra.odds_count || 0);
  }

  const groupMeta = [];
  for (const [canonicalFixtureId, group] of duplicateGroups) {
    group.sort((a, b) => quality(b) - quality(a) || String(a.match_id).localeCompare(String(b.match_id)));
    const target = group[0];
    groupMeta.push({
      canonicalFixtureId,
      target,
      duplicates: group.slice(1),
    });
  }

  const kickoffById = new Map();
  for (const batch of chunks(groupMeta.map((meta) => meta.target.match_id), 1000)) {
    const selected = await sql.query("select match_id, kickoff_at from matches where match_id = any($1::text[])", [batch]);
    for (const row of selected) kickoffById.set(row.match_id, row.kickoff_at || null);
  }

  for (const batch of chunks(groupMeta, WRITE_BATCH_SIZE)) {
    await sql.query(`
      update matches m
      set canonical_fixture_id = v.canonical_fixture_id, updated_at = now()
      from unnest($1::text[], $2::text[]) as v(match_id, canonical_fixture_id)
      where m.match_id = v.match_id
    `, [
      batch.map((meta) => meta.target.match_id),
      batch.map((meta) => meta.canonicalFixtureId),
    ]);
  }

  const groupAliasEntries = [];
  for (const meta of groupMeta) {
    for (const row of [meta.target, ...meta.duplicates]) {
      groupAliasEntries.push(aliasValues(meta.canonicalFixtureId, meta.target.match_id, row));
    }
  }
  await upsertFixtureAliases(groupAliasEntries);

  const duplicateMappings = [];
  for (const meta of groupMeta) {
    const targetKickoff = kickoffText(kickoffById.get(meta.target.match_id));
    for (const row of meta.duplicates) {
      duplicateMappings.push({
        oldMatchId: row.match_id,
        targetMatchId: meta.target.match_id,
        canonicalFixtureId: meta.canonicalFixtureId,
        targetKickoff,
      });
    }
  }

  for (const batch of chunks(duplicateMappings, WRITE_BATCH_SIZE)) {
    const oldIds = batch.map((entry) => entry.oldMatchId);
    const targetIds = batch.map((entry) => entry.targetMatchId);
    // Historische odds moeten de trigger halen zodra match_id naar de target
    // verschuift. Rijen die volgens de target-kickoff niet aantoonbaar vóór
    // aftrap beschikbaar waren, worden daarom eerst op false gezet.
    await sql.query(`
      update historical_odds_snapshots h
      set match_id = v.target_match_id,
          available_before_kickoff = case
            when h.available_before_kickoff and (
              h.odds_role is distinct from 'prematch'
              or h.captured_at is null
              or nullif(v.target_kickoff, '')::timestamptz is null
              or h.captured_at >= nullif(v.target_kickoff, '')::timestamptz
            ) then false
            else h.available_before_kickoff
          end
      from unnest($1::text[], $2::text[], $3::text[]) as v(old_match_id, target_match_id, target_kickoff)
      where h.match_id = v.old_match_id
    `, [oldIds, targetIds, batch.map((entry) => entry.targetKickoff || "")]);
  }

  for (const batch of chunks(duplicateMappings, WRITE_BATCH_SIZE)) {
    const oldIds = batch.map((entry) => entry.oldMatchId);
    const targetIds = batch.map((entry) => entry.targetMatchId);
    await sql.query(`
      with mapping(old_match_id, target_match_id) as (
        select * from unnest($1::text[], $2::text[])
      ), picked as (
        select distinct on (mp.target_match_id)
          mp.target_match_id, ms.halftime_home_goals, ms.halftime_away_goals, ms.home_xg, ms.away_xg,
          ms.home_shots, ms.away_shots, ms.home_shots_on_target, ms.away_shots_on_target,
          ms.home_corners, ms.away_corners, ms.home_yellow_cards, ms.away_yellow_cards,
          ms.home_red_cards, ms.away_red_cards, ms.home_possession, ms.away_possession,
          ms.stats_source, ms.source_record_id
        from match_stats ms
        join mapping mp on mp.old_match_id = ms.match_id
        order by mp.target_match_id, ms.updated_at desc
      )
      insert into match_stats (match_id, halftime_home_goals, halftime_away_goals, home_xg, away_xg, home_shots, away_shots,
        home_shots_on_target, away_shots_on_target, home_corners, away_corners, home_yellow_cards, away_yellow_cards,
        home_red_cards, away_red_cards, home_possession, away_possession, stats_source, source_record_id)
      select target_match_id, halftime_home_goals, halftime_away_goals, home_xg, away_xg, home_shots, away_shots,
        home_shots_on_target, away_shots_on_target, home_corners, away_corners, home_yellow_cards, away_yellow_cards,
        home_red_cards, away_red_cards, home_possession, away_possession, stats_source, source_record_id
      from picked
      on conflict (match_id) do nothing
    `, [oldIds, targetIds]);
    await sql.query("delete from match_stats where match_id=any($1::text[])", [oldIds]);
  }

  for (const batch of chunks(duplicateMappings, WRITE_BATCH_SIZE)) {
    const oldIds = batch.map((entry) => entry.oldMatchId);
    const targetIds = batch.map((entry) => entry.targetMatchId);
    await sql.query(`
      with mapping(old_match_id, target_match_id) as (
        select * from unnest($1::text[], $2::text[])
      ), kept as (
        select distinct on (mp.target_match_id, d.side) d.team_match_stats_id
        from team_match_stats d
        join mapping mp on mp.old_match_id = d.match_id
        where not exists (
          select 1 from team_match_stats t
          where t.match_id = mp.target_match_id and t.side = d.side
        )
        order by mp.target_match_id, d.side, d.updated_at desc nulls last
      )
      delete from team_match_stats d
      where d.match_id = any($1::text[])
        and not exists (select 1 from kept k where k.team_match_stats_id = d.team_match_stats_id)
    `, [oldIds, targetIds]);
    await sql.query(`
      update team_match_stats t
      set match_id = mp.target_match_id
      from (select * from unnest($1::text[], $2::text[]) as mapping(old_match_id, target_match_id)) mp
      where t.match_id = mp.old_match_id
    `, [oldIds, targetIds]);
  }

  for (const batch of chunks(duplicateMappings, WRITE_BATCH_SIZE)) {
    const oldIds = batch.map((entry) => entry.oldMatchId);
    const targetIds = batch.map((entry) => entry.targetMatchId);
    await sql.query(`
      with mapping(old_match_id, target_match_id) as (
        select * from unnest($1::text[], $2::text[])
      ), picked as (
        select distinct on (mp.target_match_id)
          mp.target_match_id, mr.final_home_goals, mr.final_away_goals, mr.actual_outcome, mr.result_source, mr.settled_at
        from match_results mr
        join mapping mp on mp.old_match_id = mr.match_id
        order by mp.target_match_id, mr.settled_at desc nulls last
      )
      insert into match_results (match_id, final_home_goals, final_away_goals, actual_outcome, result_source, settled_at)
      select target_match_id, final_home_goals, final_away_goals, actual_outcome, result_source, settled_at
      from picked
      on conflict (match_id) do nothing
    `, [oldIds, targetIds]);
    await sql.query("delete from match_results where match_id=any($1::text[])", [oldIds]);
  }

  for (const table of ["prediction_snapshots", "prediction_evaluations", "shadow_prediction_evaluations", "injuries", "suspensions"]) {
    for (const batch of chunks(duplicateMappings, WRITE_BATCH_SIZE)) {
      await sql.query(`
        update ${table} t
        set match_id = mp.target_match_id
        from (select * from unnest($1::text[], $2::text[]) as mapping(old_match_id, target_match_id)) mp
        where t.match_id = mp.old_match_id
      `, [batch.map((entry) => entry.oldMatchId), batch.map((entry) => entry.targetMatchId)]);
    }
  }

  for (const batch of chunks(duplicateMappings, WRITE_BATCH_SIZE)) {
    await sql.query(`
      update fixture_source_aliases a
      set canonical_match_id = v.target_match_id,
          canonical_fixture_id = v.canonical_fixture_id,
          updated_at = now()
      from unnest($1::text[], $2::text[], $3::text[]) as v(old_match_id, target_match_id, canonical_fixture_id)
      where a.canonical_match_id = v.old_match_id
    `, [
      batch.map((entry) => entry.oldMatchId),
      batch.map((entry) => entry.targetMatchId),
      batch.map((entry) => entry.canonicalFixtureId),
    ]);
  }

  for (const batch of chunks(duplicateMappings, WRITE_BATCH_SIZE)) {
    const oldIds = batch.map((entry) => entry.oldMatchId);
    const targetIds = batch.map((entry) => entry.targetMatchId);
    await sql.query(`
      with mapping(old_match_id, target_match_id) as (
        select * from unnest($1::text[], $2::text[])
      ), source_rows as (
        select distinct on (mp.target_match_id, msr.source_record_id)
          mp.target_match_id, msr.source_record_id, msr.provider, msr.source_match_id, msr.trust_score
        from match_source_records msr
        join mapping mp on mp.old_match_id = msr.match_id
        order by mp.target_match_id, msr.source_record_id, msr.updated_at desc nulls last
      )
      insert into match_source_records (
        match_source_record_id, match_id, source_record_id, provider, source_match_id, is_primary, trust_score
      )
      select
        'match_source_' || md5(target_match_id || '|' || source_record_id), target_match_id, source_record_id, provider, source_match_id, false, trust_score
      from source_rows
      on conflict (match_id, source_record_id) do update set
        provider=excluded.provider, source_match_id=excluded.source_match_id,
        trust_score=excluded.trust_score, updated_at=now()
    `, [oldIds, targetIds]);
    await sql.query("delete from match_source_records where match_id=any($1::text[])", [oldIds]);
    await sql.query("delete from match_identity_quarantine where match_id=any($1::text[])", [oldIds]);
    await sql.query("delete from matches where match_id=any($1::text[])", [oldIds]);
  }

  mergedFixtures = groupMeta.length;
  removedMatches = duplicateMappings.length;
}

console.log(JSON.stringify({ groups: duplicateGroups.length, mergedFixtures, removedMatches }, null, 2));
