# FootyAI professionele AI-audit

Gegenereerd: 2026-11-30T19:20:48.687Z
Bron: https://voetbalvoorspellingen-clean.vercel.app

## Samenvatting
Professionele audit actief. Kritieke opslagvelden lijken aanwezig; blijf kalibratie en bronkwaliteit bewaken.

## Live status
- Wedstrijden vandaag: 0
- Voorspellingen vandaag: 214
- Reviews: 2297
- Prediction snapshotrijen: 25
- Unieke snapshotwedstrijden: 155
- Snapshot-evaluatie: 155/155 unieke fixtures; 310 rijen
- Dagbestanden: 214/214 unieke fixtures; 0 dubbele rijen
- Worker: v18-score-data-scout
- Auditversheid: fresh
- Feature coverage: 0%
- Echte odds coverage: 4%
- Alleen historisch marktprofiel: 0%
- Gemiddelde datacompleetheid: 98%
- Datacompleetheid-audit: onbekend
- Odds readiness: onbekend

## Recente keten (14 dagen)
- Afgeronde wedstrijden met eindstand: 214/214 (100%)
- Geëvalueerde wedstrijden: 214/214 (100%)
- Snapshot-backed reviews: 155 (72%)
- Uitkomsthit: 55%
- Exacte-scorehit: 7%
- Gemiddelde Brier score: 0.596
- Gemiddelde log loss: 0.997
- Echte odds: 4%
- Confirmed lineups: 0%

## Segmenten
- club_friendlies: 0 reviews, uitkomst onbekend, exact onbekend, Brier onbekend
- european_knockout: 54 reviews, uitkomst 56%, exact 9%, Brier 0.599
- domestic_competitions: 160 reviews, uitkomst 54%, exact 6%, Brier 0.595

## Opslag-audit
- prediction_id: aanwezig; gate voldaan
- generated_at / cutoff_at: aanwezig; gate voldaan
- featureVector: mist (hoog) - Aanwezig waar predictions gevuld zijn; maak hem immutable per prediction_id.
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
- Shadowkalibratie gecontroleerd op 422 unieke wedstrijdsamples; geen profiel voldeed aan de promotiedrempel.

## Open verbeteringen
1. P1 Vul opening-, prematch- en closing odds. Meet per provider en competitie; gebruik ROI/CLV pas wanneer timestamped oddsparen aantoonbaar compleet zijn.
2. P1 Herstel Neon-quota of verlaag datatransfer. R2 houdt de leerlijn beschikbaar, maar relationele writes en monitors blijven beperkt zolang Neon HTTP 402 geeft.
3. P2 Koppel recente reviews vaker aan immutable snapshots. Verhoog de recente snapshot-backed reviewdekking naar minimaal 80%; gebruik actuele prediction fallback niet voor modelpromotie.

## Volgende actie
Meet per provider en competitie; gebruik ROI/CLV pas wanneer timestamped oddsparen aantoonbaar compleet zijn.
