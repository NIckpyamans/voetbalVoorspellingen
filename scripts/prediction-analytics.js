import { getApiFootballKey, getFootballDataApiKey, getOddsApiKey } from "./provider-env.js";

const CONFIDENCE_BUCKETS = [
  { key: "0-45", label: "laag <45%", min: 0, max: 0.45 },
  { key: "45-55", label: "45-55%", min: 0.45, max: 0.55 },
  { key: "55-65", label: "55-65%", min: 0.55, max: 0.65 },
  { key: "65-75", label: "65-75%", min: 0.65, max: 0.75 },
  { key: "75-100", label: "hoog 75%+", min: 0.75, max: 1.01 },
];

function numeric(value) {
  if (value == null || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function average(values, digits = 3) {
  const valid = values.map(numeric).filter((value) => value != null);
  if (!valid.length) return null;
  return Number((valid.reduce((sum, value) => sum + value, 0) / valid.length).toFixed(digits));
}

function percentile(values, target, digits = 2) {
  const valid = values.map(numeric).filter((value) => value != null).sort((a, b) => a - b);
  if (!valid.length) return null;
  const index = Math.min(valid.length - 1, Math.max(0, Math.ceil(valid.length * target) - 1));
  return Number(valid[index].toFixed(digits));
}

export function hitRate(hits, total) {
  return Number((Number(hits || 0) / Math.max(Number(total || 0), 1)).toFixed(3));
}

export function groupReviewsBy(items, getKey) {
  const groups = {};
  for (const item of items || []) {
    const key = String(getKey(item) || "unknown");
    if (!groups[key]) groups[key] = [];
    groups[key].push(item);
  }
  return groups;
}

// Eén bron voor de definities van de dekkings-KPI's. De API, het dashboard en
// de publieke Cijfers-pagina lezen deze labels en formules, zodat hetzelfde
// getal nergens anders wordt uitgelegd dan hier.
export const METRIC_DEFINITIONS = {
  oddsAtPrediction: {
    label: "Echte odds bij voorspelling",
    formula:
      "aandeel geëvalueerde voorspellingen met een volledige 1X2-quote (thuis, gelijk én uit) boven 1.01, vastgelegd vóór aftrap",
    denominator: "alle geëvalueerde voorspellingen",
  },
  oddsAtPredictionAny: {
    label: "Odds (deels bruikbaar)",
    formula: "aandeel met minimaal één quote boven 1.01; telt niet als bewijs voor ROI of CLV",
    denominator: "alle geëvalueerde voorspellingen",
  },
  clv: {
    label: "CLV-dekking",
    formula: "aandeel met een sluitkoers (closing odds) naast de odds bij voorspelling",
    denominator: "alle geëvalueerde voorspellingen",
  },
  snapshots: {
    label: "Snapshot-backed evaluaties",
    formula: "aandeel evaluaties uit een vastgelegde prediction snapshot in plaats van een herberekening achteraf",
    denominator: "alle geëvalueerde voorspellingen",
  },
  brier: {
    label: "Brier beschikbaar",
    formula: "aandeel met een Brier-score",
    denominator: "alle geëvalueerde voorspellingen",
  },
  logLoss: {
    label: "Log loss beschikbaar",
    formula: "aandeel met een log loss",
    denominator: "alle geëvalueerde voorspellingen",
  },
  roi: {
    label: "ROI beschikbaar",
    formula: "aandeel met een afgerekende ROI (uitslag plus odds)",
    denominator: "alle geëvalueerde voorspellingen",
  },
};

function hasCompleteOdds(item) {
  const odds = item?.oddsAtPrediction || item?.odds || null;
  if (!odds || typeof odds !== "object") return false;
  return ["home", "draw", "away"].every((field) => {
    const value = Number(odds[field]);
    return Number.isFinite(value) && value > 1.01;
  });
}

function hasUsableOdds(item) {
  const odds = item?.oddsAtPrediction || item?.odds || null;
  if (!odds || typeof odds !== "object") return false;
  return ["home", "draw", "away"].some((field) => {
    const value = Number(odds[field]);
    return Number.isFinite(value) && value > 1.01;
  });
}

function confidenceBucketFor(value) {
  const confidence = Math.max(0, Math.min(1, Number(value || 0)));
  return CONFIDENCE_BUCKETS.find((bucket) => confidence >= bucket.min && confidence < bucket.max) || CONFIDENCE_BUCKETS[0];
}

// Isotonic (monotone) kalibratiecurve uit de historische vertrouwensgroepen:
// pool adjacent violators, gewogen op het aantal wedstrijden. Zo wordt een
// bucket die 83% zegt maar 39% haalt naar beneden getrokken, en een bucket die
// 38% zegt maar 49% haalt juist omhoog — zonder de volgorde te veranderen.
export function buildIsotonicConfidenceCurve(buckets, options = {}) {
  const minMatches = Number(options.minMatches || 50);
  const strength = clamp(Number.isFinite(Number(options.strength)) ? Number(options.strength) : 1, 0, 1);
  if (options.enabled === false) {
    return { applied: false, points: [], sampleMatches: 0, method: "curve_disabled", minMatches, strength };
  }
  const points = (Array.isArray(buckets) ? buckets : [])
    .map((bucket) => ({
      key: String(bucket?.key || ""),
      x: numeric(bucket?.avgConfidence),
      y: numeric(bucket?.observedOutcomeRate),
      n: Number(bucket?.matches || 0),
    }))
    .filter((point) => point.x != null && point.y != null && point.n >= minMatches)
    .map((point) => ({ ...point, x: clamp(point.x, 0.02, 0.98), y: clamp(point.y, 0.02, 0.98) }))
    .sort((a, b) => a.x - b.x);

  if (!points.length) {
    return {
      applied: false,
      points: [],
      sampleMatches: 0,
      method: "insufficient_bucket_samples",
      minMatches,
      strength,
    };
  }

  const blocks = [];
  for (const point of points) {
    blocks.push({ x: point.x, y: point.y, n: point.n, keys: [point.key] });
    while (blocks.length > 1) {
      const last = blocks[blocks.length - 1];
      const previous = blocks[blocks.length - 2];
      if (previous.y <= last.y) break;
      blocks.splice(blocks.length - 2, 2, {
        x: (previous.x * previous.n + last.x * last.n) / (previous.n + last.n),
        y: (previous.y * previous.n + last.y * last.n) / (previous.n + last.n),
        n: previous.n + last.n,
        keys: [...previous.keys, ...last.keys],
      });
    }
  }

  const curvePoints = blocks.map((block) => ({
    x: Number(block.x.toFixed(3)),
    y: Number((block.x + (block.y - block.x) * strength).toFixed(3)),
    n: block.n,
    keys: block.keys,
  }));
  return {
    applied: true,
    points: curvePoints,
    sampleMatches: points.reduce((sum, point) => sum + point.n, 0),
    method: "isotonic_confidence_curve",
    minMatches,
    strength,
  };
}

export function interpolateCalibrationCurve(curve, probability) {
  const points = Array.isArray(curve?.points) ? curve.points : [];
  const x = clamp(Number(probability || 0), 0, 1);
  if (!points.length) return x;
  if (x <= points[0].x) return points[0].y;
  const last = points[points.length - 1];
  if (x >= last.x) return last.y;
  for (let index = 1; index < points.length; index += 1) {
    const right = points[index];
    const left = points[index - 1];
    if (x <= right.x) {
      const span = right.x - left.x;
      const ratio = span > 0 ? (x - left.x) / span : 0;
      return left.y + (right.y - left.y) * ratio;
    }
  }
  return last.y;
}

// Houdt de rangorde intact: alleen de dominante kans schuift naar de gemeten
// waarde, de rest wordt proportioneel bijgeschaald zodat de som 1 blijft.
function rescaleDominantProbability(probabilities, target) {
  const entries = [
    ["homeProb", probabilities.homeProb],
    ["drawProb", probabilities.drawProb],
    ["awayProb", probabilities.awayProb],
  ];
  const winnerKey = entries.slice().sort((a, b) => Number(b[1]) - Number(a[1]))[0][0];
  const restTotal = 1 - Number(probabilities[winnerKey] || 0);
  const restScale = restTotal > 0.000001 ? (1 - target) / restTotal : 0;
  const scaled = {};
  for (const [key, value] of entries) {
    scaled[key] = key === winnerKey ? target : Number(value || 0) * restScale;
  }
  const total = scaled.homeProb + scaled.drawProb + scaled.awayProb;
  return {
    homeProb: Number((scaled.homeProb / total).toFixed(4)),
    drawProb: Number((scaled.drawProb / total).toFixed(4)),
    awayProb: Number((scaled.awayProb / total).toFixed(4)),
  };
}

export function calibrateOutcomeProbabilities(probabilities, modelPerformance, options = {}) {
  const raw = {
    homeProb: Number(probabilities?.homeProb || 0),
    drawProb: Number(probabilities?.drawProb || 0),
    awayProb: Number(probabilities?.awayProb || 0),
  };
  const total = raw.homeProb + raw.drawProb + raw.awayProb;
  if (!Number.isFinite(total) || total <= 0) {
    return {
      probabilities: { homeProb: 0.3333, drawProb: 0.3333, awayProb: 0.3334 },
      applied: false,
      method: "fallback_normalization",
      reason: "Geen geldige 1X2-kansen om te kalibreren.",
    };
  }

  const normalized = {
    homeProb: raw.homeProb / total,
    drawProb: raw.drawProb / total,
    awayProb: raw.awayProb / total,
  };
  const reviewMatches = Number(modelPerformance?.overall?.matches || 0);
  const averageAbsoluteError = numeric(modelPerformance?.calibrationSummary?.averageAbsoluteError);
  if (reviewMatches < Number(options.minReviews || 40) || averageAbsoluteError == null) {
    return {
      probabilities: {
        homeProb: Number(normalized.homeProb.toFixed(4)),
        drawProb: Number(normalized.drawProb.toFixed(4)),
        awayProb: Number(normalized.awayProb.toFixed(4)),
      },
      applied: false,
      method: "insufficient_review_calibration",
      reviewMatches,
      averageAbsoluteError,
      reason: "Nog onvoldoende reviewdata voor probability shrinkage.",
    };
  }

  // Eerst de gemeten correctie: een monotone curve per vertrouwensgroep, en per
  // competitie zodra die genoeg duels heeft. De oude globale shrinkage blijft
  // alleen als vangnet wanneer er nog geen curve te bouwen is.
  const dominantProbability = Math.max(normalized.homeProb, normalized.drawProb, normalized.awayProb);
  const curveOptions = options.curveOptions || {};
  const segmentCurve = buildIsotonicConfidenceCurve(options.segmentPerformance?.calibrationBuckets, curveOptions);
  const globalCurve = buildIsotonicConfidenceCurve(modelPerformance?.calibrationBuckets, curveOptions);
  const activeCurve = segmentCurve.applied
    ? { ...segmentCurve, scope: "competition" }
    : globalCurve.applied
      ? { ...globalCurve, scope: "global" }
      : null;
  if (activeCurve) {
    const floor = clamp(Number.isFinite(Number(options.minTopProbability)) ? Number(options.minTopProbability) : 0.25, 0.05, 0.6);
    const ceiling = clamp(Number.isFinite(Number(options.maxTopProbability)) ? Number(options.maxTopProbability) : 0.95, 0.6, 0.99);
    const target = clamp(interpolateCalibrationCurve(activeCurve, dominantProbability), floor, ceiling);
    const shift = Number((target - dominantProbability).toFixed(4));
    return {
      probabilities: rescaleDominantProbability(normalized, target),
      applied: Math.abs(shift) >= 0.005,
      method: `isotonic_confidence_curve_${activeCurve.scope}`,
      reviewMatches,
      averageAbsoluteError,
      calibrationScope: activeCurve.scope,
      calibrationSampleMatches: activeCurve.sampleMatches,
      calibrationPoints: activeCurve.points,
      previousTopProbability: Number(dominantProbability.toFixed(4)),
      calibratedTopProbability: Number(target.toFixed(4)),
      shift,
      reason:
        Math.abs(shift) >= 0.005
          ? "Historische vertrouwensgroepen zijn systematisch te stellig of te voorzichtig; de dominante 1X2-kans is naar de gemeten uitkomst getrokken."
          : "De gemeten bucket-uitkomst ligt binnen de marge van de getoonde kans.",
    };
  }

  const topProbability = Math.max(normalized.homeProb, normalized.drawProb, normalized.awayProb);
  const highBucket = (modelPerformance?.calibrationBuckets || []).find((bucket) => bucket.key === "75-100");
  const highBucketError = highBucket?.matches >= 10 ? Number(highBucket.calibrationError || 0) : 0;
  const globalShrink = clamp((averageAbsoluteError - 0.08) * 0.45, 0, Number(options.maxShrinkage || 0.09));
  const highConfidenceShrink = topProbability >= 0.62 && highBucketError < -0.08
    ? clamp(Math.abs(highBucketError) * 0.12, 0, 0.035)
    : 0;
  const segment = options.segmentPerformance || null;
  const segmentMatches = Number(segment?.matches || 0);
  const segmentHitRate = numeric(segment?.probabilityOutcomeHitRate ?? segment?.outcomeHitRate);
  const segmentOverconfidence = segmentMatches >= Number(options.minSegmentMatches || 50) && segmentHitRate != null
    ? Math.max(0, topProbability - segmentHitRate)
    : 0;
  const segmentShrink = clamp(segmentOverconfidence * clamp(segmentMatches / 200, 0.25, 1) * 0.35, 0, 0.08);
  const shrinkage = clamp(globalShrink + highConfidenceShrink + segmentShrink, 0, Number(options.maxShrinkage || 0.16));
  if (shrinkage <= 0.001) {
    return {
      probabilities: {
        homeProb: Number(normalized.homeProb.toFixed(4)),
        drawProb: Number(normalized.drawProb.toFixed(4)),
        awayProb: Number(normalized.awayProb.toFixed(4)),
      },
      applied: false,
      method: "calibration_within_tolerance",
      reviewMatches,
      averageAbsoluteError,
      shrinkage: 0,
      reason: "Historische kalibratiefout blijft binnen de ingestelde marge.",
    };
  }

  const calibrated = {
    homeProb: normalized.homeProb * (1 - shrinkage) + (1 / 3) * shrinkage,
    drawProb: normalized.drawProb * (1 - shrinkage) + (1 / 3) * shrinkage,
    awayProb: normalized.awayProb * (1 - shrinkage) + (1 / 3) * shrinkage,
  };
  const calibratedTotal = calibrated.homeProb + calibrated.drawProb + calibrated.awayProb;
  return {
    probabilities: {
      homeProb: Number((calibrated.homeProb / calibratedTotal).toFixed(4)),
      drawProb: Number((calibrated.drawProb / calibratedTotal).toFixed(4)),
      awayProb: Number((calibrated.awayProb / calibratedTotal).toFixed(4)),
    },
    applied: true,
    method: segmentShrink > 0.001 ? "league_phase_empirical_shrinkage" : "review_based_probability_shrinkage",
    reviewMatches,
    averageAbsoluteError,
    shrinkage: Number(shrinkage.toFixed(4)),
    segmentMatches,
    segmentHitRate,
    segmentShrinkage: Number(segmentShrink.toFixed(4)),
    reason: "Backtest-kalibratie toont overconfidence; 1X2-kansen conservatief richting marktneutraal getrokken.",
  };
}

export function calibrateConfidenceWithBacktest(confidence, modelPerformance, options = {}) {
  const rawConfidence = clamp(Number(confidence || 0), 0, 1);
  const reviewMatches = Number(modelPerformance?.overall?.matches || 0);
  const bucket = confidenceBucketFor(rawConfidence);
  const bucketStats = (modelPerformance?.calibrationBuckets || []).find((item) => item.key === bucket.key) || null;
  const minBucketMatches = Number(options.minBucketMatches || 15);
  const confidenceCap = Number.isFinite(Number(options.confidenceCap)) ? Number(options.confidenceCap) : 0.93;
  const floor = Number.isFinite(Number(options.floor)) ? Number(options.floor) : 0.24;

  if (reviewMatches < Number(options.minReviews || 40) || !bucketStats || Number(bucketStats.matches || 0) < minBucketMatches) {
    return {
      rawConfidence: Number(rawConfidence.toFixed(3)),
      calibratedConfidence: Number(clamp(rawConfidence, floor, confidenceCap).toFixed(3)),
      applied: false,
      method: "insufficient_bucket_reviews",
      bucket: bucket.key,
      bucketMatches: Number(bucketStats?.matches || 0),
      reviewMatches,
      reason: "Niet genoeg historische reviews in deze confidencebucket.",
    };
  }

  const calibrationError = Number(bucketStats.calibrationError || 0);
  const sampleWeight = clamp(Number(bucketStats.matches || 0) / 80, 0.35, 1);
  const correction = clamp(calibrationError * (0.45 + sampleWeight * 0.25), -0.12, 0.07);
  const calibratedConfidence = clamp(rawConfidence + correction, floor, confidenceCap);
  return {
    rawConfidence: Number(rawConfidence.toFixed(3)),
    calibratedConfidence: Number(calibratedConfidence.toFixed(3)),
    applied: Math.abs(correction) >= 0.005,
    method: "confidence_bucket_backtest_calibration",
    bucket: bucket.key,
    bucketMatches: Number(bucketStats.matches || 0),
    avgBucketConfidence: bucketStats.avgConfidence,
    observedOutcomeRate: bucketStats.observedOutcomeRate,
    calibrationError,
    correction: Number(correction.toFixed(3)),
    reviewMatches,
    reason:
      correction < -0.005
        ? "Historische bucket is overconfident; confidence verlaagd."
        : correction > 0.005
          ? "Historische bucket presteert beter dan confidence; confidence licht verhoogd."
          : "Historische bucket ligt dicht genoeg bij de getoonde confidence.",
  };
}

export function summarizeReviewGroup(key, reviews) {
  const items = reviews || [];
  const matches = items.length;
  const exactHits = items.filter((item) => item.exactHit).length;
  const outcomeHits = items.filter((item) => item.outcomeHit).length;
  const probabilityHits = items.filter((item) => item.probabilityOutcomeHit).length;
  const bttsReviews = items.filter((item) => item.bttsHit != null);
  const over25Reviews = items.filter((item) => item.over25Hit != null);
  const totalGoalError = items.reduce((sum, item) => sum + Number(item.totalGoalError || 0), 0);
  const confidence = items.reduce((sum, item) => sum + Number(item.confidence || 0), 0);
  const modelAgreement = items.reduce((sum, item) => sum + Number(item.modelAgreement || 0), 0);
  const brierValues = items.map((item) => item.brierScore).filter((value) => numeric(value) != null);
  const logLossValues = items.map((item) => item.logLoss).filter((value) => numeric(value) != null);
  const roiValues = items.map((item) => item.roi).filter((value) => numeric(value) != null);
  const snapshotBacked = items.filter((item) => item.evaluationSource === "prediction_snapshot").length;
  const oddsReady = items.filter(hasUsableOdds).length;
  const leakageKnown = items.filter((item) => item.leakageGuard?.cutoffBeforeKickoff === true).length;
  return {
    key,
    matches,
    exactHitRate: hitRate(exactHits, matches),
    outcomeHitRate: hitRate(outcomeHits, matches),
    probabilityOutcomeHitRate: hitRate(probabilityHits, matches),
    bttsHitRate: hitRate(bttsReviews.filter((item) => item.bttsHit).length, bttsReviews.length),
    over25HitRate: hitRate(over25Reviews.filter((item) => item.over25Hit).length, over25Reviews.length),
    avgGoalError: Number((totalGoalError / Math.max(matches, 1)).toFixed(2)),
    avgConfidence: Number((confidence / Math.max(matches, 1)).toFixed(3)),
    avgModelAgreement: Number((modelAgreement / Math.max(matches, 1)).toFixed(3)),
    avgBrierScore: average(brierValues, 4),
    avgLogLoss: average(logLossValues, 4),
    roiTotal: roiValues.length ? Number(roiValues.reduce((sum, value) => sum + Number(value), 0).toFixed(4)) : null,
    metricCoverage: {
      brier: hitRate(brierValues.length, matches),
      logLoss: hitRate(logLossValues.length, matches),
      roi: hitRate(roiValues.length, matches),
      odds: hitRate(oddsReady, matches),
      oddsComplete: hitRate(items.filter(hasCompleteOdds).length, matches),
      snapshot: hitRate(snapshotBacked, matches),
      leakageCutoffKnown: hitRate(leakageKnown, matches),
    },
  };
}

export function buildCalibrationBuckets(reviews) {
  const groups = Object.fromEntries(CONFIDENCE_BUCKETS.map((bucket) => [bucket.key, { ...bucket, items: [] }]));
  for (const review of reviews || []) {
    const bucket = confidenceBucketFor(review?.confidence);
    groups[bucket.key].items.push(review);
  }

  return Object.values(groups).map((bucket) => {
    const items = bucket.items;
    const matches = items.length;
    const avgConfidence = average(items.map((item) => item.confidence), 3) ?? 0;
    const observedOutcomeRate = hitRate(items.filter((item) => item.probabilityOutcomeHit).length, matches);
    const observedWinnerRate = hitRate(items.filter((item) => item.outcomeHit).length, matches);
    const calibrationError = matches ? Number((observedOutcomeRate - avgConfidence).toFixed(3)) : null;
    return {
      key: bucket.key,
      label: bucket.label,
      matches,
      avgConfidence,
      observedOutcomeRate,
      observedWinnerRate,
      calibrationError,
      avgBrierScore: average(items.map((item) => item.brierScore), 4),
      avgLogLoss: average(items.map((item) => item.logLoss), 4),
    };
  });
}

function buildMetricCoverage(items) {
  const total = items.length;
  return {
    brier: hitRate(items.filter((item) => numeric(item.brierScore) != null).length, total),
    logLoss: hitRate(items.filter((item) => numeric(item.logLoss) != null).length, total),
    roi: hitRate(items.filter((item) => numeric(item.roi) != null).length, total),
    clv: hitRate(items.filter((item) => numeric(item.clv) != null).length, total),
    oddsAtPrediction: hitRate(items.filter(hasCompleteOdds).length, total),
    oddsAtPredictionAny: hitRate(items.filter(hasUsableOdds).length, total),
    snapshots: hitRate(items.filter((item) => item.evaluationSource === "prediction_snapshot").length, total),
  };
}

function buildLeakageSummary(items) {
  const total = items.length;
  const snapshotBacked = items.filter((item) => item.evaluationSource === "prediction_snapshot").length;
  const fallback = items.filter((item) => item.evaluationSource === "current_prediction_fallback").length;
  const cutoffKnown = items.filter((item) => item.leakageGuard?.cutoffBeforeKickoff === true).length;
  const highRisk = items.filter((item) => item.leakageGuard?.risk === "high").length;
  const sourceTimestampKnown = items.filter((item) => item.leakageGuard?.sourceTimestampsKnown).length;
  return {
    snapshotBacked,
    fallback,
    cutoffKnown,
    highRisk,
    sourceTimestampKnown,
    snapshotCoverage: hitRate(snapshotBacked, total),
    cutoffCoverage: hitRate(cutoffKnown, total),
    sourceTimestampCoverage: hitRate(sourceTimestampKnown, total),
  };
}

export function buildModelPerformanceFromReviews(reviews) {
  const items = Object.values(reviews || {});
  const byLeague = Object.entries(groupReviewsBy(items, (item) => item.league))
    .map(([key, group]) => summarizeReviewGroup(key, group))
    .sort((a, b) => b.matches - a.matches || b.outcomeHitRate - a.outcomeHitRate);
  const byPhase = Object.entries(groupReviewsBy(items, (item) => item.phaseBucket))
    .map(([key, group]) => summarizeReviewGroup(key, group))
    .sort((a, b) => b.matches - a.matches || b.outcomeHitRate - a.outcomeHitRate);
  const byModel = Object.entries(groupReviewsBy(items, (item) => item.modelName || "ensemble"))
    .map(([key, group]) => summarizeReviewGroup(key, group))
    .sort((a, b) => b.matches - a.matches || b.outcomeHitRate - a.outcomeHitRate);
  const byModelVersion = Object.entries(groupReviewsBy(items, (item) => item.modelVersion || "unknown"))
    .map(([key, group]) => summarizeReviewGroup(key, group))
    .sort((a, b) => b.matches - a.matches || b.outcomeHitRate - a.outcomeHitRate);
  // Per competitie een eigen curve, maar alleen bij genoeg duels: zo leunt een
  // kleine league niet op een curve die door andere competities is bepaald.
  for (const league of byLeague) {
    if (Number(league.matches || 0) >= 50) {
      league.calibrationBuckets = buildCalibrationBuckets(
        items.filter((item) => String(item.league || "unknown") === String(league.key))
      );
    }
  }

  const confidenceBuckets = Object.entries(
    groupReviewsBy(items, (item) => {
      const confidence = Number(item.confidence || 0);
      if (confidence >= 0.68) return "hoog";
      if (confidence >= 0.52) return "gemiddeld";
      return "laag";
    })
  )
    .map(([key, group]) => summarizeReviewGroup(key, group))
    .sort((a, b) => ({ hoog: 0, gemiddeld: 1, laag: 2 }[a.key] - { hoog: 0, gemiddeld: 1, laag: 2 }[b.key]));

  const overall = summarizeReviewGroup("overall", items);
  const calibrationBuckets = buildCalibrationBuckets(items);
  const calibrationError = average(
    calibrationBuckets.filter((bucket) => bucket.matches >= 5).map((bucket) => Math.abs(Number(bucket.calibrationError || 0))),
    3
  );
  // Rapporteer wat de kalibratiecorrectie doet, inclusief de verwachte
  // afwijking ná correctie. Dat is een in-sample projectie op dezelfde buckets;
  // het echte bewijs moet uit nieuwe (shadow-)voorspellingen komen.
  const calibrationCurve = buildIsotonicConfidenceCurve(calibrationBuckets, {});
  const projectedBuckets = calibrationBuckets
    .filter((bucket) => Number(bucket.matches || 0) >= 5 && numeric(bucket.avgConfidence) != null)
    .map((bucket) => {
      const correctedProbability = interpolateCalibrationCurve(calibrationCurve, bucket.avgConfidence);
      return {
        key: bucket.key,
        label: bucket.label,
        matches: bucket.matches,
        avgConfidence: bucket.avgConfidence,
        observedOutcomeRate: bucket.observedOutcomeRate,
        calibrationError: bucket.calibrationError,
        correctedProbability: Number(correctedProbability.toFixed(3)),
        correctedError: Number((correctedProbability - Number(bucket.observedOutcomeRate || 0)).toFixed(3)),
      };
    });
  const projectedAbsolutedError = average(
    projectedBuckets.map((bucket) => Math.abs(bucket.correctedError)),
    3
  );
  const calibrationCorrection = {
    applied:
      calibrationCurve.applied &&
      projectedAbsolutedError != null &&
      calibrationError != null &&
      projectedAbsolutedError <= calibrationError,
    method: calibrationCurve.method,
    scope: "global",
    minimumSamplePerBucket: calibrationCurve.minMatches,
    sampleMatches: calibrationCurve.sampleMatches,
    points: calibrationCurve.points,
    projectedAbsoluteError: projectedAbsolutedError,
    projectedBuckets,
    acceptance: {
      target: 0.05,
      minimumSamplePerBucket: 50,
      meetsTarget: projectedAbsolutedError != null && projectedAbsolutedError <= 0.05,
      note: "In-sample projectie op dezelfde buckets; bewijs volgt uit shadow-evaluatie van nieuwe voorspellingen.",
    },
  };

  const probabilityLayerBetter = Number(overall.probabilityOutcomeHitRate || 0) > Number(overall.outcomeHitRate || 0) + 0.03;
  const modelComparisonStatus =
    byModel.length <= 1
      ? "Alle reviews staan nu op ensemble; losse submodellen worden nog niet apart als eigen model beoordeeld."
      : `Beste model in reviews: ${byModel[0]?.key || "onbekend"}.`;
  return {
    generatedAt: new Date().toISOString(),
    overall,
    byLeague: byLeague.slice(0, 24),
    byPhase,
    byModel,
    byModelVersion: byModelVersion.slice(0, 12),
    modelComparisonStatus,
    modelSelectionAdvice: probabilityLayerBetter
      ? "De 1X2-kanslaag scoort beter dan de uitkomst van de gekozen exacte score. Gebruik de scorematrix voor exacte score, maar laat winnaar/gelijk sterker door de 1X2-kanslaag bewaken."
      : "De huidige ensemble-selectie ligt voldoende in lijn met de 1X2-kanslaag.",
    confidenceBuckets,
    calibrationBuckets,
    calibrationSummary: {
      averageAbsoluteError: calibrationError,
      calibrationCorrection,
      status: calibrationError == null ? "unknown" : calibrationError <= 0.08 ? "goed" : calibrationError <= 0.14 ? "matig" : "zwak",
    },
    metricCoverage: buildMetricCoverage(items),
    metricDefinitions: METRIC_DEFINITIONS,
    weakestLeagues: byLeague
      .filter((item) => item.matches >= 5)
      .sort((a, b) => a.outcomeHitRate - b.outcomeHitRate || b.avgGoalError - a.avgGoalError)
      .slice(0, 8),
    summary:
      items.length > 0
        ? `Modelperformance: ${Math.round(overall.outcomeHitRate * 100)}% winnaar/gelijk, ${Math.round(overall.exactHitRate * 100)}% exacte score, Brier ${overall.avgBrierScore ?? "n.v.t."}, log loss ${overall.avgLogLoss ?? "n.v.t."}. ${modelComparisonStatus}`
        : "Nog geen modelperformance beschikbaar.",
  };
}

export function buildBacktestSummaryFromReviews(reviews) {
  const items = Object.values(reviews || {});
  const byMonth = Object.entries(
    groupReviewsBy(items, (item) => String(item.date || "").slice(0, 7) || "unknown")
  )
    .map(([key, group]) => summarizeReviewGroup(key, group))
    .sort((a, b) => String(b.key).localeCompare(String(a.key)));
  const topExactPicks = items.filter((item) => item.topExactScorePick);
  const nonTopExactPicks = items.filter((item) => !item.topExactScorePick);
  const highConfidence = items.filter((item) => Number(item.confidence || 0) >= 0.68);
  const lowConfidence = items.filter((item) => Number(item.confidence || 0) < 0.52);
  const snapshotBacked = items.filter((item) => item.evaluationSource === "prediction_snapshot");
  const fallback = items.filter((item) => item.evaluationSource !== "prediction_snapshot");
  const oddsReady = items.filter(hasUsableOdds);
  const calibrationBuckets = buildCalibrationBuckets(items);
  const latestWindow = byMonth[0] || null;
  return {
    generatedAt: new Date().toISOString(),
    windows: byMonth.slice(0, 18),
    strategies: [
      summarizeReviewGroup("top-5 exact-score picks", topExactPicks),
      summarizeReviewGroup("overige voorspellingen", nonTopExactPicks),
      summarizeReviewGroup("hoog vertrouwen", highConfidence),
      summarizeReviewGroup("laag vertrouwen", lowConfidence),
      summarizeReviewGroup("snapshot-backed", snapshotBacked),
      summarizeReviewGroup("fallback reviews", fallback),
      summarizeReviewGroup("odds-ready reviews", oddsReady),
    ],
    calibrationBuckets,
    leakageSummary: buildLeakageSummary(items),
    metricCoverage: buildMetricCoverage(items),
    metricDefinitions: METRIC_DEFINITIONS,
    latestWindow,
    summary:
      items.length > 0
        ? `Backtest uit opgeslagen reviews: ${items.length} wedstrijden, laatste venster ${latestWindow?.key || "onbekend"}, Brier ${latestWindow?.avgBrierScore ?? "n.v.t."}.`
        : "Nog geen backtestdata beschikbaar.",
  };
}

function collectPredictionRecords(store, todayKey) {
  const matches = Array.isArray(store.matches?.[todayKey]) ? store.matches[todayKey] : [];
  const predictions = Array.isArray(store.predictions?.[todayKey]) ? store.predictions[todayKey] : [];
  const predictionByMatch = new Map(predictions.map((prediction) => [prediction.matchId, prediction]));
  return matches.map((match) => ({
    match,
    prediction: predictionByMatch.get(match.id) || null,
  }));
}

function sourceTimestampCoverageForRecord(match, prediction) {
  const explicit = numeric(prediction?.featureSourceMetadata?.coverage?.timestampCoverage);
  if (explicit != null) return explicit;
  const sourceAsOf = prediction?.sourceAsOf || match?.sourceAsOf || {};
  const keys = ["fixture", "h2h", "homeForm", "awayForm", "standings", "marketProfile", "lineups", "referee"];
  const relevant = keys.filter((key) => sourceAsOf[key] != null);
  if (!relevant.length) return null;
  return Number((relevant.length / keys.length).toFixed(3));
}

function summarizeCompletenessGroup(key, records) {
  const scores = records
    .map(({ match, prediction }) => numeric(prediction?.dataCompletenessScore ?? prediction?.dataCompleteness?.score ?? match?.dataCompletenessScore ?? match?.dataCompleteness?.score))
    .filter((value) => value != null);
  const missingCounts = {};
  for (const { match, prediction } of records) {
    const missing = prediction?.dataCompleteness?.missing || match?.dataCompleteness?.missing || [];
    for (const reason of missing) missingCounts[reason] = Number(missingCounts[reason] || 0) + 1;
  }
  return {
    key,
    matches: records.length,
    averageScore: average(scores, 3),
    p25Score: percentile(scores, 0.25, 3),
    lowCompleteness: records.filter(({ match, prediction }) => Number(prediction?.dataCompletenessScore ?? prediction?.dataCompleteness?.score ?? match?.dataCompletenessScore ?? 0) < 0.58).length,
    topMissing: Object.entries(missingCounts)
      .sort((a, b) => Number(b[1]) - Number(a[1]))
      .slice(0, 5)
      .map(([reason, count]) => ({ reason, count: Number(count) })),
  };
}

export function buildDataCompletenessAudit(store, todayKey) {
  const records = collectPredictionRecords(store, todayKey);
  const total = Math.max(records.length, 1);
  const fieldChecks = {
    h2h: ({ match, prediction }) => Number(prediction?.h2h?.played || match?.h2h?.played || 0) > 0,
    form: ({ prediction }) => Number(prediction?.homeTeamProfile?.matches || prediction?.homeRecent?.gamesPlayed || 0) > 0,
    standings: ({ match, prediction }) => Number(prediction?.homePos || match?.homePos || 0) > 0 && Number(prediction?.awayPos || match?.awayPos || 0) > 0,
    teamIdentity: ({ match, prediction }) =>
      !!(
        (prediction?.teamIdentity?.home?.key || match?.teamIdentity?.home?.key || prediction?.homeTeam || match?.homeTeamName) &&
        (prediction?.teamIdentity?.away?.key || match?.teamIdentity?.away?.key || prediction?.awayTeam || match?.awayTeamName)
      ),
    providerTeamIds: ({ match }) => !!(match?.homeTeamId && match?.awayTeamId),
    xgShots: ({ match, prediction }) =>
      !!prediction?.homeTeamProfile?.xG ||
      !!match?.homeSeasonStats?.xG ||
      match?.homeSeasonStats?.externalSources?.includes?.("Understat") ||
      match?.homeSeasonStats?.externalSources?.includes?.("FBref"),
    marketProfile: ({ match, prediction }) => !!(prediction?.marketCalibration || match?.marketCalibration),
    liveOdds: ({ prediction }) => hasUsableOdds(prediction),
    lineups: ({ match, prediction }) => !!(prediction?.lineupSummary?.confirmed || match?.lineupSummary?.confirmed),
    lineupStatusKnown: ({ match, prediction }) => !!(prediction?.lineupStatus || match?.lineupStatus),
    referee: ({ match, prediction }) => Number(prediction?.refereeProfile?.matches || match?.refereeProfile?.matches || 0) > 0,
    refereeStatusKnown: ({ match, prediction }) => !!(prediction?.refereeStatus || match?.refereeStatus),
    sourceMetadata: ({ prediction }) => !!prediction?.featureSourceMetadata,
  };
  const coverage = Object.fromEntries(
    Object.entries(fieldChecks).map(([field, check]) => [field, hitRate(records.filter(check).length, total)])
  );
  const missingReasons = {};
  for (const { match, prediction } of records) {
    const missing = prediction?.dataCompleteness?.missing || match?.dataCompleteness?.missing || [];
    for (const reason of missing) missingReasons[reason] = Number(missingReasons[reason] || 0) + 1;
  }
  const scores = records
    .map(({ match, prediction }) => numeric(prediction?.dataCompletenessScore ?? prediction?.dataCompleteness?.score ?? match?.dataCompletenessScore ?? match?.dataCompleteness?.score))
    .filter((value) => value != null);
  const sourceTimestampCoverageValues = records
    .map(({ match, prediction }) => sourceTimestampCoverageForRecord(match, prediction))
    .filter((value) => value != null);
  const byLeague = Object.entries(groupReviewsBy(records, ({ match, prediction }) => prediction?.league || match?.league || "unknown"))
    .map(([key, group]) => summarizeCompletenessGroup(key, group))
    .sort((a, b) => (a.averageScore ?? 0) - (b.averageScore ?? 0));
  const lowCompletenessMatches = records
    .filter(({ match, prediction }) => Number(prediction?.dataCompletenessScore ?? prediction?.dataCompleteness?.score ?? match?.dataCompletenessScore ?? 0) < 0.58)
    .slice(0, 8)
    .map(({ match, prediction }) => ({
      matchId: match?.id || prediction?.matchId || null,
      league: prediction?.league || match?.league || null,
      homeTeam: prediction?.homeTeam || match?.homeTeamName || null,
      awayTeam: prediction?.awayTeam || match?.awayTeamName || null,
      score: Number((prediction?.dataCompletenessScore ?? prediction?.dataCompleteness?.score ?? match?.dataCompletenessScore ?? 0).toFixed?.(3) || 0),
      missing: prediction?.dataCompleteness?.missing || match?.dataCompleteness?.missing || [],
    }));
  return {
    generatedAt: new Date().toISOString(),
    date: todayKey,
    matches: records.length,
    averageScore: average(scores, 3),
    p25Score: percentile(scores, 0.25, 3),
    coverage,
    sourceTimestampCoverage: average(sourceTimestampCoverageValues, 3),
    missingReasons: Object.entries(missingReasons)
      .sort((a, b) => Number(b[1]) - Number(a[1]))
      .map(([reason, count]) => ({ reason, count: Number(count), coverageGap: hitRate(Number(count), total) })),
    lowCompletenessMatches,
    weakestLeagues: byLeague.slice(0, 8),
    summary:
      records.length > 0
        ? `Datacompleetheid vandaag: ${Math.round(Number(average(scores, 3) || 0) * 100)}%, laagste kwart ${Math.round(Number(percentile(scores, 0.25, 3) || 0) * 100)}%.`
        : "Geen wedstrijden voor datacompleetheid-audit.",
  };
}

export function buildOddsIntegrationReadiness(store, todayKey) {
  const todayPredictions = Array.isArray(store.predictions?.[todayKey]) ? store.predictions[todayKey] : [];
  const snapshots = Object.values(store.predictionSnapshots || {});
  const reviews = Object.values(store.postMatchReviews || {});
  const configuredProviders = [
    process.env.ODDS_API_KEY || process.env.THE_ODDS_API_KEY ? "the-odds-api" : null,
    getApiFootballKey() ? "api-football" : null,
    process.env.ODDS_API_URL_TEMPLATE ? "custom-url-template" : null,
    getFootballDataApiKey() ? "football-data.org" : null,
  ].filter(Boolean);
  const envStatus = {
    ODDS_PROVIDER_NAME: !!process.env.ODDS_PROVIDER_NAME,
    ODDS_API_URL_TEMPLATE: !!process.env.ODDS_API_URL_TEMPLATE,
    ODDS_API_KEY: !!process.env.ODDS_API_KEY,
    THE_ODDS_API_KEY: !!process.env.THE_ODDS_API_KEY,
    API_KEY_API_FOOTBALL: !!getApiFootballKey(),
    FOOTBALL_DATA_TOKEN: !!getFootballDataApiKey(),
    API_KEY_FOOTBALL_DATA: !!process.env.API_KEY_FOOTBALL_DATA,
  };
  const urlTemplateReady = !!process.env.ODDS_API_URL_TEMPLATE;
  const keyReady = !!getOddsApiKey();
  const providerNameReady = !!process.env.ODDS_PROVIDER_NAME || keyReady || urlTemplateReady;
  const requiredFields = [
    "provider",
    "bookmaker",
    "market",
    "home",
    "draw",
    "away",
    "capturedAt",
    "closingHome",
    "closingDraw",
    "closingAway",
    "closingCapturedAt",
  ];
  return {
    generatedAt: new Date().toISOString(),
    date: todayKey,
    providerConfigured: configuredProviders.length > 0,
    configuredProviders,
    configurationStatus:
      providerNameReady && urlTemplateReady && keyReady
        ? "ready_for_live_pre_match_odds"
        : keyReady && !urlTemplateReady
          ? "api_key_without_url_template"
          : urlTemplateReady && !keyReady
            ? "url_template_without_api_key"
            : "credentials_needed",
    envStatus,
    environmentVariables: ["ODDS_PROVIDER_NAME", "ODDS_API_URL_TEMPLATE", "ODDS_API_KEY", "THE_ODDS_API_KEY", "API_KEY_API_FOOTBALL", "FOOTBALL_DATA_TOKEN", "API_KEY_FOOTBALL_DATA"],
    requiredFields,
    currentCoverage: {
      predictions: hitRate(todayPredictions.filter(hasUsableOdds).length, todayPredictions.length),
      snapshots: hitRate(snapshots.filter(hasUsableOdds).length, snapshots.length),
      reviews: hitRate(reviews.filter(hasUsableOdds).length, reviews.length),
      historicalMarketOnly: hitRate(todayPredictions.filter((item) => item?.oddsStatus === "historical_market_profile_only").length, todayPredictions.length),
    },
    storageReady: {
      oddsStatus: todayPredictions.some((item) => typeof item?.oddsStatus === "string") || snapshots.some((item) => typeof item?.oddsStatus === "string"),
      roiStatus: reviews.some((item) => typeof item?.roiStatus === "string") || todayPredictions.some((item) => typeof item?.roiStatus === "string"),
      clvStatus: reviews.some((item) => typeof item?.clvStatus === "string") || todayPredictions.some((item) => typeof item?.clvStatus === "string"),
    },
    pipelineSteps: [
      "fetch pre-match 1X2 odds before kickoff",
      "store odds_at_prediction in immutable snapshot",
      "fetch or derive closing odds after market close",
      "settle ROI and CLV only after result",
      "exclude odds captured after cutoff from model input",
    ],
    nextAction: configuredProviders.length
      ? urlTemplateReady && keyReady
        ? "Provider staat klaar: controleer eerst een kleine wedstrijddag en bewaar closing odds apart."
        : "Maak de odds-secret flow compleet: ODDS_API_URL_TEMPLATE plus ODDS_API_KEY/THE_ODDS_API_KEY/API_KEY_API_FOOTBALL zijn samen nodig."
      : "Kies of configureer eerst een echte oddsprovider; historische football-data.co.uk profielen blijven alleen calibratie-input.",
  };
}
