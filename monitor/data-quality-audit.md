# Data Quality Audit

Laatst bijgewerkt: 2026-12-23T09:07:37.275Z
Lookback: 45 dagen

## Scores
- Wedstrijden: 330
- Oude wedstrijden: 204
- Pending result backfills: 0
- Ontbrekende oude scores: 0
- H2H-dekking: 55%
- Reviews na afloop: 38%
- Lekvrije post-matchreviews: 0% (0/0)
- Immutable snapshot-evaluaties: 0% (0/0 unieke fixtures)
- Snapshotrijen / unieke fixtures: 708/545 (163 herhaalde rijen)
- Dagbestandwedstrijden / unieke fixtures: 330/330
- Auditstatus freshness: fresh
- Bruikbare wedstrijdstatistieken: 0%
- Bevestigde opstellingen: 0%
- Historisch teruggevonden basiselftallen: 0%
- Verse getimestampte prematch-odds: 8%
- Volledige pre-match bewijsset: 0%
- Doelpunten met tijdlijn: 0%
- Kaarten met tijdlijn: 0%

## Per competitie
- Netherlands - Eredivisie: 26 duels, vorm 100%, H2H 69%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 0%; gaten: h2h, confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews, post_match_statistics, referee, goal_timeline, card_timeline
- Netherlands - Eerste Divisie: 32 duels, vorm 100%, H2H 100%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 0%; gaten: confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews, post_match_statistics, referee, goal_timeline, card_timeline
- Germany - Bundesliga: 31 duels, vorm 100%, H2H 42%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 0%; gaten: h2h, confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews, post_match_statistics, referee, goal_timeline, card_timeline
- Germany - 2. Bundesliga: 18 duels, vorm 100%, H2H 44%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 0%; gaten: h2h, confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews, post_match_statistics, referee, goal_timeline, card_timeline
- England - Premier League: 60 duels, vorm 100%, H2H 73%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 0%; gaten: h2h, confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews, post_match_statistics, referee, goal_timeline, card_timeline
- England - Championship: 64 duels, vorm 100%, H2H 66%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 0%; gaten: h2h, confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews, post_match_statistics, referee, goal_timeline, card_timeline
- France - Ligue 1: 18 duels, vorm 100%, H2H 78%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 0%; gaten: h2h, confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews, post_match_statistics, referee, goal_timeline, card_timeline
- France - Ligue 2: 18 duels, vorm 100%, H2H 56%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 0%; gaten: h2h, confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews, post_match_statistics, referee, goal_timeline, card_timeline
- Europe - Champions League: 9 duels, vorm 100%, H2H 0%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 0%; gaten: h2h, confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews, post_match_statistics, referee, goal_timeline, card_timeline
- Europe - Europa League: 18 duels, vorm 94%, H2H 0%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 0%; gaten: h2h, confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews, post_match_statistics, referee, goal_timeline, card_timeline
- Europe - Conference League: 36 duels, vorm 100%, H2H 0%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 0%; gaten: h2h, confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews, post_match_statistics, referee, goal_timeline, card_timeline

## Aanbevelingen
- Resultaatbackfill is schoon binnen de auditperiode.
- Breid H2H via historische competitieprofielen en team-id mappings uit tot minimaal 85% dekking.
- Evalueer minimaal 95% van de 0 geldige immutable snapshots voordat opnieuw wordt gekalibreerd.
- Vul post-match statistieken en doelminuten via FotMob, APIfootball.com of GOAL shadow aan; nulvelden tellen niet als echte statistiek.
- Toon geen inzetadvies zolang bevestigde opstellingen, verse getimestampte 1X2-odds en minimaal 70% modeldata niet samen aanwezig zijn.

## Samples
- H2H mist: 2026-12-09: Lincoln City - Stoke City
- H2H mist: 2026-12-09: Preston North End - Portsmouth
- H2H mist: 2026-12-09: Southampton - Burnley
- H2H mist: 2026-12-09: Real Betis - Como
- H2H mist: 2026-12-09: Slovan Bratislava - Shakhtar Donetsk
- H2H mist: 2026-12-09: Arsenal - Real Madrid
- H2H mist: 2026-12-09: Borussia Dortmund - Internazionale
- H2H mist: 2026-12-09: LASK Linz - Fenerbahce
- H2H mist: 2026-12-09: Lens - Bodo/Glimt
- H2H mist: 2026-12-09: Liverpool - FC Porto
