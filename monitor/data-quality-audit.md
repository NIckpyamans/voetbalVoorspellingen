# Data Quality Audit

Laatst bijgewerkt: 2026-12-13T16:47:09.579Z
Lookback: 45 dagen

## Scores
- Wedstrijden: 412
- Oude wedstrijden: 234
- Pending result backfills: 0
- Ontbrekende oude scores: 0
- H2H-dekking: 52%
- Reviews na afloop: 61%
- Lekvrije post-matchreviews: 0% (0/0)
- Immutable snapshot-evaluaties: 0% (0/0 unieke fixtures)
- Snapshotrijen / unieke fixtures: 708/545 (163 herhaalde rijen)
- Dagbestandwedstrijden / unieke fixtures: 412/412
- Auditstatus freshness: fresh
- Bruikbare wedstrijdstatistieken: 8%
- Bevestigde opstellingen: 0%
- Historisch teruggevonden basiselftallen: 0%
- Verse getimestampte prematch-odds: 9%
- Volledige pre-match bewijsset: 0%
- Doelpunten met tijdlijn: 8%
- Kaarten met tijdlijn: 8%

## Per competitie
- Netherlands - Eredivisie: 31 duels, vorm 100%, H2H 58%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 28%; gaten: h2h, confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews, post_match_statistics, referee, goal_timeline, card_timeline
- Netherlands - Eerste Divisie: 38 duels, vorm 100%, H2H 95%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 4%; gaten: confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews, post_match_statistics, referee, goal_timeline, card_timeline
- Germany - Bundesliga: 30 duels, vorm 100%, H2H 40%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 11%; gaten: h2h, confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews, post_match_statistics, referee, goal_timeline, card_timeline
- Germany - 2. Bundesliga: 30 duels, vorm 100%, H2H 37%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 10%; gaten: h2h, confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews, post_match_statistics, referee, goal_timeline, card_timeline
- England - Premier League: 74 duels, vorm 100%, H2H 66%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 20%; gaten: h2h, confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews, post_match_statistics, referee, goal_timeline, card_timeline
- England - Championship: 85 duels, vorm 100%, H2H 60%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 3%; gaten: h2h, confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews, post_match_statistics, referee, goal_timeline, card_timeline
- France - Ligue 1: 26 duels, vorm 100%, H2H 81%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 11%; gaten: h2h, confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews, post_match_statistics, referee, goal_timeline, card_timeline
- France - Ligue 2: 26 duels, vorm 100%, H2H 65%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 0%; gaten: h2h, confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews, post_match_statistics, referee, goal_timeline, card_timeline
- Europe - Champions League: 18 duels, vorm 100%, H2H 0%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 6%; gaten: h2h, confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews, post_match_statistics, referee, goal_timeline, card_timeline
- Europe - Europa League: 18 duels, vorm 94%, H2H 0%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 0%; gaten: h2h, confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews, post_match_statistics, referee, goal_timeline, card_timeline
- Europe - Conference League: 36 duels, vorm 100%, H2H 0%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 0%; gaten: h2h, confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews, post_match_statistics, referee, goal_timeline, card_timeline

## Aanbevelingen
- Resultaatbackfill is schoon binnen de auditperiode.
- Breid H2H via historische competitieprofielen en team-id mappings uit tot minimaal 85% dekking.
- Evalueer minimaal 95% van de 0 geldige immutable snapshots voordat opnieuw wordt gekalibreerd.
- Vul post-match statistieken en doelminuten via FotMob, APIfootball.com of GOAL shadow aan; nulvelden tellen niet als echte statistiek.
- Toon geen inzetadvies zolang bevestigde opstellingen, verse getimestampte 1X2-odds en minimaal 70% modeldata niet samen aanwezig zijn.

## Samples
- H2H mist: 2026-11-29: Brighton & Hove Albion - Newcastle United
- H2H mist: 2026-11-29: Crystal Palace - Hull City
- H2H mist: 2026-11-29: AJ Auxerre - Marseille
- H2H mist: 2026-11-29: 1. FC Magdeburg - Energie Cottbus
- H2H mist: 2026-11-29: SpVgg Greuther Fürth - Arminia Bielefeld
- H2H mist: 2026-11-29: TSV Eintracht Braunschweig - VfL Wolfsburg
- H2H mist: 2026-11-29: Borussia Dortmund - Bayer Leverkusen
- H2H mist: 2026-11-29: ADO Den Haag - FC Utrecht
- H2H mist: 2026-11-29: Feyenoord Rotterdam - Ajax Amsterdam
- H2H mist: 2026-11-29: Fortuna Sittard - Heerenveen
