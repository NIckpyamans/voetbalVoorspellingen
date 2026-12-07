// Eén bron voor de kleurstrepen in de standen. De UI, de API en de
// standings-import gebruiken dezelfde zones, zodat elke competitie dezelfde
// uitleg krijgt en een uurlijkse import de kleuren niet kan laten verdwijnen.
//
// kleuren: green = promotie/direct door, blue = Champions League,
// sky = CL-kwalificatie, purple = Europa League, cyan = Conference League,
// amber = play-offs, orange = nacompetitie/degradatie-play-off, red = degradatie.

const ZONE_COLORS = Object.freeze(["green", "blue", "sky", "purple", "cyan", "amber", "orange", "red"]);

function zone(key, label, short, color, from, to, rows) {
  const start = Math.max(1, Math.min(Number(from) || 1, rows));
  const end = Math.max(start, Math.min(Number(to) || rows, rows));
  return { key, label, short, color: ZONE_COLORS.includes(color) ? color : "blue", from: start, to: end };
}

function isEuropean(label) {
  return /^europe\s*-/i.test(String(label || ""));
}

function is(label, pattern) {
  return pattern.test(String(label || ""));
}

// De UEFA league phase: de eerste acht gaan direct door, 9-24 spelen een
// play-offronde en 25-36 liggen eruit. Dit is voor alle drie de toernooien gelijk.
function europeanZones(rows) {
  if (rows <= 8) {
    return [zone("direct", "Direct door", "R16", "green", 1, rows, rows)];
  }
  if (rows < 25) {
    return [
      zone("direct", "Direct door", "R16", "green", 1, Math.min(8, rows), rows),
      zone("playoffs", "Play-offs", "PO", "amber", Math.min(9, rows), rows, rows),
    ];
  }
  return [
    zone("direct", "Direct naar de achtste finales", "R16", "green", 1, 8, rows),
    zone("playoffs", "Play-offs om de achtste finales", "PO", "amber", 9, 24, rows),
    zone("eliminated", "Uitgeschakeld", "UIT", "red", 25, rows, rows),
  ];
}

function genericZones(rows) {
  if (rows >= 16) {
    return [
      zone("ucl", "Europese plaatsen", "EU", "blue", 1, 4, rows),
      zone("relegation", "Degradatie", "DEG", "red", rows - 2, rows, rows),
    ];
  }
  if (rows >= 10) {
    return [
      zone("ucl", "Europese plaatsen", "EU", "blue", 1, 3, rows),
      zone("relegation", "Degradatie", "DEG", "red", rows - 1, rows, rows),
    ];
  }
  if (rows >= 6) {
    return [
      zone("ucl", "Topzone", "TOP", "blue", 1, 2, rows),
      zone("relegation", "Degradatie", "DEG", "red", rows, rows, rows),
    ];
  }
  return [zone("top", "Topzone", "TOP", "blue", 1, rows, rows)];
}

function competitionZones(label, rows) {
  // Engeland
  if (is(label, /England - Premier League$/i)) {
    return [
      zone("ucl", "Champions League", "CL", "blue", 1, 4, rows),
      zone("europe", "Europa League", "EL", "purple", 5, 5, rows),
      zone("conference", "Conference League", "UECL", "cyan", 6, 6, rows),
      zone("relegation", "Degradatie", "DEG", "red", rows - 2, rows, rows),
    ];
  }
  if (is(label, /England - Championship$/i)) {
    return [
      zone("promotion", "Promotie", "PRO", "green", 1, 2, rows),
      zone("playoffs", "Play-offs promotie", "PO", "amber", 3, 6, rows),
      zone("relegation", "Degradatie", "DEG", "red", rows - 2, rows, rows),
    ];
  }

  // Duitsland
  if (is(label, /Germany - 2\. Bundesliga$/i)) {
    return [
      zone("promotion", "Promotie", "PRO", "green", 1, 2, rows),
      zone("playoffs", "Play-off promotie", "PO", "amber", 3, 3, rows),
      zone("relegation_playoff", "Play-off degradatie", "NC", "orange", rows - 2, rows - 2, rows),
      zone("relegation", "Degradatie", "DEG", "red", rows - 1, rows, rows),
    ];
  }
  if (is(label, /Germany - Bundesliga$/i)) {
    return [
      zone("ucl", "Champions League", "CL", "blue", 1, 4, rows),
      zone("europe", "Europa League", "EL", "purple", 5, 5, rows),
      zone("conference", "Conference League", "UECL", "cyan", 6, 6, rows),
      zone("relegation_playoff", "Play-off degradatie", "NC", "orange", rows - 2, rows - 2, rows),
      zone("relegation", "Degradatie", "DEG", "red", rows - 1, rows, rows),
    ];
  }

  // Frankrijk
  if (is(label, /France - Ligue 2$/i)) {
    return [
      zone("promotion", "Promotie", "PRO", "green", 1, 2, rows),
      zone("playoffs", "Play-offs promotie", "PO", "amber", 3, 5, rows),
      zone("relegation", "Degradatie", "DEG", "red", rows - 1, rows, rows),
    ];
  }
  if (is(label, /France - Ligue 1$/i)) {
    return [
      zone("ucl", "Champions League", "CL", "blue", 1, 3, rows),
      zone("ucl_qualification", "CL-kwalificatie", "CL Q", "sky", 4, 4, rows),
      zone("europe", "Europa League", "EL", "purple", 5, 5, rows),
      zone("conference", "Conference League", "UECL", "cyan", 6, 6, rows),
      zone("relegation_playoff", "Play-off degradatie", "NC", "orange", rows - 2, rows - 2, rows),
      zone("relegation", "Degradatie", "DEG", "red", rows - 1, rows, rows),
    ];
  }

  // Nederland
  if (is(label, /Netherlands - Eerste Divisie$/i)) {
    return [
      zone("promotion", "Promotie", "PRO", "green", 1, 2, rows),
      zone("playoffs", "Play-offs promotie", "PO", "amber", 3, 8, rows),
    ];
  }
  if (is(label, /Netherlands - Eredivisie$/i)) {
    return [
      zone("ucl", "Champions League", "CL", "blue", 1, 2, rows),
      zone("europe", "Europa League kwalificatie", "EL", "purple", 3, 3, rows),
      zone("playoffs", "Play-offs Europees voetbal", "PO", "amber", 4, 7, rows),
      zone("relegation_playoff", "Nacompetitie", "NC", "orange", rows - 2, rows - 1, rows),
      zone("relegation", "Degradatie", "DEG", "red", rows, rows, rows),
    ];
  }

  // Overige competities in de catalogus (nog niet actief, maar wel bruikbaar
  // zodra ze worden aangezet).
  if (is(label, /Spain - LaLiga2$/i)) {
    return [
      zone("promotion", "Promotie", "PRO", "green", 1, 2, rows),
      zone("playoffs", "Play-offs promotie", "PO", "amber", 3, 6, rows),
      zone("relegation", "Degradatie", "DEG", "red", rows - 3, rows, rows),
    ];
  }
  if (is(label, /Spain - LaLiga$/i)) {
    return [
      zone("ucl", "Champions League", "CL", "blue", 1, 4, rows),
      zone("europe", "Europa League", "EL", "purple", 5, 5, rows),
      zone("conference", "Conference League", "UECL", "cyan", 6, 6, rows),
      zone("relegation", "Degradatie", "DEG", "red", rows - 2, rows, rows),
    ];
  }
  if (is(label, /Italy - Serie B$/i)) {
    return [
      zone("promotion", "Promotie", "PRO", "green", 1, 2, rows),
      zone("playoffs", "Play-offs promotie", "PO", "amber", 3, 8, rows),
      zone("relegation_playoff", "Play-out", "NC", "orange", rows - 4, rows - 4, rows),
      zone("relegation", "Degradatie", "DEG", "red", rows - 3, rows, rows),
    ];
  }
  if (is(label, /Italy - Serie A$/i)) {
    return [
      zone("ucl", "Champions League", "CL", "blue", 1, 4, rows),
      zone("europe", "Europa League", "EL", "purple", 5, 5, rows),
      zone("conference", "Conference League", "UECL", "cyan", 6, 6, rows),
      zone("relegation", "Degradatie", "DEG", "red", rows - 2, rows, rows),
    ];
  }
  if (is(label, /Portugal - Liga Portugal 2$/i)) {
    return [
      zone("promotion", "Promotie", "PRO", "green", 1, 2, rows),
      zone("playoffs", "Play-off promotie", "PO", "amber", 3, 3, rows),
      zone("relegation", "Degradatie", "DEG", "red", rows - 2, rows, rows),
    ];
  }
  if (is(label, /Portugal - Liga Portugal$/i)) {
    return [
      zone("ucl", "Champions League", "CL", "blue", 1, 2, rows),
      zone("europe", "Europa League", "EL", "purple", 3, 3, rows),
      zone("conference", "Conference League", "UECL", "cyan", 4, 4, rows),
      zone("relegation_playoff", "Play-off degradatie", "NC", "orange", rows - 2, rows - 2, rows),
      zone("relegation", "Degradatie", "DEG", "red", rows - 1, rows, rows),
    ];
  }
  if (is(label, /Belgium - Challenger Pro League$/i)) {
    return [
      zone("promotion", "Promotie", "PRO", "green", 1, 1, rows),
      zone("playoffs", "Play-offs promotie", "PO", "amber", 2, 5, rows),
      zone("relegation", "Degradatie", "DEG", "red", rows - 1, rows, rows),
    ];
  }
  if (is(label, /Belgium - Pro League$/i)) {
    return [
      zone("playoffs", "Champions play-offs", "PO1", "amber", 1, 6, rows),
      zone("relegation_playoff", "Degradatie play-offs", "PO3", "orange", rows - 1, rows, rows),
    ];
  }

  return genericZones(rows);
}

function competitionNotes(label) {
  if (is(label, /Netherlands - Eerste Divisie$/i)) {
    return ["De play-offplaatsen in de Eerste Divisie hangen ook samen met de periodetitels."];
  }
  if (is(label, /^europe\s*-/i)) {
    return ["Posities 1-8 gaan direct door; 9-24 spelen een play-offronde; 25-36 zijn uitgeschakeld."];
  }
  if (is(label, /Netherlands - Eredivisie$/i)) {
    return ["Posities 4 t/m 7 spelen play-offs om Europees voetbal; 16 en 17 spelen nacompetitie."];
  }
  if (is(label, /England - Championship$/i)) {
    return ["Posities 3 t/m 6 spelen play-offs om promotie."];
  }
  return [];
}

export function deriveStandingZones(label, rowsCount, format = "league") {
  const rows = Math.max(0, Number(rowsCount || 0));
  if (!rows) return { format, zones: [], notes: [] };
  // Een halve of pas gestarte tabel mag geen zones tonen die elkaar overlappen.
  if (rows < 10 && !isEuropean(label)) {
    return { format, zones: genericZones(rows), notes: [] };
  }
  const zones = isEuropean(label) ? europeanZones(rows) : competitionZones(label, rows);
  return { format, zones, notes: competitionNotes(label) };
}

export { ZONE_COLORS };
