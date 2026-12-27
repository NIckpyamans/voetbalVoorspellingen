# Data Quality Audit

Laatst bijgewerkt: 2026-12-27T09:27:35.131Z
Lookback: 45 dagen

## Scores
- Wedstrijden: 290
- Oude wedstrijden: 120
- Pending result backfills: 0
- Ontbrekende oude scores: 0
- H2H-dekking: 65%
- Reviews na afloop: 29%
- Lekvrije post-matchreviews: 0% (0/0)
- Immutable snapshot-evaluaties: 0% (0/0 unieke fixtures)
- Snapshotrijen / unieke fixtures: 708/545 (163 herhaalde rijen)
- Dagbestandwedstrijden / unieke fixtures: 290/290
- Auditstatus freshness: fresh
- Bruikbare wedstrijdstatistieken: 0%
- Bevestigde opstellingen: 0%
- Historisch teruggevonden basiselftallen: 0%
- Verse getimestampte prematch-odds: 9%
- Volledige pre-match bewijsset: 0%
- Doelpunten met tijdlijn: 0%
- Kaarten met tijdlijn: 0%

## Per competitie
- Netherlands - Eredivisie: 28 duels, vorm 100%, H2H 71%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 0%; gaten: h2h, confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews, post_match_statistics, referee, goal_timeline, card_timeline
- Netherlands - Eerste Divisie: 30 duels, vorm 100%, H2H 100%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 0%; gaten: confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews, post_match_statistics, referee, goal_timeline, card_timeline
- Germany - Bundesliga: 37 duels, vorm 100%, H2H 43%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 0%; gaten: h2h, confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews, post_match_statistics, referee, goal_timeline, card_timeline
- Germany - 2. Bundesliga: 18 duels, vorm 100%, H2H 39%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 0%; gaten: h2h, confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews, post_match_statistics, referee, goal_timeline, card_timeline
- England - Premier League: 63 duels, vorm 100%, H2H 75%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 0%; gaten: h2h, confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews, post_match_statistics, referee, goal_timeline, card_timeline
- England - Championship: 60 duels, vorm 100%, H2H 77%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 0%; gaten: h2h, confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews, post_match_statistics, referee, goal_timeline, card_timeline
- France - Ligue 1: 18 duels, vorm 100%, H2H 78%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 0%; gaten: h2h, confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews, post_match_statistics, referee, goal_timeline, card_timeline
- France - Ligue 2: 18 duels, vorm 100%, H2H 50%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 0%; gaten: h2h, confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews, post_match_statistics, referee, goal_timeline, card_timeline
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
- H2H mist: 2026-12-13: Lincoln City - Norwich City
- H2H mist: 2026-12-13: Brighton & Hove Albion - Everton
- H2H mist: 2026-12-13: Sunderland - Nottingham Forest
- H2H mist: 2026-12-13: SpVgg Greuther Fürth - VfL Wolfsburg
- H2H mist: 2026-12-13: VfL Bochum - 1. FC Heidenheim 1846
- H2H mist: 2026-12-13: Werder Bremen - Bayer Leverkusen
- H2H mist: 2026-12-13: Willem II - ADO Den Haag
- H2H mist: 2026-12-13: Ajax Amsterdam - SC Cambuur
- H2H mist: 2026-12-14: Hull City - Tottenham Hotspur
- H2H mist: 2026-12-14: Sochaux - Montpellier
