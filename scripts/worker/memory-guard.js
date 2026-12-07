// Geheugentelemetrie voor de achtergrondjobs.
//
// De drie crashes (Live Score Refresh ~8 GB, Teamvormverrijking ~4 GB,
// dagelijkse voorspellingscontrole ~4 GB) waren achteraf alleen zichtbaar als
// "Process completed with exit code 1". Deze helper logt het werkelijke
// piekgeheugen, zodat een volgende regressie meteen aanwijsbaar is.

function toMb(bytes) {
  return Math.round(Number(bytes || 0) / 1024 / 1024);
}

/** Piek-RSS van dit proces in MB. Linux/macOS: kB, Windows: bytes. */
export function peakRssMb() {
  const usage = process.resourceUsage?.();
  if (!usage?.maxRSS) return null;
  // Node rapporteert maxRSS in kilobytes op elk platform, Windows inbegrepen.
  return Math.round(usage.maxRSS / 1024);
}

/** Logt huidige RSS/heap en geeft de meting terug. */
export function logMemory(label = "memory") {
  const usage = process.memoryUsage();
  console.log(
    `[memory] ${label}: rss=${toMb(usage.rss)}MB heapUsed=${toMb(usage.heapUsed)}MB heapTotal=${toMb(usage.heapTotal)}MB external=${toMb(usage.external)}MB`,
  );
  return usage;
}

/** Logt het piekgeheugen; bedoeld aan het einde van een job. */
export function logPeakMemory(label = "memory") {
  const peak = peakRssMb();
  if (peak == null) return null;
  const limitMb = Number(String(process.env.NODE_OPTIONS || "").match(/--max-old-space-size=(\d+)/)?.[1] || 0) || null;
  console.log(`[memory] ${label}: piek-rss=${peak}MB${limitMb ? ` heap-limiet=${limitMb}MB` : ""}`);
  return peak;
}
