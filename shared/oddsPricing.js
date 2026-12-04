// Prijsselectie over odds-providers. Puur en zonder I/O, zodat de
// voorspellingsketen en de controles dezelfde regel gebruiken en er
// unit-tests op kunnen staan.
//
// Waarom: de keten bevraagt meerdere providers (ODDS_PROVIDER_NAME 1/2/3,
// Sportmonks, The Odds API) maar nam tot nu toe de eerste bruikbare notering.
// De hoogste decimale prijs per uitkomst (line shopping) levert EV zonder het
// model te wijzigen.

export const MARKET_WEIGHT = Object.freeze({
  MARKET: "market",
  MODEL_ONLY: "model-only",
});

export function parseDecimalPrice(value) {
  const price = Number(value);
  if (!Number.isFinite(price) || price <= 1) return null;
  return price;
}

function quotePrice(quote) {
  return parseDecimalPrice(quote?.price ?? quote?.decimal ?? quote?.odds);
}

export function selectBestQuote(quotes = []) {
  let best = null;
  for (const quote of Array.isArray(quotes) ? quotes : []) {
    const price = quotePrice(quote);
    if (price === null) continue;
    if (!best || price > best.price) {
      best = {
        price,
        bookmaker: String(quote?.bookmaker || quote?.bookmakerName || quote?.provider || "unknown"),
        provider: quote?.provider ? String(quote.provider) : null,
      };
    }
  }
  return best;
}

export function priceSpread(quotes = []) {
  const prices = (Array.isArray(quotes) ? quotes : [])
    .map((quote) => quotePrice(quote))
    .filter((price) => price !== null);
  if (prices.length < 2) return 0;
  return Number((Math.max(...prices) - Math.min(...prices)).toFixed(3));
}

export function bestPricesByOutcome(quotes = []) {
  const grouped = {};
  for (const quote of Array.isArray(quotes) ? quotes : []) {
    const outcome = String(quote?.outcome || quote?.selection || "").trim().toLowerCase();
    if (!outcome) continue;
    (grouped[outcome] ||= []).push(quote);
  }
  const result = {};
  for (const [outcome, list] of Object.entries(grouped)) {
    const best = selectBestQuote(list);
    if (!best) continue;
    result[outcome] = { ...best, spread: priceSpread(list), quotes: list.length };
  }
  return result;
}

// Eén bron van waarheid voor de vraag of er marktgewicht mag worden toegepast.
// Zonder bruikbare notering is het antwoord model-only, nooit stilzwijgend
// "markt" op een ontbrekende prijs.
export function resolveMarketWeight(oddsResult) {
  const status = String(oddsResult?.status || "").toLowerCase();
  const quotes = Array.isArray(oddsResult?.quotes) ? oddsResult.quotes : [];
  const hasQuotes = quotes.length > 0 || Boolean(oddsResult?.odds);
  const marketAvailable = status === "available" || status === "partial";
  return marketAvailable && hasQuotes ? MARKET_WEIGHT.MARKET : MARKET_WEIGHT.MODEL_ONLY;
}
