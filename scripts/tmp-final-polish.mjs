#!/usr/bin/env node
import fs from "node:fs";

const file = "shared/database.js";
const raw = fs.readFileSync(file, "utf8");
const crlf = raw.includes("\r\n");
let text = raw.replace(/\r\n/g, "\n");

const lineupOld = `              select sr.payload
              from source_records sr
              where sr.entity_type = 'lineup'
                and sr.entity_key = $1`;
const lineupNew = `              select jsonb_build_object(
                'lineupSummary', sr.payload->'lineupSummary',
                'provider', coalesce(sr.payload->>'provider', sr.provider),
                'capturedAt', coalesce(sr.payload->>'capturedAt', sr.source_timestamp, sr.fetched_at)
              )
              from source_records sr
              where sr.entity_type = 'lineup'
                and sr.entity_key = $1`;
if (!text.includes(lineupOld)) throw new Error("single lineup payload query not found");
text = text.replace(lineupOld, lineupNew);

const h2hOld = `          select *
          from h2h_edges
          where home_club_id = least($1::text, $2::text)`;
const h2hNew = `          select h2h_edge_id, home_club_id::text as home_club_id, away_club_id::text as away_club_id,
            competition_id, played, home_wins, draws, away_wins, weighted_recent_balance, results, updated_at
          from h2h_edges
          where home_club_id = least($1::text, $2::text)`;
if (!text.includes(h2hOld)) throw new Error("single h2h select query not found");
text = text.replace(h2hOld, h2hNew);

fs.writeFileSync(file, crlf ? text.replace(/\n/g, "\r\n") : text);
console.log("[polish] single feature context queries bounded");
