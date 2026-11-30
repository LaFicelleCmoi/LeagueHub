import "server-only";

import type { League } from "../leagues";
import type { Leader, Standings, StandingRow, Team } from "../types";
import { footballDataFetch, hasFootballDataKey } from "./client";

// Codes des compétitions de l'offre gratuite. Les autres deuxièmes divisions n'y figurent pas
// et restent entièrement sur ESPN.
const COMPETITION_CODES: Partial<Record<League["slug"], string>> = {
  "premier-league": "PL",
  "la-liga": "PD",
  "serie-a": "SA",
  bundesliga: "BL1",
  "ligue-1": "FL1",
  championship: "ELC",
};

const REVALIDATE = { standings: 300, scorers: 900 } as const;

interface FdTeam {
  id: number;
  name: string;
  shortName?: string | null;
  tla?: string | null;
}

interface FdStandingsResponse {
  standings?: {
    type: string;
    table: {
      position: number;
      team: FdTeam;
      playedGames: number;
      won: number;
      draw: number;
      lost: number;
      points: number;
      goalsFor: number;
      goalsAgainst: number;
      goalDifference: number;
    }[];
  }[];
}

interface FdScorersResponse {
  scorers?: {
    player: { id: number; name: string };
    team: FdTeam;
    playedMatches?: number | null;
    goals?: number | null;
    assists?: number | null;
  }[];
}

export function footballDataCode(league: League): string | null {
  return hasFootballDataKey() ? (COMPETITION_CODES[league.slug] ?? null) : null;
}

// --- Correspondance des clubs football-data.org → ESPN ---
// Le site s'appuie sur les identifiants ESPN (logos, fiches club, favoris) : chaque club
// football-data.org doit retrouver son équipe ESPN, sinon les données ESPN sont gardées.

const NOISE = new Set([
  "fc", "cf", "afc", "ac", "as", "ss", "ssc", "sc", "us", "rc", "rcd", "ud", "cd", "sd", "ca", "club", "de", "del",
  "la", "el", "1", "04", "05", "07", "1846", "1899", "1900", "1901", "1907", "1909", "1913", "29", "calcio",
  "1910", "balompie", "futbol", "football", "hove", "and", "olympique", "stade", "vfb", "vfl", "tsg", "sv", "bv",
  "fsv", "bc", "cfc", "acf", "osc", "ogc", "aj", "sco", "deportivo",
]);

function tokens(name: string): string[] {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((token) => token && !NOISE.has(token));
}

// Noms trop différents d'une source à l'autre pour être rapprochés automatiquement.
const ALIASES: Record<string, string> = {
  "man utd": "manchester united",
  "man city": "manchester city",
  "wolves": "wolverhampton wanderers",
  "spurs": "tottenham hotspur",
  "nottingham": "nottingham forest",
  "barca": "barcelona",
  "atleti": "atletico madrid",
  "inter": "internazionale",
  "internazionale milano": "internazionale",
  "bayern munchen": "bayern munich",
  "munchen": "munich",
  "koln": "cologne",
  "hamburger": "hamburg",
  "lyonnais": "lyon",
  "brestois": "brest",
  "psg": "paris saint germain",
};

function keys(names: (string | null | undefined)[]): Set<string> {
  const result = new Set<string>();
  for (const name of names) {
    if (!name) continue;
    const key = tokens(name).join(" ");
    if (!key) continue;
    result.add(key);
    result.add(ALIASES[key] ?? key);
  }
  return result;
}

function similarity(a: Set<string>, b: Set<string>): number {
  let best = 0;
  for (const left of a) {
    for (const right of b) {
      if (left === right) return 1;
      const l = new Set(left.split(" "));
      const r = right.split(" ");
      const common = r.filter((token) => l.has(token)).length;
      best = Math.max(best, common / Math.max(l.size, r.length));
    }
  }
  return best;
}

/**
 * Relie chaque club football-data.org à une équipe ESPN (abréviation, puis noms).
 * Renvoie `null` si un seul club reste sans correspondance sûre.
 */
export function matchTeams(fdTeams: FdTeam[], espnTeams: Team[]): Map<number, Team> | null {
  const result = new Map<number, Team>();
  const free = new Set(espnTeams);

  const candidates = fdTeams.flatMap((fd) => {
    const fdKeys = keys([fd.name, fd.shortName]);
    return espnTeams.map((espn) => {
      let score = similarity(fdKeys, keys([espn.name, espn.shortName]));
      if (fd.tla && fd.tla.toUpperCase() === espn.abbreviation.toUpperCase()) score += 0.5;
      return { fd, espn, score };
    });
  });

  // Affectation gloutonne, les correspondances les plus sûres d'abord.
  candidates.sort((a, b) => b.score - a.score);
  for (const { fd, espn, score } of candidates) {
    if (score < 0.5 || result.has(fd.id) || !free.has(espn)) continue;
    result.set(fd.id, espn);
    free.delete(espn);
  }

  // Un seul club restant de chaque côté : c'est forcément le même.
  const missing = fdTeams.filter((fd) => !result.has(fd.id));
  if (missing.length === 1 && free.size === 1) result.set(missing[0].id, [...free][0]);

  return missing.length <= 1 && result.size === fdTeams.length ? result : null;
}

// --- Classement ---

/**
 * Classement football-data.org, habillé des équipes ESPN et de leurs zones (Europe, relégation),
 * que football-data.org ne fournit pas.
 */
export async function getFootballDataStandings(league: League, espn: Standings): Promise<Standings | null> {
  const code = footballDataCode(league);
  if (!code || espn.rows.length === 0) return null;

  const data = await footballDataFetch<FdStandingsResponse>(`/competitions/${code}/standings`, {
    revalidate: REVALIDATE.standings,
  });
  const table = data.standings?.find((standing) => standing.type === "TOTAL")?.table ?? [];
  if (table.length !== espn.rows.length) return null;

  const teams = matchTeams(
    table.map((row) => row.team),
    espn.rows.map((row) => row.team),
  );
  if (!teams) return null;

  // Les zones dépendent de la place, pas du club.
  const zoneByRank = new Map(espn.rows.map((row) => [row.rank, row.zone]));
  const espnByTeam = new Map(espn.rows.map((row) => [row.team.id, row]));

  const rows = table.map((row): StandingRow => {
    const team = teams.get(row.team.id)!;
    return {
      rank: row.position,
      rankChange: espnByTeam.get(team.id)?.rankChange ?? 0,
      team,
      played: row.playedGames,
      wins: row.won,
      draws: row.draw,
      losses: row.lost,
      goalsFor: row.goalsFor,
      goalsAgainst: row.goalsAgainst,
      goalDiff: row.goalDifference,
      points: row.points,
      zone: zoneByRank.get(row.position) ?? null,
    };
  });

  return { season: espn.season, rows };
}

// --- Buteurs ---

/** Meilleurs buteurs football-data.org, avec les équipes ESPN du classement. */
export async function getFootballDataScorers(league: League, espnTeams: Team[], limit: number): Promise<Leader[] | null> {
  const code = footballDataCode(league);
  if (!code || espnTeams.length === 0) return null;

  const data = await footballDataFetch<FdScorersResponse>(`/competitions/${code}/scorers`, {
    revalidate: REVALIDATE.scorers,
    params: { limit },
  });
  const scorers = (data.scorers ?? []).filter((scorer) => (scorer.goals ?? 0) > 0);
  if (scorers.length === 0) return null;

  const fdTeams = [...new Map(scorers.map((scorer) => [scorer.team.id, scorer.team])).values()];
  // Les buteurs ne couvrent qu'une partie des clubs : on les rapproche un à un du classement.
  const teams = new Map<number, Team>();
  for (const fd of fdTeams) {
    const match = matchTeams([fd], espnTeams.filter((team) => ![...teams.values()].includes(team)));
    const team = match?.get(fd.id);
    if (team) teams.set(fd.id, team);
  }

  const result: Leader[] = [];
  for (const scorer of scorers.slice(0, limit)) {
    const goals = scorer.goals ?? 0;
    const previous = result.at(-1);
    result.push({
      id: `fd-${scorer.player.id}`,
      rank: previous && previous.value === goals ? previous.rank : result.length + 1,
      player: scorer.player.name,
      team: teams.get(scorer.team.id) ?? null,
      value: goals,
      appearances: scorer.playedMatches ?? null,
    });
  }
  return result;
}
