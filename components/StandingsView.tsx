import React, { useEffect, useMemo, useState } from "react";
import KnockoutBracket, { type KnockoutBracketData } from "./KnockoutBracket";

interface TeamRecentMatch {
  matchId: string;
  date: string;
  league: string | null;
  homeTeam: string;
  awayTeam: string;
  venue: "home" | "away";
  opponent: string;
  result: "W" | "D" | "L" | null;
  predictedScore: string | null;
  actualScore: string | null;
  predictedOutcome: string | null;
  probabilityOutcome: string | null;
  actualOutcome: string | null;
  outcomeHit: boolean | null;
  topPickHit: boolean | null;
  exactHit: boolean | null;
  goalError: number | null;
  confidence: number | null;
}

interface TeamRecentSummary {
  matches: number;
  available: number;
  outcomeHits: number;
  outcomeEvaluated: number;
  outcomePct: number;
  exactHits: number;
  exactEvaluated: number;
  exactPct: number;
  topPickHits: number;
  topPickEvaluated: number;
  topPickPct: number;
}

interface TeamRecentReport {
  ok: boolean;
  team?: string;
  league?: string | null;
  matches?: TeamRecentMatch[];
  summary?: TeamRecentSummary | null;
  error?: string;
}

interface SelectedStandingTeam {
  team: string;
  league: string;
}

interface StandingRow {
  pos: number;
  team: string;
  teamId: string;
  p: number;
  w: number;
  d: number;
  l: number;
  gf: number;
  ga: number;
  pts: number;
}

interface StandingMetaZone {
  key: string;
  label: string;
  short?: string;
  color: string;
  from: number;
  to: number;
}

interface LeagueStanding {
  label: string;
  rows: StandingRow[];
  updated: number;
  source?: string;
  sources?: Array<{
    source: string;
    rows?: number;
    totalPlayed?: number;
    liveApplied?: number;
  }>;
  liveOverlay?: {
    applied?: number;
    liveApplied?: number;
    updated?: number;
  };
  lastResultDate?: string | null;
  meta?: {
    format?: string;
    zones?: StandingMetaZone[];
    notes?: string[];
  };
}

interface KnockoutItem {
  league: string;
  roundLabel?: string | null;
  stakes?: string | null;
  matchId: string;
  kickoff?: string | null;
  homeTeamName: string;
  awayTeamName: string;
  aggregate?: any;
  score?: string | null;
  status?: string;
}

interface CupSheet {
  league: string;
  rounds: Record<string, KnockoutItem[]>;
}

interface DatabaseSeasonTeam {
  clubId: string;
  clubName: string;
  entryReason: string;
  previousLevel?: number | null;
  previousStandingPosition?: number | null;
  previousStandingPoints?: number | null;
  previousStandingSource?: string | null;
  currentLevel?: number | null;
  status?: string;
}

interface DatabaseSeasonTransition {
  key: string;
  competitionId: string;
  competitionName?: string;
  countryName?: string;
  level?: number | null;
  seasonId: string;
  yearLabel?: string;
  teams: DatabaseSeasonTeam[];
  promoted: DatabaseSeasonTeam[];
  relegated: DatabaseSeasonTeam[];
  retained: DatabaseSeasonTeam[];
  newOrPromoted: DatabaseSeasonTeam[];
}

interface DatabaseSeasonOverview {
  databaseConfigured?: boolean;
  zeroStandings?: Array<{
    competitionId: string;
    competitionName?: string;
    countryName?: string;
    level?: number | null;
    seasonId: string;
    yearLabel?: string;
    rows: StandingRow[];
  }>;
  transitions?: DatabaseSeasonTransition[];
  error?: string;
}

interface CompetitionCoverageMetric {
  count: number;
  pct: number;
}

interface CoverageRepairRequest {
  request_id?: string;
  status?: "pending" | "running" | "completed" | "failed";
  requested_at?: string;
  started_at?: string | null;
  completed_at?: string | null;
  attempts?: number;
  last_error?: string | null;
}

interface CompetitionCoverage {
  label: string;
  competitionId?: string;
  competitionName?: string;
  countryName?: string;
  matches: number;
  weather: CompetitionCoverageMetric;
  h2h: CompetitionCoverageMetric;
  xg: CompetitionCoverageMetric;
  oddsHistory: CompetitionCoverageMetric;
  seasonReset: CompetitionCoverageMetric;
  missing?: Record<string, Array<{
    matchId: string;
    date?: string;
    homeTeam: string;
    awayTeam: string;
  }>>;
}

const ZONE_STYLES: Record<string, { bar: string; row: string; chip: string; dot: string }> = {
  green: {
    bar: "border-l-emerald-400",
    row: "bg-emerald-500/[0.06]",
    chip: "border-emerald-400/25 bg-emerald-500/15 text-emerald-200",
    dot: "bg-emerald-400",
  },
  blue: {
    bar: "border-l-blue-500",
    row: "bg-blue-500/[0.07]",
    chip: "border-blue-400/25 bg-blue-500/15 text-blue-200",
    dot: "bg-blue-500",
  },
  sky: {
    bar: "border-l-sky-400",
    row: "bg-sky-500/[0.06]",
    chip: "border-sky-400/25 bg-sky-500/15 text-sky-200",
    dot: "bg-sky-400",
  },
  purple: {
    bar: "border-l-violet-500",
    row: "bg-violet-500/[0.06]",
    chip: "border-violet-400/25 bg-violet-500/15 text-violet-200",
    dot: "bg-violet-500",
  },
  cyan: {
    bar: "border-l-cyan-400",
    row: "bg-cyan-500/[0.06]",
    chip: "border-cyan-400/25 bg-cyan-500/15 text-cyan-200",
    dot: "bg-cyan-400",
  },
  amber: {
    bar: "border-l-amber-400",
    row: "bg-amber-500/[0.06]",
    chip: "border-amber-400/25 bg-amber-500/15 text-amber-200",
    dot: "bg-amber-400",
  },
  orange: {
    bar: "border-l-orange-500",
    row: "bg-orange-500/[0.06]",
    chip: "border-orange-400/25 bg-orange-500/15 text-orange-200",
    dot: "bg-orange-500",
  },
  red: {
    bar: "border-l-rose-500",
    row: "bg-rose-500/[0.06]",
    chip: "border-rose-400/25 bg-rose-500/15 text-rose-200",
    dot: "bg-rose-500",
  },
  slate: {
    bar: "border-l-slate-700",
    row: "",
    chip: "border-slate-700 bg-slate-800 text-slate-300",
    dot: "bg-slate-600",
  },
};

function zoneStyle(color?: string) {
  return ZONE_STYLES[String(color || "").toLowerCase()] || ZONE_STYLES.slate;
}

function scoreLoser(item: KnockoutItem) {
  const aggregate = item.aggregate;
  if (!aggregate?.active || !aggregate.aggregateScore) return null;
  if (!aggregate.leader) return null;
  return aggregate.leader === item.homeTeamName ? item.awayTeamName : item.homeTeamName;
}

function roundWeight(round: string) {
  const text = String(round || "").toLowerCase();
  if (text.includes("final")) return 90;
  if (text.includes("semi")) return 80;
  if (text.includes("quarter")) return 70;
  if (text.includes("acht")) return 60;
  if (text.includes("round of 16")) return 60;
  if (text.includes("laatste 16")) return 60;
  if (text.includes("play-off")) return 50;
  if (text.includes("32")) return 40;
  return 10;
}

function buildRouteHint(items: KnockoutItem[], index: number) {
  if (items.length < 2) return null;
  const pairStart = Math.floor(index / 2) * 2;
  const siblingIndex = index % 2 === 0 ? pairStart + 1 : pairStart;
  const sibling = items[siblingIndex];
  if (!sibling || sibling.matchId === items[index].matchId) return null;
  return `Bij winst tegen winnaar van ${sibling.homeTeamName} vs ${sibling.awayTeamName}`;
}

function nextRoundLabel(rounds: string[], currentIndex: number) {
  if (currentIndex >= rounds.length - 1) return null;
  return rounds[currentIndex + 1];
}

const HIDDEN_STANDINGS_KEY = "footyai-hidden-standings";
const FAVORITE_STANDING_KEY = "footyai-favorite-standing";
const DEFAULT_FAVORITE_STANDING_LABEL = "Netherlands - Eredivisie";

function readHiddenStandings() {
  if (typeof window === "undefined") return [];
  try {
    const parsed = JSON.parse(window.localStorage.getItem(HIDDEN_STANDINGS_KEY) || "[]");
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

function readFavoriteStanding() {
  if (typeof window === "undefined") return DEFAULT_FAVORITE_STANDING_LABEL;
  try {
    return window.localStorage.getItem(FAVORITE_STANDING_KEY) || DEFAULT_FAVORITE_STANDING_LABEL;
  } catch {
    return DEFAULT_FAVORITE_STANDING_LABEL;
  }
}

function sourceLabel(source?: string) {
  const value = String(source || "").toLowerCase();
  if (value.includes("live-match-overlay")) return "Live berekend";
  if (value.includes("competition-catalog-zero")) return "Seizoensstart (0-stand)";
  if (value.includes("football-data")) return "football-data.co.uk";
  if (value.includes("openfootball")) return "openfootball";
  if (value.includes("openligadb")) return "OpenLigaDB";
  if (value.includes("sofascore")) return "Sofascore";
  return source || "cache";
}

function databaseFallbackMessage(error?: string) {
  const value = String(error || "");
  if (/\b402\b|data transfer quota|exceeded the data transfer/i.test(value)) {
    return "Neon heeft tijdelijk geen datatransfer beschikbaar. De volledige clublijst blijft zichtbaar; de stand bevat alleen opgeslagen, bronbevestigde uitslagen. Ontbrekende wedstrijden blijven op 0 totdat een bron ze bevestigt.";
  }
  return "Database-seizoensdetails zijn tijdelijk niet beschikbaar. De stand wordt opgebouwd uit de competitiecatalogus en uitsluitend bronbevestigde, opgeslagen uitslagen.";
}

function normalizeLeagueLabel(value?: string) {
  return String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function reasonLabel(reason?: string) {
  if (reason === "promoted") return "Gepromoveerd";
  if (reason === "relegated") return "Gedegradeerd";
  if (reason === "new_or_promoted") return "Nieuw/promotie";
  return "Behoud";
}

function coverageTone(pct?: number) {
  const value = Number(pct || 0);
  if (value >= 75) return "border-emerald-500/20 bg-emerald-500/10 text-emerald-200";
  if (value >= 35) return "border-amber-500/20 bg-amber-500/10 text-amber-200";
  if (value > 0) return "border-sky-500/20 bg-sky-500/10 text-sky-200";
  return "border-slate-700 bg-slate-800/70 text-slate-400";
}

function outcomeLabel(code?: string | null) {
  if (code === "H") return "Thuis";
  if (code === "A") return "Uit";
  if (code === "D") return "Gelijk";
  return "-";
}

function hitClasses(hit?: boolean | null) {
  if (hit === true) return "border-emerald-500/30 bg-emerald-500/10 text-emerald-200";
  if (hit === false) return "border-rose-500/30 bg-rose-500/10 text-rose-200";
  return "border-slate-700 bg-slate-800/70 text-slate-400";
}

function percentageTone(value?: number) {
  const pct = Number(value || 0);
  if (pct >= 60) return "border-emerald-500/25 bg-emerald-500/10 text-emerald-100";
  if (pct >= 40) return "border-amber-500/25 bg-amber-500/10 text-amber-100";
  return "border-rose-500/25 bg-rose-500/10 text-rose-100";
}

const StandingsView: React.FC = () => {
  const [standings, setStandings] = useState<Record<string, LeagueStanding>>({});
  const [cupSheets, setCupSheets] = useState<Record<string, CupSheet>>({});
  const [knockoutBrackets, setKnockoutBrackets] = useState<Record<string, KnockoutBracketData>>({});
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState<"league" | "cup">("league");
  const [selectedLeague, setSelectedLeague] = useState<string | null>(null);
  const [selectedCup, setSelectedCup] = useState<string | null>(null);
  const [hiddenLeagueLabels, setHiddenLeagueLabels] = useState<string[]>(readHiddenStandings);
  const [showLeagueManager, setShowLeagueManager] = useState(true);
  const [favoriteStandingLabel, setFavoriteStandingLabel] = useState<string>(readFavoriteStanding);
  const [databaseSeasonOverview, setDatabaseSeasonOverview] = useState<DatabaseSeasonOverview | null>(null);
  const [databaseCoverageByCompetition, setDatabaseCoverageByCompetition] = useState<CompetitionCoverage[]>([]);
  const [selectedCoverageKey, setSelectedCoverageKey] = useState<string | null>(null);
  const [coverageRepairStatus, setCoverageRepairStatus] = useState<string | null>(null);
  const [coverageRepairRequest, setCoverageRepairRequest] = useState<CoverageRepairRequest | null>(null);
  const [selectedTeam, setSelectedTeam] = useState<SelectedStandingTeam | null>(null);
  const [teamRecent, setTeamRecent] = useState<TeamRecentReport | null>(null);
  const [teamRecentLoading, setTeamRecentLoading] = useState(false);
  const [teamRecentError, setTeamRecentError] = useState<string | null>(null);

  const openTeamPanel = (row: StandingRow, league: string) => {
    setSelectedTeam({ team: row.team, league });
  };

  const closeTeamPanel = () => setSelectedTeam(null);

  useEffect(() => {
    if (!selectedTeam) return;
    const controller = new AbortController();
    setTeamRecent(null);
    setTeamRecentError(null);
    setTeamRecentLoading(true);
    const query = new URLSearchParams({ team: selectedTeam.team, limit: "5" });
    if (selectedTeam.league) query.set("league", selectedTeam.league);
    fetch(`/api/history?${query.toString()}`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const data = await response.json().catch(() => ({}));
        if (!response.ok || data.ok === false) {
          throw new Error(data.error || `Wedstrijden ophalen mislukt (${response.status})`);
        }
        return data as TeamRecentReport;
      })
      .then((data) => setTeamRecent(data))
      .catch((error) => {
        if (error?.name !== "AbortError") setTeamRecentError(error?.message || "Wedstrijden ophalen mislukt");
      })
      .finally(() => setTeamRecentLoading(false));
    return () => controller.abort();
  }, [selectedTeam]);

  useEffect(() => {
    try {
      window.localStorage.setItem(HIDDEN_STANDINGS_KEY, JSON.stringify(hiddenLeagueLabels));
    } catch {
      // Local storage is optional; filters still work for the current session.
    }
  }, [hiddenLeagueLabels]);

  useEffect(() => {
    try {
      window.localStorage.setItem(FAVORITE_STANDING_KEY, favoriteStandingLabel);
      window.dispatchEvent(new Event("footyai-favorite-standing-change"));
    } catch {
      // Local storage is optional; favorite selection still works in session.
    }
  }, [favoriteStandingLabel]);

  useEffect(() => {
    fetch(`/api/standings?t=${Date.now()}`, { cache: "no-store" })
      .then((response) => response.json())
      .then((data) => {
        const nextStandings = data.standings || {};
        const nextCupSheets = data.cupSheets || {};
        const nextKnockoutBrackets = data.knockoutBrackets || {};
        setStandings(nextStandings);
        setCupSheets(nextCupSheets);
        setKnockoutBrackets(nextKnockoutBrackets);
        setDatabaseSeasonOverview(data.databaseSeasonOverview || null);
        setDatabaseCoverageByCompetition(Array.isArray(data.databaseCoverageByCompetition) ? data.databaseCoverageByCompetition : []);

        const standingKeys = Object.keys(nextStandings);
        const cupKeys = [...new Set([...Object.keys(nextCupSheets), ...Object.keys(nextKnockoutBrackets)])]
          .sort((a, b) => a.localeCompare(b));
        const preferredLeague =
          standingKeys.find((key) => String(nextStandings[key]?.label || key) === readFavoriteStanding()) ||
          standingKeys.find((key) => String(nextStandings[key]?.label || key) === DEFAULT_FAVORITE_STANDING_LABEL) ||
          standingKeys.find((key) => String(nextStandings[key]?.label || key).toLowerCase().includes("eredivisie")) ||
          standingKeys[0];
        if (preferredLeague) setSelectedLeague(preferredLeague);
        if (cupKeys.length > 0) {
          const withBracket = cupKeys.find((key) => (nextKnockoutBrackets[key]?.stages || []).some((stage: any) => (stage?.ties || []).length > 0));
          setSelectedCup(withBracket || cupKeys[0]);
        }
        if (standingKeys.length === 0 && cupKeys.length > 0) setMode("cup");
      })
      .finally(() => setLoading(false));
  }, []);

  const sortedLeagueKeys = useMemo(() => {
    const byLabel = new Map<string, string>();
    for (const key of Object.keys(standings)) {
      const label = String(standings[key]?.label || key);
      const currentKey = byLabel.get(label);
      const currentRows = currentKey ? standings[currentKey]?.rows?.length || 0 : 0;
      const nextRows = standings[key]?.rows?.length || 0;
      const prefersLabelKey = key.startsWith("label:") && !String(currentKey || "").startsWith("label:");
      if (!currentKey || prefersLabelKey || nextRows > currentRows) byLabel.set(label, key);
    }
    return [...byLabel.values()].sort((a, b) =>
      String(standings[a]?.label || "").localeCompare(String(standings[b]?.label || ""))
    );
  }, [standings]);

  const visibleLeagueKeys = useMemo(() => {
    const hidden = new Set(hiddenLeagueLabels);
    return sortedLeagueKeys.filter((key) => !hidden.has(String(standings[key]?.label || key)));
  }, [hiddenLeagueLabels, sortedLeagueKeys, standings]);

  const hiddenLeagueKeys = useMemo(() => {
    const hidden = new Set(hiddenLeagueLabels);
    return sortedLeagueKeys.filter((key) => hidden.has(String(standings[key]?.label || key)));
  }, [hiddenLeagueLabels, sortedLeagueKeys, standings]);

  const sortedCupKeys = useMemo(() => {
    const keys = new Set([...Object.keys(cupSheets), ...Object.keys(knockoutBrackets)]);
    return [...keys].sort((a, b) => {
      const aHasBracket = (knockoutBrackets[a]?.stages || []).some((stage) => (stage.ties || []).length > 0);
      const bHasBracket = (knockoutBrackets[b]?.stages || []).some((stage) => (stage.ties || []).length > 0);
      if (aHasBracket !== bHasBracket) return aHasBracket ? -1 : 1;
      return a.localeCompare(b);
    });
  }, [cupSheets, knockoutBrackets]);

  useEffect(() => {
    const selectable = visibleLeagueKeys.length > 0 ? visibleLeagueKeys : sortedLeagueKeys;
    if (selectable.length > 0 && (!selectedLeague || !selectable.includes(selectedLeague))) {
      setSelectedLeague(selectable[0]);
    }
  }, [selectedLeague, sortedLeagueKeys, visibleLeagueKeys]);

  useEffect(() => {
    setSelectedCoverageKey(null);
    setCoverageRepairStatus(null);
    setCoverageRepairRequest(null);
  }, [selectedLeague]);

  async function queueCoverageRepair() {
    if (!currentCoverage || !selectedCoverageKey) return;
    let writeToken = window.sessionStorage.getItem("footyai_write_token") || "";
    if (!writeToken) {
      writeToken = window.prompt("Voer het beheertoken in om een zware datarepair te starten.")?.trim() || "";
      if (!writeToken) {
        setCoverageRepairStatus("Repair niet gestart: beheertoken ontbreekt.");
        return;
      }
      window.sessionStorage.setItem("footyai_write_token", writeToken);
    }
    setCoverageRepairStatus("Repair-verzoek wordt ingepland...");
    try {
      const response = await fetch("/api/coverage-repair", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Write-Token": writeToken },
        body: JSON.stringify({
          category: selectedCoverageKey,
          competitionId: currentCoverage.competitionId || "",
          competitionLabel: currentCoverage.label || currentStanding?.label || "",
        }),
      });
      const result = await response.json();
      setCoverageRepairRequest(result?.request || null);
      setCoverageRepairStatus(result?.queued ? "Repair ingepland voor de volgende databatch." : result?.error || "Inplannen mislukt.");
    } catch {
      setCoverageRepairStatus("Inplannen mislukt; probeer het later opnieuw.");
    }
  }

  const currentStanding = selectedLeague ? standings[selectedLeague] : null;
  const isEuropeanCompetition = Boolean(
    currentStanding?.label?.startsWith("Europe -") || selectedLeague?.startsWith("Europe -")
  );
  const currentCup = selectedCup ? cupSheets[selectedCup] : null;
  const currentBracket = selectedCup ? knockoutBrackets[selectedCup] : null;
  const hasKnockoutBracket = Boolean(
    currentBracket?.stages?.some((stage) => (stage.ties || []).length > 0)
  );
  const currentSeasonTransition = useMemo(() => {
    if (!currentStanding || isEuropeanCompetition || !databaseSeasonOverview?.transitions?.length) return null;
    const target = normalizeLeagueLabel(currentStanding.label);
    return (
      databaseSeasonOverview.transitions.find((item) => {
        const labels = [
          item.competitionName,
          item.countryName && item.competitionName ? `${item.countryName} ${item.competitionName}` : null,
          item.countryName && item.competitionName ? `${item.countryName} - ${item.competitionName}` : null,
        ].map((label) => normalizeLeagueLabel(label || ""));
        return labels.some((label) => label && (target.includes(label) || label.includes(target)));
      }) || null
    );
  }, [currentStanding, databaseSeasonOverview, isEuropeanCompetition]);
  const currentZeroStanding = useMemo(() => {
    if (!currentStanding || isEuropeanCompetition || !databaseSeasonOverview?.zeroStandings?.length) return null;
    const target = normalizeLeagueLabel(currentStanding.label);
    return (
      databaseSeasonOverview.zeroStandings.find((item) => {
        const labels = [
          item.competitionName,
          item.countryName && item.competitionName ? `${item.countryName} ${item.competitionName}` : null,
          item.countryName && item.competitionName ? `${item.countryName} - ${item.competitionName}` : null,
        ].map((label) => normalizeLeagueLabel(label || ""));
        return labels.some((label) => label && (target.includes(label) || label.includes(target)));
      }) || null
    );
  }, [currentStanding, databaseSeasonOverview, isEuropeanCompetition]);
  const currentCoverage = useMemo(() => {
    if (!currentStanding || !databaseCoverageByCompetition.length) return null;
    const target = normalizeLeagueLabel(currentStanding.label);
    return (
      databaseCoverageByCompetition.find((item) => {
        const labels = [
          item.label,
          item.competitionName,
          item.countryName && item.competitionName ? `${item.countryName} ${item.competitionName}` : null,
          item.countryName && item.competitionName ? `${item.countryName} - ${item.competitionName}` : null,
        ].map((label) => normalizeLeagueLabel(label || ""));
        return labels.some((label) => label && (target.includes(label) || label.includes(target)));
      }) || null
    );
  }, [currentStanding, databaseCoverageByCompetition]);

  useEffect(() => {
    if (!currentCoverage || !selectedCoverageKey) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = async () => {
      const query = new URLSearchParams({
        category: selectedCoverageKey,
        competitionId: currentCoverage.competitionId || "",
        competitionLabel: currentCoverage.label || currentStanding?.label || "",
      });
      try {
        const response = await fetch(`/api/coverage-repair?${query.toString()}`);
        const result = await response.json();
        if (!cancelled && result?.ok) {
          setCoverageRepairRequest(result.request || null);
          if (result.request?.status === "pending" || result.request?.status === "running") {
            timer = setTimeout(refresh, 10000);
          }
        }
      } catch {
        // Repair-status is informative; the coverage panel remains usable when polling fails.
      }
    };
    refresh();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [currentCoverage, currentStanding?.label, selectedCoverageKey]);
  const currentSources =
    currentStanding?.sources?.length
      ? currentStanding.sources
      : currentStanding
        ? [{ source: currentStanding.source || "cache", rows: currentStanding.rows.length }]
        : [];
  const selectedCoverageMissing = currentCoverage && selectedCoverageKey
    ? currentCoverage.missing?.[selectedCoverageKey] || []
    : [];
  const teamRecentMatches = teamRecent?.matches || [];
  const teamRecentSummary = teamRecent?.summary || null;

  if (loading) {
    return (
      <div className="flex flex-col gap-3">
        {[1, 2, 3].map((index) => (
          <div key={index} className="h-12 glass-card rounded-xl animate-pulse" />
        ))}
      </div>
    );
  }

  if (sortedLeagueKeys.length === 0 && sortedCupKeys.length === 0) {
    return (
      <div className="text-center py-20 text-slate-500">
        <div className="text-5xl mb-3">Standen</div>
        <div className="font-bold">Standen en bekerschema verschijnen na de volgende worker run.</div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-2xl font-black text-white uppercase tracking-tight">Standen & bekerschema</h2>
        <p className="text-slate-500 text-xs mt-1">
          Competities en bekerwedstrijden staan nu apart, per toernooi en ronde. De kleurstreep links toont promotie, Europees voetbal, play-offs en degradatie.
        </p>
      </div>

      <div className="flex gap-2">
        <button
          onClick={() => setMode("league")}
          className={`px-4 py-2 rounded-xl text-xs font-black ${
            mode === "league" ? "bg-blue-600 text-white" : "bg-slate-800 text-slate-300"
          }`}
        >
          Standen
        </button>
        <button
          onClick={() => setMode("cup")}
          className={`px-4 py-2 rounded-xl text-xs font-black ${
            mode === "cup" ? "bg-blue-600 text-white" : "bg-slate-800 text-slate-300"
          }`}
        >
          Bekerschema
        </button>
      </div>

      {mode === "league" && sortedLeagueKeys.length > 0 && (
        <>
          <div className="rounded-2xl border border-white/5 bg-slate-950/40 p-3 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-[10px] font-black uppercase text-slate-300">Competities kiezen</div>
                <div className="text-[10px] text-slate-500">
                  Zet competities aan of uit. Klik op ★ om de favoriete competitie rechts op het dashboard te tonen.
                </div>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={() => setShowLeagueManager((value) => !value)}
                  className="rounded-lg bg-slate-800 px-3 py-1.5 text-[10px] font-black text-slate-200 hover:bg-slate-700"
                >
                  {showLeagueManager ? "Verberg beheer" : "Beheer competities"}
                </button>
                <button
                  onClick={() => setHiddenLeagueLabels([])}
                  className="rounded-lg bg-blue-600 px-3 py-1.5 text-[10px] font-black text-white hover:bg-blue-500"
                >
                  Alles aan
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[10px]">
              <div className="rounded-xl border border-emerald-500/15 bg-emerald-500/10 p-2">
                <div className="font-black text-emerald-200">Zichtbaar</div>
                <div className="text-lg font-black text-white">{visibleLeagueKeys.length}</div>
              </div>
              <div className="rounded-xl border border-slate-500/15 bg-slate-500/10 p-2">
                <div className="font-black text-slate-300">Verborgen</div>
                <div className="text-lg font-black text-white">{hiddenLeagueKeys.length}</div>
              </div>
              <div className="rounded-xl border border-yellow-500/15 bg-yellow-500/10 p-2">
                <div className="font-black text-yellow-200">Dashboard favoriet</div>
                <div className="truncate text-sm font-black text-white">{favoriteStandingLabel}</div>
              </div>
            </div>

            {showLeagueManager && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {[
                  { title: "Zichtbaar", keys: visibleLeagueKeys, empty: "Geen zichtbare competities." },
                  { title: "Verborgen", keys: hiddenLeagueKeys, empty: "Nog niets verborgen." },
                ].map((column) => (
                  <div key={column.title} className="rounded-xl border border-white/5 bg-slate-900/55 p-2">
                    <div className="mb-2 flex items-center justify-between">
                      <div className="text-[10px] font-black uppercase text-white">{column.title}</div>
                      <div className="rounded-full bg-slate-800 px-2 py-0.5 text-[9px] font-black text-slate-400">
                        {column.keys.length}
                      </div>
                    </div>
                    <div className="max-h-56 overflow-y-auto pr-1 space-y-1.5">
                      {column.keys.length === 0 ? (
                        <div className="rounded-lg border border-dashed border-white/10 px-3 py-4 text-[10px] font-bold text-slate-500">
                          {column.empty}
                        </div>
                      ) : (
                        column.keys.map((key) => {
                          const label = String(standings[key]?.label || key);
                          const hidden = hiddenLeagueLabels.includes(label);
                          const favorite = favoriteStandingLabel === label;
                          return (
                            <div key={key} className="flex items-center gap-1 rounded-lg bg-slate-950/50 p-1">
                              <button
                                onClick={() =>
                                  setHiddenLeagueLabels((current) =>
                                    current.includes(label)
                                      ? current.filter((item) => item !== label)
                                      : [...current, label]
                                  )
                                }
                                className={`flex-1 rounded-md px-2.5 py-1.5 text-left text-[9px] font-black transition ${
                                  hidden
                                    ? "bg-slate-800 text-slate-500 line-through"
                                    : "bg-emerald-500/15 text-emerald-300 border border-emerald-500/20"
                                }`}
                              >
                                {hidden ? "Verborgen" : "Zichtbaar"} - {label}
                              </button>
                              <button
                                title="Maak favoriet op dashboard"
                                onClick={() => {
                                  setFavoriteStandingLabel(label);
                                  if (hidden) {
                                    setHiddenLeagueLabels((current) => current.filter((item) => item !== label));
                                  }
                                }}
                                className={`h-7 w-8 rounded-md text-[11px] font-black ${
                                  favorite
                                    ? "bg-yellow-400 text-slate-950"
                                    : "bg-slate-800 text-slate-400 hover:bg-yellow-400/20 hover:text-yellow-200"
                                }`}
                              >
                                ★
                              </button>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-wrap gap-1.5 pb-2">
            {(visibleLeagueKeys.length ? visibleLeagueKeys : sortedLeagueKeys).map((key) => {
              const label = standings[key]?.label || key;
              return (
                <button
                  key={key}
                  onClick={() => setSelectedLeague(key)}
                  className={`px-3 py-1.5 rounded-lg text-[10px] font-black transition ${
                    selectedLeague === key ? "bg-blue-600 text-white" : "bg-slate-800 text-slate-300 hover:bg-slate-700"
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          {currentStanding && (
            <div className="glass-card rounded-2xl border border-white/5 overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/5 bg-slate-950/40 px-4 py-3">
                <div>
                  <div className="text-sm font-black uppercase text-white">{currentStanding.label}</div>
                  <div className="text-[10px] text-slate-500">
                    Laatste resultaat: {currentStanding.lastResultDate || "onbekend"}
                    {currentStanding.liveOverlay?.applied ? ` · overlay ${currentStanding.liveOverlay.applied} wedstrijd(en)` : ""}
                    {currentStanding.liveOverlay?.liveApplied ? ` · live ${currentStanding.liveOverlay.liveApplied}` : ""}
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    onClick={() => setFavoriteStandingLabel(currentStanding.label)}
                    className={`rounded-full px-2 py-1 text-[9px] font-black border ${
                      favoriteStandingLabel === currentStanding.label
                        ? "bg-yellow-400 text-slate-950 border-yellow-300"
                        : "bg-yellow-500/10 text-yellow-200 border-yellow-500/20 hover:bg-yellow-500/20"
                    }`}
                  >
                    ★ dashboard favoriet
                  </button>
                  {currentSources.map((source, index) => (
                    <span key={index} className="rounded-full bg-blue-500/10 px-2 py-1 text-[9px] font-black text-blue-200 border border-blue-500/20">
                      {sourceLabel(source.source)}
                      {source.liveApplied ? ` · live ${source.liveApplied}` : source.totalPlayed ? ` · ${source.totalPlayed}` : ""}
                    </span>
                  ))}
                </div>
              </div>
              {currentCoverage && (
                <div className="border-b border-white/5 bg-slate-950/35 px-4 py-3">
                  <div className="mb-2 text-[9px] font-black uppercase text-slate-400">
                    Database coverage per competitie · {currentCoverage.matches} wedstrijden
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { key: "weather", label: "Weer", metric: currentCoverage.weather },
                      { key: "h2h", label: "H2H", metric: currentCoverage.h2h },
                      { key: "xg", label: "xG/stats", metric: currentCoverage.xg },
                      { key: "oddsHistory", label: "Odds history", metric: currentCoverage.oddsHistory },
                      { key: "seasonReset", label: "Season reset", metric: currentCoverage.seasonReset },
                    ].map(({ key, label, metric }) => (
                      <button
                        key={key}
                        onClick={() => setSelectedCoverageKey((current) => current === key ? null : key)}
                        className={`rounded-full border px-2 py-1 text-[9px] font-black transition hover:-translate-y-0.5 ${coverageTone(metric.pct)} ${
                          selectedCoverageKey === key ? "ring-2 ring-white/30" : ""
                        }`}
                      >
                        {label} {metric.pct}%
                      </button>
                    ))}
                  </div>
                  {selectedCoverageKey && (
                    <div className="mt-3 rounded-xl border border-white/5 bg-slate-950/70 p-3">
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <div className="text-[10px] font-black uppercase text-white">
                          Ontbrekende data · {selectedCoverageKey}
                        </div>
                        <button
                          onClick={() => setSelectedCoverageKey(null)}
                          className="rounded-md bg-slate-800 px-2 py-1 text-[9px] font-black text-slate-300"
                        >
                          Sluiten
                        </button>
                      </div>
                      <div className="mb-2 flex flex-wrap items-center gap-2">
                        <button
                          onClick={queueCoverageRepair}
                          className="rounded-lg border border-cyan-500/20 bg-cyan-500/10 px-3 py-1.5 text-[9px] font-black text-cyan-200 hover:bg-cyan-500/20"
                        >
                          Ontbrekende data opnieuw importeren
                        </button>
                        {coverageRepairStatus && <span className="text-[9px] font-bold text-slate-400">{coverageRepairStatus}</span>}
                        {coverageRepairRequest?.status && (
                          <span
                            className={`rounded-full border px-2 py-1 text-[9px] font-black uppercase ${
                              coverageRepairRequest.status === "completed"
                                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                                : coverageRepairRequest.status === "failed"
                                  ? "border-rose-500/30 bg-rose-500/10 text-rose-300"
                                  : coverageRepairRequest.status === "running"
                                    ? "border-sky-500/30 bg-sky-500/10 text-sky-300"
                                    : "border-amber-500/30 bg-amber-500/10 text-amber-300"
                            }`}
                          >
                            {coverageRepairRequest.status}
                          </span>
                        )}
                      </div>
                      {coverageRepairRequest?.last_error && (
                        <div className="mb-2 rounded-lg border border-rose-500/20 bg-rose-500/5 px-2.5 py-2 text-[9px] font-bold text-rose-300">
                          Laatste fout: {coverageRepairRequest.last_error}
                        </div>
                      )}
                      {selectedCoverageMissing.length ? (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5">
                          {selectedCoverageMissing.map((match) => (
                            <div key={`${selectedCoverageKey}-${match.matchId}`} className="rounded-lg bg-slate-900/80 px-2.5 py-2 text-[9px]">
                              <div className="font-black text-slate-200">{match.homeTeam} - {match.awayTeam}</div>
                              <div className="text-slate-500">{match.date || "datum onbekend"}</div>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="text-[10px] font-bold text-emerald-300">
                          Geen ontbrekende wedstrijden in de begrensde databasecontrole.
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
              {!isEuropeanCompetition && (currentSeasonTransition || currentZeroStanding || databaseSeasonOverview?.error) && (
                <div className="border-b border-white/5 bg-slate-950/55 px-4 py-3">
                  {databaseSeasonOverview?.error ? (
                    <div className="rounded-xl border border-amber-500/20 bg-amber-500/10 p-3 text-[10px] font-bold text-amber-200">
                      {databaseFallbackMessage(databaseSeasonOverview.error)}
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
                      <div className="rounded-xl border border-cyan-500/15 bg-cyan-500/10 p-3">
                        <div className="text-[9px] font-black uppercase text-cyan-200">Seizoenreset database</div>
                        <div className="mt-1 text-xl font-black text-white">
                          {currentZeroStanding?.rows?.length || currentSeasonTransition?.teams?.length || 0}
                        </div>
                        <div className="text-[10px] text-cyan-100/80">
                          teams starten op nul in {currentZeroStanding?.yearLabel || currentSeasonTransition?.yearLabel || "huidig seizoen"}
                        </div>
                      </div>
                      <div className="rounded-xl border border-emerald-500/15 bg-emerald-500/10 p-3">
                        <div className="text-[9px] font-black uppercase text-emerald-200">Promotie zichtbaar</div>
                        <div className="mt-1 flex flex-wrap gap-1">
                          {(currentSeasonTransition?.promoted?.length
                            ? currentSeasonTransition.promoted
                            : currentSeasonTransition?.newOrPromoted || []
                          ).slice(0, 8).map((team) => (
                            <span key={team.clubId} className="rounded-full bg-emerald-400/15 px-2 py-1 text-[9px] font-black text-emerald-100">
                              {team.clubName}
                            </span>
                          ))}
                          {!currentSeasonTransition?.promoted?.length && !currentSeasonTransition?.newOrPromoted?.length && (
                            <span className="text-[10px] font-bold text-emerald-100/70">Geen promoties gemarkeerd.</span>
                          )}
                        </div>
                      </div>
                      <div className="rounded-xl border border-red-500/15 bg-red-500/10 p-3">
                        <div className="text-[9px] font-black uppercase text-red-200">Degradatie zichtbaar</div>
                        <div className="mt-1 flex flex-wrap gap-1">
                          {(currentSeasonTransition?.relegated || []).slice(0, 8).map((team) => (
                            <span key={team.clubId} className="rounded-full bg-red-400/15 px-2 py-1 text-[9px] font-black text-red-100">
                              {team.clubName}
                            </span>
                          ))}
                          {!currentSeasonTransition?.relegated?.length && (
                            <span className="text-[10px] font-bold text-red-100/70">Geen degradaties gemarkeerd.</span>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}
              {(currentStanding.meta?.zones || []).length > 0 && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-white/5 bg-slate-950/45 px-4 py-2">
                  {(currentStanding.meta?.zones || []).map((zone) => {
                    const tone = zoneStyle(zone.color);
                    return (
                      <span key={zone.key} className="inline-flex items-center gap-1.5 text-[9px] font-bold text-slate-300" title={zone.label}>
                        <span className={`h-2.5 w-1 rounded-full ${tone.dot}`} />
                        <span className="font-black">{zone.short || zone.label}</span>
                        <span className="text-slate-500">{zone.from}-{zone.to}</span>
                      </span>
                    );
                  })}
                </div>
              )}
              <div className="grid grid-cols-[30px_minmax(145px,1fr)_38px_38px_38px_38px_68px_44px_52px] gap-1 px-4 py-2 bg-slate-900/60 text-[8px] font-black text-slate-400 uppercase">
                <div>#</div>
                <div>Club</div>
                <div className="text-center">GS</div>
                <div className="text-center">W</div>
                <div className="text-center">G</div>
                <div className="text-center">V</div>
                <div className="text-center">DV-DT</div>
                <div className="text-center">DS</div>
                <div className="text-right text-white">Pnt</div>
              </div>

              <div className="max-h-[68vh] overflow-y-auto">
                {currentStanding.rows.map((row, index) => {
                  const goalDiff = (row.gf || 0) - (row.ga || 0);
                  const zone =
                    currentStanding.meta?.zones?.find(
                      (item) => row.pos >= item.from && row.pos <= item.to
                    ) || null;
                  const tone = zoneStyle(zone?.color);

                  return (
                    <div
                      key={row.teamId || `${row.team}-${index}`}
                      role="button"
                      tabIndex={0}
                      title={`Laatste 5 wedstrijden met voorspelling van ${row.team}`}
                      onClick={() => openTeamPanel(row, currentStanding.label)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          openTeamPanel(row, currentStanding.label);
                        }
                      }}
                      className={`grid cursor-pointer grid-cols-[30px_minmax(145px,1fr)_38px_38px_38px_38px_68px_44px_52px] gap-1 px-4 py-2.5 border-b border-white/5 last:border-0 text-sm items-center hover:bg-white/3 transition border-l-[3px] focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/60 ${tone.bar} ${tone.row}`}
                    >
                      <div className="text-[11px] font-black">{row.pos}</div>
                      <div className="min-w-0">
                        <div className="flex min-w-0 items-center gap-2">
                          {row.teamId && (
                            <img
                              src={`https://api.sofascore.app/api/v1/team/${row.teamId}/image`}
                              className="w-5 h-5 object-contain"
                              alt=""
                              onError={(e) => {
                                (e.target as HTMLImageElement).style.display = "none";
                              }}
                            />
                          )}
                          <span className="min-w-0 truncate text-[11px] font-black text-white">{row.team}</span>
                          {zone && (
                            <span
                              title={zone.label}
                              className={`shrink-0 rounded border px-1 py-0.5 text-[7px] font-black uppercase tracking-wide ${tone.chip}`}
                            >
                              {zone.short || zone.label}
                            </span>
                          )}
                        </div>
                        {currentSeasonTransition?.teams?.find((team) => team.clubName === row.team)?.entryReason && (
                          <div className="mt-0.5 text-[8px] font-black uppercase text-slate-500">
                            {reasonLabel(currentSeasonTransition.teams.find((team) => team.clubName === row.team)?.entryReason)}
                            {currentSeasonTransition.teams.find((team) => team.clubName === row.team)?.previousStandingPosition
                              ? ` · vorig seizoen #${currentSeasonTransition.teams.find((team) => team.clubName === row.team)?.previousStandingPosition}`
                              : ""}
                          </div>
                        )}
                      </div>
                      <div className="text-center text-[11px] text-slate-300 font-bold">{row.p}</div>
                      <div className="text-center text-[11px] text-green-400 font-bold">{row.w}</div>
                      <div className="text-center text-[11px] text-slate-400 font-bold">{row.d}</div>
                      <div className="text-center text-[11px] text-red-400 font-bold">{row.l}</div>
                      <div className="text-center text-[10px] font-bold text-slate-300">{row.gf || 0}-{row.ga || 0}</div>
                      <div className={`text-center text-[11px] font-bold ${goalDiff > 0 ? "text-green-400" : goalDiff < 0 ? "text-red-400" : "text-slate-500"}`}>
                        {goalDiff > 0 ? `+${goalDiff}` : goalDiff}
                      </div>
                      <div className="text-right">
                        <span className="text-sm font-black text-white bg-slate-800 px-2 py-0.5 rounded-lg">{row.pts}</span>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="px-4 py-3 bg-slate-900/40 space-y-2">
                <div className="flex flex-wrap gap-3">
                  {(currentStanding.meta?.zones || []).map((zone) => (
                    <div key={zone.key} className="flex items-center gap-1.5">
                      <div className={`h-3 w-1 rounded-full ${zoneStyle(zone.color).dot}`} />
                      <span className="text-[8px] text-slate-400">
                        {zone.label} ({zone.from}-{zone.to})
                      </span>
                    </div>
                  ))}
                </div>
                <div className="text-[10px] font-bold text-cyan-200/80">
                  Klik op een club voor de laatste 5 wedstrijden met de voorspelling en of die goed of fout was.
                </div>
                <div className="text-[10px] text-slate-500">
                  Broncontrole: deze tabel wordt na elke worker-run opnieuw opgebouwd en daarna aangevuld met
                  live/FT-wedstrijden uit de opgeslagen dagdata.
                </div>
                {(currentStanding.meta?.notes || []).map((note, index) => (
                  <div key={index} className="text-[10px] text-slate-500">
                    {note}
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {selectedTeam && (
        <div className="fixed inset-0 z-50 flex items-center justify-center px-3 py-6">
          <div className="absolute inset-0 bg-black/70" onClick={closeTeamPanel} />
          <div className="relative z-50 flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#071023] shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-white/5 px-4 py-3">
              <div className="min-w-0">
                <div className="truncate text-sm font-black uppercase text-white">{selectedTeam.team}</div>
                <div className="text-[10px] text-slate-500">
                  Laatste 5 wedstrijden met voorspelling
                  {selectedTeam.league ? ` · ${selectedTeam.league}` : ""}
                </div>
              </div>
              <button
                onClick={closeTeamPanel}
                className="shrink-0 rounded-lg bg-slate-800 px-3 py-1.5 text-[10px] font-black text-slate-200 hover:bg-slate-700"
              >
                Sluiten
              </button>
            </div>

            <div className="space-y-3 overflow-y-auto px-4 py-3">
              {teamRecentLoading && (
                <div className="py-6 text-center text-[11px] font-bold text-slate-400">Wedstrijden laden...</div>
              )}
              {teamRecentError && !teamRecentLoading && (
                <div className="rounded-xl border border-rose-500/20 bg-rose-500/10 px-3 py-2 text-[11px] font-bold text-rose-200">
                  {teamRecentError}
                </div>
              )}
              {!teamRecentLoading && !teamRecentError && teamRecentSummary && teamRecentMatches.length > 0 && (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    <div className={`rounded-xl border p-3 ${percentageTone(teamRecentSummary.outcomePct)}`}>
                      <div className="text-[8px] font-black uppercase opacity-80">Winnaar / 1X2 goed</div>
                      <div className="text-xl font-black">{Math.round(teamRecentSummary.outcomePct)}%</div>
                      <div className="text-[9px] opacity-80">
                        {teamRecentSummary.outcomeHits} van {teamRecentSummary.outcomeEvaluated} wedstrijden
                      </div>
                    </div>
                    <div className={`rounded-xl border p-3 ${percentageTone(teamRecentSummary.exactPct)}`}>
                      <div className="text-[8px] font-black uppercase opacity-80">Exacte uitslag goed</div>
                      <div className="text-xl font-black">{Math.round(teamRecentSummary.exactPct)}%</div>
                      <div className="text-[9px] opacity-80">
                        {teamRecentSummary.exactHits} van {teamRecentSummary.exactEvaluated} wedstrijden
                      </div>
                    </div>
                  </div>
                  <div className="text-[9px] text-slate-500">
                    Percentages over de laatste {teamRecentSummary.matches} beoordeelde wedstrijden
                    {teamRecentSummary.available > teamRecentSummary.matches
                      ? ` van ${teamRecentSummary.available} beschikbaar`
                      : ""}
                    .
                  </div>

                  <div className="space-y-2">
                    {teamRecentMatches.map((match) => (
                      <div
                        key={`${match.matchId}-${match.date}`}
                        className="rounded-xl border border-white/5 bg-slate-900/60 p-2.5"
                      >
                        <div className="flex items-center justify-between gap-2 text-[9px] font-bold text-slate-500">
                          <span>{match.date}</span>
                          <span className="truncate">{match.league || ""}</span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
                          <div className="min-w-0 text-[11px] font-black text-white">
                            <span className={match.venue === "home" ? "text-cyan-200" : ""}>{match.homeTeam}</span>
                            <span className="mx-1 text-slate-500">-</span>
                            <span className={match.venue === "away" ? "text-cyan-200" : ""}>{match.awayTeam}</span>
                          </div>
                          <div className="flex shrink-0 items-center gap-2 text-[10px] font-black">
                            <span className="text-slate-400">uitslag</span>
                            <span className="text-white">{match.actualScore || "-"}</span>
                            <span className="text-slate-600">·</span>
                            <span className="text-slate-400">voorspeld</span>
                            <span className="text-yellow-300">{match.predictedScore || "-"}</span>
                          </div>
                        </div>
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[8px] font-black">
                          <span className={`rounded-full border px-1.5 py-0.5 ${hitClasses(match.outcomeHit)}`}>
                            1X2 {match.outcomeHit === true ? "goed" : match.outcomeHit === false ? "fout" : "-"}
                          </span>
                          <span className={`rounded-full border px-1.5 py-0.5 ${hitClasses(match.exactHit)}`}>
                            Exact {match.exactHit === true ? "goed" : match.exactHit === false ? "fout" : "-"}
                          </span>
                          <span className="rounded-full border border-slate-700 bg-slate-800/70 px-1.5 py-0.5 text-slate-300">
                            Voorspeld: {outcomeLabel(match.predictedOutcome)}
                          </span>
                          <span className="rounded-full border border-slate-700 bg-slate-800/70 px-1.5 py-0.5 text-slate-300">
                            Uitslag: {outcomeLabel(match.actualOutcome)}
                          </span>
                          {match.goalError != null && (
                            <span className="rounded-full border border-slate-700 bg-slate-800/70 px-1.5 py-0.5 text-slate-400">
                              doelpuntfout {match.goalError}
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
              {!teamRecentLoading && !teamRecentError && (!teamRecentSummary || teamRecentMatches.length === 0) && (
                <div className="rounded-xl border border-dashed border-white/10 px-3 py-6 text-center text-[11px] font-bold text-slate-500">
                  Nog geen beoordeelde wedstrijden met voorspelling voor deze club.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {mode === "cup" && sortedCupKeys.length > 0 && (
        <>
          <div className="flex gap-1.5 overflow-x-auto scrollbar-hide pb-1">
            {sortedCupKeys.map((key) => (
              <button
                key={key}
                onClick={() => setSelectedCup(key)}
                className={`flex-shrink-0 px-3 py-1.5 rounded-lg text-[10px] font-black transition ${
                  selectedCup === key ? "bg-blue-600 text-white" : "bg-slate-800 text-slate-300 hover:bg-slate-700"
                }`}
              >
                {key}
              </button>
            ))}
          </div>

          {hasKnockoutBracket && currentBracket && (
            <KnockoutBracket bracket={currentBracket} />
          )}

          {!hasKnockoutBracket && !currentCup && (
            <div className="rounded-2xl border border-dashed border-white/10 bg-slate-950/40 px-4 py-8 text-center text-[11px] font-bold text-slate-500">
              Nog geen knock-out- of play-offwedstrijden voor dit toernooi.
            </div>
          )}

          {currentCup && (
            <div className="glass-card rounded-2xl border border-white/5 p-4">
              <div className="text-sm font-black uppercase text-white mb-3">{currentCup.league}</div>
              <div className="overflow-x-auto scrollbar-hide pb-2">
                <div className="flex gap-4 min-w-max">
                  {(Object.entries(currentCup.rounds) as Array<[string, KnockoutItem[]]>)
                    .map(([round, items]) => [round, items.filter((item) => item.league === selectedCup)] as const)
                    .filter(([, items]) => items.length > 0)
                    .sort((a, b) => roundWeight(a[0]) - roundWeight(b[0]))
                    .map(([round], _, arr) => round)
                    .map((round, roundIndex, roundLabels) => {
                      const items = (currentCup.rounds[round] || [])
                        .filter((item) => item.league === selectedCup)
                        .sort((a, b) => String(a.kickoff || "").localeCompare(String(b.kickoff || "")));
                      const nextRound = nextRoundLabel(roundLabels, roundIndex);

                      return (
                        <section key={round} className="w-[320px] flex-shrink-0">
                          <div className="text-sm font-black uppercase text-white mb-3">{round}</div>
                          <div className="space-y-3">
                            {items.map((item, index) => {
                              const loser = scoreLoser(item);
                              const routeHint = buildRouteHint(items, index);
                              return (
                                <div key={item.matchId} className="rounded-xl border border-white/5 bg-slate-900/50 p-3">
                                  <div className="text-[11px] text-slate-400">
                                    {item.stakes || "Knock-out"}
                                  </div>
                                  <div className="mt-2 space-y-1">
                                    <div className={`text-sm font-black ${loser === item.homeTeamName ? "text-slate-500 line-through" : "text-white"}`}>
                                      {item.homeTeamName}
                                    </div>
                                    <div className={`text-sm font-black ${loser === item.awayTeamName ? "text-slate-500 line-through" : "text-white"}`}>
                                      {item.awayTeamName}
                                    </div>
                                  </div>
                                  <div className="text-[11px] text-slate-300 mt-2">
                                    Duel: {item.score || "Nog niet gestart"}
                                  </div>
                                  {item.aggregate?.active && (
                                    <>
                                      <div className="text-[11px] text-amber-300 mt-1">
                                        Eerste duel: {item.aggregate.firstLegText || item.aggregate.firstLegScore || "onbekend"}
                                      </div>
                                      <div className="text-[11px] text-amber-300">
                                        Aggregate: {item.aggregate.aggregateScore || "-"}
                                        {item.aggregate.leader ? ` · ${item.aggregate.leader} door` : ""}
                                      </div>
                                    </>
                                  )}
                                  {routeHint && nextRound && (
                                    <div className="text-[11px] text-slate-500 mt-2">
                                      Naar {nextRound}: {routeHint}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </section>
                      );
                    })}
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};

export default StandingsView;
