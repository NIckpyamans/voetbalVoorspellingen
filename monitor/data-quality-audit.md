# Data Quality Audit

Laatst bijgewerkt: 2027-01-02T09:38:46.538Z
Lookback: 45 dagen

## Scores
- Wedstrijden: 308
- Oude wedstrijden: 103
- Pending result backfills: 0
- Ontbrekende oude scores: 0
- H2H-dekking: 64%
- Reviews na afloop: 55%
- Lekvrije post-matchreviews: 0% (0/0)
- Immutable snapshot-evaluaties: 0% (0/0 unieke fixtures)
- Snapshotrijen / unieke fixtures: 708/545 (163 herhaalde rijen)
- Dagbestandwedstrijden / unieke fixtures: 308/307
- Auditstatus freshness: fresh
- Bruikbare wedstrijdstatistieken: 0%
- Bevestigde opstellingen: 0%
- Historisch teruggevonden basiselftallen: 0%
- Verse getimestampte prematch-odds: 8%
- Volledige pre-match bewijsset: 0%
- Doelpunten met tijdlijn: 0%
- Kaarten met tijdlijn: 0%

## Per competitie
- Netherlands - Eredivisie: 27 duels, vorm 100%, H2H 82%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 0%; gaten: h2h, confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews, post_match_statistics, referee, goal_timeline, card_timeline
- Netherlands - Eerste Divisie: 28 duels, vorm 100%, H2H 100%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 0%; gaten: confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews, post_match_statistics, referee, goal_timeline, card_timeline
- Germany - Bundesliga: 36 duels, vorm 100%, H2H 39%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 0%; gaten: h2h, confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews, post_match_statistics, referee, goal_timeline, card_timeline
- Germany - 2. Bundesliga: 18 duels, vorm 100%, H2H 39%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 0%; gaten: h2h, confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews, post_match_statistics, referee, goal_timeline, card_timeline
- England - Premier League: 60 duels, vorm 100%, H2H 75%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 0%; gaten: h2h, confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews, post_match_statistics, referee, goal_timeline, card_timeline
- England - Championship: 60 duels, vorm 100%, H2H 80%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 0%; gaten: h2h, confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews, post_match_statistics, referee, goal_timeline, card_timeline
- France - Ligue 1: 19 duels, vorm 100%, H2H 79%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 100%; gaten: h2h, confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews
- France - Ligue 2: 23 duels, vorm 100%, H2H 65%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 100%; gaten: h2h, confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews
- Europe - Champions League: 19 duels, vorm 100%, H2H 5%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 100%; gaten: h2h, confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews
- Europe - Europa League: 18 duels, vorm 100%, H2H 6%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 100%; gaten: h2h, confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews
- Europe - Conference League: 0 duels, vorm 100%, H2H 100%, inzetbewijs 100%, lekvrije reviews 0% (0/0), stats 100%; gaten: leak_free_reviews

## Aanbevelingen
- Resultaatbackfill is schoon binnen de auditperiode.
- Breid H2H via historische competitieprofielen en team-id mappings uit tot minimaal 85% dekking.
- Evalueer minimaal 95% van de 0 geldige immutable snapshots voordat opnieuw wordt gekalibreerd.
- Vul post-match statistieken en doelminuten via FotMob, APIfootball.com of GOAL shadow aan; nulvelden tellen niet als echte statistiek.
- Toon geen inzetadvies zolang bevestigde opstellingen, verse getimestampte 1X2-odds en minimaal 70% modeldata niet samen aanwezig zijn.

## Samples
- H2H mist: 2026-12-19: Birmingham City - West Ham United
- H2H mist: 2026-12-19: Swansea City - Preston North End
- H2H mist: 2026-12-19: Watford - Bolton Wanderers
- H2H mist: 2026-12-19: Derby County - Lincoln City
- H2H mist: 2026-12-19: Norwich City - Wolverhampton Wanderers
- H2H mist: 2026-12-19: Wrexham - Queens Park Rangers
- H2H mist: 2026-12-19: AFC Bournemouth - Coventry City
- H2H mist: 2026-12-19: Manchester City - Hull City
- H2H mist: 2026-12-19: Karlsruher SC - Dynamo Dresden
- H2H mist: 2026-12-19: St. Pauli - Hertha Berlin
