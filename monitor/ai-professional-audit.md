# FootyAI professionele AI-audit

Gegenereerd: 2026-12-28T16:47:10.549Z
Bron: https://voetbalvoorspellingen-clean.vercel.app

## Samenvatting
Professionele audit actief. Kritieke opslagvelden lijken aanwezig; blijf kalibratie en bronkwaliteit bewaken.

## Live status
- Wedstrijden vandaag: 0
- Voorspellingen vandaag: 99
- Reviews: 22
- Prediction snapshotrijen: 25
- Unieke snapshotwedstrijden: 0
- Snapshot-evaluatie: 0/0 unieke fixtures; 0 rijen
- Dagbestanden: 99/99 unieke fixtures; 0 dubbele rijen
- Worker: v18-score-data-scout
- Auditversheid: fresh
- Feature coverage: 0%
- Echte odds coverage: 24%
- Alleen historisch marktprofiel: 0%
- Gemiddelde datacompleetheid: 94%
- Datacompleetheid-audit: onbekend
- Odds readiness: onbekend

## Recente keten (14 dagen)
- Afgeronde wedstrijden met eindstand: 99/99 (100%)
- Geëvalueerde wedstrijden: 99/99 (100%)
- Snapshot-backed reviews: 0 (0%)
- Uitkomsthit: 57%
- Exacte-scorehit: 6%
- Gemiddelde Brier score: 0.532
- Gemiddelde log loss: 0.905
- Echte odds: 24%
- Confirmed lineups: 0%

## Segmenten
- club_friendlies: 0 reviews, uitkomst onbekend, exact onbekend, Brier onbekend
- european_knockout: 18 reviews, uitkomst 61%, exact 0%, Brier 0.505
- domestic_competitions: 81 reviews, uitkomst 56%, exact 7%, Brier 0.538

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
- Shadowkalibratie gecontroleerd op 517 unieke wedstrijdsamples; geen profiel voldeed aan de promotiedrempel.

## Open verbeteringen
1. P1 Vul opening-, prematch- en closing odds. Meet per provider en competitie; gebruik ROI/CLV pas wanneer timestamped oddsparen aantoonbaar compleet zijn.
2. P1 Herstel Neon-quota of verlaag datatransfer. R2 houdt de leerlijn beschikbaar, maar relationele writes en monitors blijven beperkt zolang Neon HTTP 402 geeft.
3. P2 Koppel recente reviews vaker aan immutable snapshots. Verhoog de recente snapshot-backed reviewdekking naar minimaal 80%; gebruik actuele prediction fallback niet voor modelpromotie.

## Volgende actie
Meet per provider en competitie; gebruik ROI/CLV pas wanneer timestamped oddsparen aantoonbaar compleet zijn.
