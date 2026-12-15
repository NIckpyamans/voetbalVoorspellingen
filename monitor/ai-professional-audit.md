# FootyAI professionele AI-audit

Gegenereerd: 2026-12-15T01:54:43.761Z
Bron: https://voetbalvoorspellingen-clean.vercel.app

## Samenvatting
Professionele audit actief. Kritieke opslagvelden lijken aanwezig; blijf kalibratie en bronkwaliteit bewaken.

## Live status
- Wedstrijden vandaag: 0
- Voorspellingen vandaag: 235
- Reviews: 478
- Prediction snapshotrijen: 25
- Unieke snapshotwedstrijden: 0
- Snapshot-evaluatie: 0/0 unieke fixtures; 0 rijen
- Dagbestanden: 235/235 unieke fixtures; 0 dubbele rijen
- Worker: v18-score-data-scout
- Auditversheid: fresh
- Feature coverage: 2%
- Echte odds coverage: 44%
- Alleen historisch marktprofiel: 0%
- Gemiddelde datacompleetheid: 94%
- Datacompleetheid-audit: onbekend
- Odds readiness: onbekend

## Recente keten (14 dagen)
- Afgeronde wedstrijden met eindstand: 235/235 (100%)
- Geëvalueerde wedstrijden: 235/235 (100%)
- Snapshot-backed reviews: 0 (0%)
- Uitkomsthit: 57%
- Exacte-scorehit: 10%
- Gemiddelde Brier score: 0.567
- Gemiddelde log loss: 0.957
- Echte odds: 44%
- Confirmed lineups: 0%

## Segmenten
- club_friendlies: 0 reviews, uitkomst onbekend, exact onbekend, Brier onbekend
- european_knockout: 54 reviews, uitkomst 57%, exact 9%, Brier 0.570
- domestic_competitions: 181 reviews, uitkomst 56%, exact 10%, Brier 0.567

## Opslag-audit
- prediction_id: aanwezig; gate voldaan
- generated_at / cutoff_at: aanwezig; gate voldaan
- featureVector: aanwezig; gate voldaan
- model_version: aanwezig; gate voldaan
- odds_at_prediction: aanwezig; gate voldaan
- odds_status / missing_reason: aanwezig; gate voldaan
- Brier/log loss: aanwezig; gate voldaan
- ROI/CLV met echte odds: aanwezig; gate voldaan
- leakage_guard: aanwezig; gate voldaan
- feature_source_metadata: aanwezig; gate voldaan

## Aantoonbaar afgerond
- Recente eindstanden en evaluaties zijn vrijwel volledig opgeslagen.
- Professionele snapshotgate gehaald met 523 unieke geëvalueerde wedstrijden.
- Shadowkalibratie gecontroleerd op 559 unieke wedstrijdsamples; geen profiel voldeed aan de promotiedrempel.

## Open verbeteringen
1. P1 Vul opening-, prematch- en closing odds. Meet per provider en competitie; gebruik ROI/CLV pas wanneer timestamped oddsparen aantoonbaar compleet zijn.
2. P1 Verhoog confirmed-lineupdekking. Haal alleen rond T-75, T-45 en T-20 op en rapporteer dekking per competitie en provider.
3. P1 Herstel Neon-quota of verlaag datatransfer. R2 houdt de leerlijn beschikbaar, maar relationele writes en monitors blijven beperkt zolang Neon HTTP 402 geeft.
4. P2 Koppel recente reviews vaker aan immutable snapshots. Verhoog de recente snapshot-backed reviewdekking naar minimaal 80%; gebruik actuele prediction fallback niet voor modelpromotie.

## Volgende actie
Meet per provider en competitie; gebruik ROI/CLV pas wanneer timestamped oddsparen aantoonbaar compleet zijn.
