# Data Quality Audit

Laatst bijgewerkt: 2026-12-09T15:34:12.426Z
Lookback: 45 dagen

## Scores
- Wedstrijden: 468
- Oude wedstrijden: 225
- Pending result backfills: 0
- Ontbrekende oude scores: 0
- H2H-dekking: 47%
- Reviews na afloop: 49%
- Lekvrije post-matchreviews: 0% (0/0)
- Immutable snapshot-evaluaties: 0% (0/0 unieke fixtures)
- Snapshotrijen / unieke fixtures: 708/545 (163 herhaalde rijen)
- Dagbestandwedstrijden / unieke fixtures: 468/466
- Auditstatus freshness: fresh
- Bruikbare wedstrijdstatistieken: 42%
- Bevestigde opstellingen: 0%
- Historisch teruggevonden basiselftallen: 33%
- Verse getimestampte prematch-odds: 8%
- Volledige pre-match bewijsset: 0%
- Doelpunten met tijdlijn: 40%
- Kaarten met tijdlijn: 41%

## Per competitie
- Netherlands - Eredivisie: 35 duels, vorm 100%, H2H 63%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 50%; gaten: h2h, confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews, post_match_statistics, referee, goal_timeline, card_timeline
- Netherlands - Eerste Divisie: 46 duels, vorm 100%, H2H 94%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 17%; gaten: confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews, post_match_statistics, referee, goal_timeline, card_timeline
- Germany - Bundesliga: 37 duels, vorm 100%, H2H 43%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 44%; gaten: h2h, confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews, post_match_statistics, referee, goal_timeline, card_timeline
- Germany - 2. Bundesliga: 36 duels, vorm 100%, H2H 42%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 39%; gaten: h2h, confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews, post_match_statistics, referee, goal_timeline, card_timeline
- England - Premier League: 63 duels, vorm 100%, H2H 64%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 33%; gaten: h2h, confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews, post_match_statistics, referee, goal_timeline, card_timeline
- England - Championship: 88 duels, vorm 100%, H2H 55%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 44%; gaten: h2h, confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews, post_match_statistics, referee, goal_timeline, card_timeline
- France - Ligue 1: 27 duels, vorm 100%, H2H 82%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 44%; gaten: h2h, confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews, post_match_statistics, referee, goal_timeline, card_timeline
- France - Ligue 2: 18 duels, vorm 100%, H2H 67%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 0%; gaten: h2h, confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews, post_match_statistics, referee, goal_timeline, card_timeline
- Europe - Champions League: 28 duels, vorm 100%, H2H 0%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 50%; gaten: h2h, confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews, post_match_statistics, referee, goal_timeline, card_timeline
- Europe - Europa League: 36 duels, vorm 94%, H2H 0%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 72%; gaten: h2h, confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews, post_match_statistics, goal_timeline, card_timeline
- Europe - Conference League: 54 duels, vorm 93%, H2H 0%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 56%; gaten: h2h, confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews, post_match_statistics, referee, goal_timeline, card_timeline

## Aanbevelingen
- Resultaatbackfill is schoon binnen de auditperiode.
- Breid H2H via historische competitieprofielen en team-id mappings uit tot minimaal 85% dekking.
- Evalueer minimaal 95% van de 0 geldige immutable snapshots voordat opnieuw wordt gekalibreerd.
- Vul post-match statistieken en doelminuten via FotMob, APIfootball.com of GOAL shadow aan; nulvelden tellen niet als echte statistiek.
- Toon geen inzetadvies zolang bevestigde opstellingen, verse getimestampte 1X2-odds en minimaal 70% modeldata niet samen aanwezig zijn.

## Samples
- H2H mist: 2026-11-25: Bolton Wanderers - West Bromwich Albion
- H2H mist: 2026-11-25: Sabah FK - Barcelona
- H2H mist: 2026-11-25: Slavia Prague - Villarreal
- H2H mist: 2026-11-25: Atlético Madrid - Viking FK
- H2H mist: 2026-11-25: Club Brugge - Liverpool
- H2H mist: 2026-11-25: Internazionale - VfB Stuttgart
- H2H mist: 2026-11-25: Lille - Bayern Munich
- H2H mist: 2026-11-25: Paris Saint-Germain - AS Roma
- H2H mist: 2026-11-25: Shakhtar Donetsk - Fenerbahce
- H2H mist: 2026-11-25: Sporting CP - Manchester United
