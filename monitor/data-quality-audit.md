# Data Quality Audit

Laatst bijgewerkt: 2026-12-07T12:12:14.813Z
Lookback: 45 dagen

## Scores
- Wedstrijden: 525
- Oude wedstrijden: 299
- Pending result backfills: 0
- Ontbrekende oude scores: 0
- H2H-dekking: 46%
- Reviews na afloop: 28%
- Lekvrije post-matchreviews: 0% (0/0)
- Immutable snapshot-evaluaties: 0% (0/0 unieke fixtures)
- Snapshotrijen / unieke fixtures: 708/545 (163 herhaalde rijen)
- Dagbestandwedstrijden / unieke fixtures: 525/524
- Auditstatus freshness: fresh
- Bruikbare wedstrijdstatistieken: 60%
- Bevestigde opstellingen: 0%
- Historisch teruggevonden basiselftallen: 51%
- Verse getimestampte prematch-odds: 8%
- Volledige pre-match bewijsset: 0%
- Doelpunten met tijdlijn: 57%
- Kaarten met tijdlijn: 59%

## Per competitie
- Netherlands - Eredivisie: 44 duels, vorm 100%, H2H 61%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 67%; gaten: h2h, confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews, post_match_statistics, goal_timeline, card_timeline
- Netherlands - Eerste Divisie: 57 duels, vorm 100%, H2H 91%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 53%; gaten: confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews, post_match_statistics, referee, goal_timeline, card_timeline
- Germany - Bundesliga: 45 duels, vorm 100%, H2H 49%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 59%; gaten: h2h, confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews, post_match_statistics, referee, goal_timeline, card_timeline
- Germany - 2. Bundesliga: 45 duels, vorm 100%, H2H 40%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 52%; gaten: h2h, confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews, post_match_statistics, referee, goal_timeline, card_timeline
- England - Premier League: 60 duels, vorm 100%, H2H 62%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 50%; gaten: h2h, confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews, post_match_statistics, referee, goal_timeline, card_timeline
- England - Championship: 84 duels, vorm 100%, H2H 49%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 75%; gaten: h2h, confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews, post_match_statistics, goal_timeline, card_timeline
- France - Ligue 1: 36 duels, vorm 100%, H2H 78%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 59%; gaten: h2h, confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews, post_match_statistics, referee, goal_timeline, card_timeline
- France - Ligue 2: 27 duels, vorm 100%, H2H 56%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 24%; gaten: h2h, confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews, post_match_statistics, referee, goal_timeline, card_timeline
- Europe - Champions League: 36 duels, vorm 100%, H2H 3%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 89%; gaten: h2h, confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews
- Europe - Europa League: 36 duels, vorm 94%, H2H 0%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 72%; gaten: h2h, confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews, post_match_statistics, goal_timeline, card_timeline
- Europe - Conference League: 55 duels, vorm 93%, H2H 0%, inzetbewijs 0%, lekvrije reviews 0% (0/0), stats 56%; gaten: h2h, confirmed_lineups, timestamped_odds, immutable_snapshot_windows, leak_free_reviews, post_match_statistics, referee, goal_timeline, card_timeline

## Aanbevelingen
- Resultaatbackfill is schoon binnen de auditperiode.
- Breid H2H via historische competitieprofielen en team-id mappings uit tot minimaal 85% dekking.
- Evalueer minimaal 95% van de 0 geldige immutable snapshots voordat opnieuw wordt gekalibreerd.
- Vul post-match statistieken en doelminuten via FotMob, APIfootball.com of GOAL shadow aan; nulvelden tellen niet als echte statistiek.
- Toon geen inzetadvies zolang bevestigde opstellingen, verse getimestampte 1X2-odds en minimaal 70% modeldata niet samen aanwezig zijn.

## Samples
- H2H mist: 2026-11-20: Troyes - Le Havre AC
- H2H mist: 2026-11-20: Annecy - Clermont Foot
- H2H mist: 2026-11-20: AS Nancy Lorraine - Dijon FCO
- H2H mist: 2026-11-20: Metz - Boulogne
- H2H mist: 2026-11-20: Arminia Bielefeld - 1. FC Magdeburg
- H2H mist: 2026-11-20: Almere City - NAC Breda
- H2H mist: 2026-11-20: Heracles Almelo - Jong PSV
- H2H mist: 2026-11-21: Millwall - Queens Park Rangers
- H2H mist: 2026-11-21: Bolton Wanderers - Portsmouth
- H2H mist: 2026-11-21: Lincoln City - Wrexham
