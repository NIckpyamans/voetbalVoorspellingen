# Data Quality Audit

Laatst bijgewerkt: 2026-12-25T09:31:29.825Z
Lookback: 45 dagen

## Scores
- Wedstrijden: 286
- Oude wedstrijden: 155
- Pending result backfills: 0
- Ontbrekende oude scores: 0
- H2H-dekking: 64%
- Reviews na afloop: 38%
- Lekvrije post-matchreviews: 0% (0/0)
- Immutable snapshot-evaluaties: 0% (0/0 unieke fixtures)
- Snapshotrijen / unieke fixtures: 708/545 (163 herhaalde rijen)
- Dagbestandwedstrijden / unieke fixtures: 286/286
- Auditstatus freshness: fresh
- Bruikbare wedstrijdstatistieken: 0%
- Bevestigde opstellingen: 0%
- Historisch teruggevonden basiselftallen: 0%
- Verse getimestampte prematch-odds: 9%
- Volledige pre-match bewijsset: 0%
- Doelpunten met tijdlijn: 0%
- Kaarten met tijdlijn: 0%

## Per competitie
- Netherlands - Eredivisie: 26 duels, vorm 100%, H2H 69%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 0%; gaten: h2h, confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews, post_match_statistics, referee, goal_timeline, card_timeline
- Netherlands - Eerste Divisie: 32 duels, vorm 100%, H2H 100%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 0%; gaten: confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews, post_match_statistics, referee, goal_timeline, card_timeline
- Germany - Bundesliga: 36 duels, vorm 100%, H2H 42%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 0%; gaten: h2h, confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews, post_match_statistics, referee, goal_timeline, card_timeline
- Germany - 2. Bundesliga: 18 duels, vorm 100%, H2H 44%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 0%; gaten: h2h, confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews, post_match_statistics, referee, goal_timeline, card_timeline
- England - Premier League: 60 duels, vorm 100%, H2H 73%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 0%; gaten: h2h, confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews, post_match_statistics, referee, goal_timeline, card_timeline
- England - Championship: 60 duels, vorm 100%, H2H 68%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 0%; gaten: h2h, confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews, post_match_statistics, referee, goal_timeline, card_timeline
- France - Ligue 1: 18 duels, vorm 100%, H2H 78%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 0%; gaten: h2h, confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews, post_match_statistics, referee, goal_timeline, card_timeline
- France - Ligue 2: 18 duels, vorm 100%, H2H 56%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 0%; gaten: h2h, confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews, post_match_statistics, referee, goal_timeline, card_timeline
- Europe - Champions League: 0 duels, vorm 100%, H2H 100%, inzetbewijs 100%, lekvrije reviews 0% (0/0), stats 100%; gaten: leak_free_reviews
- Europe - Europa League: 0 duels, vorm 100%, H2H 100%, inzetbewijs 100%, lekvrije reviews 0% (0/0), stats 100%; gaten: leak_free_reviews
- Europe - Conference League: 18 duels, vorm 100%, H2H 0%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 0%; gaten: h2h, confirmed_lineups, immutable_snapshot_windows, leak_free_reviews, post_match_statistics, referee, goal_timeline, card_timeline

## Aanbevelingen
- Resultaatbackfill is schoon binnen de auditperiode.
- Breid H2H via historische competitieprofielen en team-id mappings uit tot minimaal 85% dekking.
- Evalueer minimaal 95% van de 0 geldige immutable snapshots voordat opnieuw wordt gekalibreerd.
- Vul post-match statistieken en doelminuten via FotMob, APIfootball.com of GOAL shadow aan; nulvelden tellen niet als echte statistiek.
- Toon geen inzetadvies zolang bevestigde opstellingen, verse getimestampte 1X2-odds en minimaal 70% modeldata niet samen aanwezig zijn.

## Samples
- H2H mist: 2026-12-11: Bolton Wanderers - Wrexham
- H2H mist: 2026-12-11: AJ Auxerre - Toulouse
- H2H mist: 2026-12-11: Nantes - Annecy
- H2H mist: 2026-12-11: Hamburg SV - Schalke 04
- H2H mist: 2026-12-12: Preston North End - Middlesbrough
- H2H mist: 2026-12-12: Queens Park Rangers - Watford
- H2H mist: 2026-12-12: Stoke City - West Bromwich Albion
- H2H mist: 2026-12-12: West Ham United - Bristol City
- H2H mist: 2026-12-12: Wolverhampton Wanderers - Millwall
- H2H mist: 2026-12-12: Le Havre AC - Le Mans
