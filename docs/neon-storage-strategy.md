# Neon Storage Strategy

Doel: Neon onder de gratis limieten houden (1 GB opslag en 5 GB netwerkverkeer per maand) zonder voorspellingen, fixtures, H2H, oddsstatus of bronlineage kwijt te raken.

## Huidige policy

- Neon is een kleine relationele database voor genormaliseerde data: wedstrijden, voorspellingen, evaluaties, H2H, oddsstatus, teamstats en bronlineage. Geen cache of ruwe payloadopslag.
- Publieke GET-leesroutes (`/api/Matches`, `/api/predict`, `/api/history`, `/api/standings`, `/api/prediction-snapshots`, `/api/coverage-repair`, `/api/health`, `/api/system-check`) lezen alleen uit R2, GitHub of een voorberekend bestand. SQL staat alleen in achtergrondtaken en beveiligde POST-acties. Bij ontbreken volgt lege data, verouderde data of een foutmelding.
- `/api/standings` serveert één compact bestand: `data/standings-api.json` of R2 `standings/standings-api.json.gz`. De worker en live-score bouwen dit bestand. De frontend gebruikt `/api/standings` zonder `?t=` of `no-store`, zodat de CDN-cache werkt.
- `app_state_segments` is alleen nog een afgeleide cache en wordt niet meer naar Neon geschreven. Bestaande rijen worden door `db:neon-storage:maintain` opgeruimd.
- Volledige prediction snapshots worden direct naar de immutable R2-ledger geschreven. In Neon staan alleen compacte kolommen en de kernvelden in `prediction_payload` met `snapshotRef`; `features`, `calibration`, `explanation` en `feature_source_metadata` staan leeg in Neon.
- Ruwe `source_records.payload` groter dan 512 bytes wordt bij insert direct gzip naar R2 geschreven met alleen `{archived, r2Key, sha256, bytes, contentType}` in Neon. Versleutelde club-merge-backups gaan ook direct naar R2 met alleen referentie, hash en metadata in Neon.
- De R2-dashboardcache wordt opgebouwd uit de dagbestanden in de repo (`data/days/*.json`) of GitHub raw, nooit uit volledige `readDatabaseDay`-queries op Neon.
- Training, evaluatie en kalibratie gebruiken de immutable R2-ledger als bron. `TRAINING_DB_SNAPSHOT_LIMIT=0` en `TRAINING_DB_CONTEXT_LIMIT=0`. Feature-context voor de worker wordt per wedstrijd in R2 gecachet (`match-context/feature-context/`); de uurrun haalt alleen ontbrekende context uit Neon.
- `monitor/neon-usage.json` wordt dagelijks gevuld door `neon-usage-monitor.js`. Bij 60% van 5 GB volgt een waarschuwing; bij 80% of een 402 gaat de spaarstand aan en stoppen zware lezers (training, analyses, archieven, API-fallbacks).
- `storage-recovery.yml` draait maximaal één keer per dag. `neon-usage.yml` bouwt dagelijks ook `data/integrity-api.json`, zodat `/api/system-check?detail=integrity` geen vijftien live queries meer doet.
- R2 snapshots staan per UTC-maand in content-addressed `prediction-snapshots/year=YYYY/month=MM/` objecten. Een klein manifest verwijst naar maandshards; oudere maanden worden nooit vervangen door een nieuwe maand. Hashchecks en upload-voor-manifest volgorde beschermen tegen incomplete writes.
- De actieve R2-ledger migreert bestaande `active/ledger.json.gz`-data bij de eerste succesvolle schrijfbeurt naar deze maandshards. De migration vereist dat de bestaande ledger compleet leesbaar is; bestaande historie wordt niet verwijderd.
- `db:neon-storage:maintain` voert eerst de storage-analyse uit, archiveert daarna snapshots/payloads en stopt bij de eerste mislukte stap vóór verdere compaction.

## Drempels

- Onder 60% netwerkverbruik: normaal.
- Vanaf 60% netwerkverbruik: waarschuwing in `monitor/neon-usage.json`.
- Vanaf 80% netwerkverbruik of bij quota-overschrijding: spaarstand; zware lezers, training, analyses, archieven en API-fallbacks staan uit.
- Onder 70% opslag: normaal bewaren.
- Vanaf 70% opslag: pressure mode, korte cache-retentie en strengere backup-retentie.
- Vanaf 95% opslag: niet-destructieve R2-archivering loopt eerst; na archiefbevestiging mag maintenance compacte data opschonen. Zonder werkende Neon-verbinding kan cleanup niet op afstand worden geforceerd.

## Volgende schaalstap

Verplaats cold raw payloads en grote exportbestanden naar object storage:

- Cloudflare R2: beste gratis cold-storage kandidaat door ruime free tier en lage egresskosten.
- Vercel Blob: technisch passend bij Vercel, vooral handig voor exports die de frontend direct kan ophalen.
- GitHub Releases/artifacts: alleen geschikt voor incidentele snapshots, niet voor dagelijkse muterende data.

Neon bewaart dan alleen:

- `object_storage_url`
- `content_hash`
- `payload_bytes`
- `provider`
- `entity_type`
- `entity_key`
- `fetched_at`

## Cloudflare R2 configuratie

De code ondersteunt Cloudflare R2 via de S3-compatible API. Als R2 niet geconfigureerd is, stopt de cold-storageketen veilig zonder oude payloads/snapshots te compacteren. Als R2 wel beschikbaar is, worden oude `source_records.payload` records eerst als `json.gz` naar een uniek archief geschreven; pas na bevestigde upload wordt Neon gecompact.

R2 wordt nu gebruikt voor:

- Directe opslag van nieuwe ruwe `source_records.payload` (>512 bytes) en oude raw archieven.
- Versleutelde club-merge-backups met alleen referentie en hash in Neon.
- Volledige prediction snapshots en de immutable snapshotledger.
- Feature-context per wedstrijd (`match-context/feature-context/`).
- Compacte standen (`standings/standings-api.json.gz`).
- Repo/server exports zoals `server_data.json`, `data/meta.json` en `data/standings.json`.
- Dashboard day-cache voor recente dagen, zodat Vercel API-routes uit R2 kunnen lezen wanneer de R2-envs ook in Vercel staan.

Benodigde GitHub Actions secrets:

- `CLOUDFLARE_R2_ACCOUNT_ID`
- `CLOUDFLARE_R2_ACCESS_KEY_ID`
- `CLOUDFLARE_R2_SECRET_ACCESS_KEY`
- `CLOUDFLARE_R2_BUCKET`

Optionele GitHub Actions secrets:

- `CLOUDFLARE_R2_PREFIX`, standaard `voetbalvoorspellingen/raw`
- `NEON_API_KEY` voor dagelijkse verbruiksmeting via de Neon-API

Voor Vercel API-cache lezen zijn dezelfde R2-envs in Vercel nodig plus:

- `DASHBOARD_R2_CACHE_ENABLED=true`

Cloudflare Web Analytics is apart van R2. Als `VITE_CLOUDFLARE_WEB_ANALYTICS_TOKEN` in Vercel staat, laadt de frontend automatisch Cloudflare Web Analytics. Dit vergroot Neon/R2-verbruik niet en is alleen bedoeld voor lichte bezoekers- en performance-inzichten.

Aanbevolen R2 bucket:

- Naam: `voetbalvoorspellingen-cold-storage`
- Public access: uit
- Lifecycle rule: bewaar raw archives bijvoorbeeld 90 tot 180 dagen, daarna verwijderen of naar goedkopere cold policy verplaatsen wanneer beschikbaar.

Cloudflare dashboardroute:

1. Ga naar `Storage & databases`.
2. Open `R2 Object Storage`.
3. Maak een bucket aan.
4. Maak een R2 API token/access key met alleen toegang tot deze bucket.
5. Zet de waarden als GitHub Actions secrets en, alleen als Vercel functies dit direct moeten gebruiken, ook als Vercel environment variables.

## Niet doen

- Geen grote JSON exports opnieuw in Git committen.
- Geen raw providerpayloads permanent in Neon houden als de data al is genormaliseerd.
- Geen SQL-fallback toevoegen aan publieke GET-leesroutes.
- Geen CLV/ROI publiceren op historische oddsprofielen; daarvoor blijven echte prematch en closing timestamps nodig.
