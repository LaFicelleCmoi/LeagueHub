import "server-only";

// football-data.org : source des données hors match (classements, buteurs) des championnats
// couverts par l'offre gratuite. La clé n'est lue que côté serveur.
const FOOTBALL_DATA_API = "https://api.football-data.org/v4";

export class FootballDataError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "FootballDataError";
  }
}

/** Vrai si une clé est configurée : sans elle, le site reste entièrement sur ESPN. */
export function hasFootballDataKey(): boolean {
  return Boolean(process.env.FOOTBALL_DATA_API_KEY);
}

export async function footballDataFetch<T>(
  path: string,
  { revalidate, params }: { revalidate: number; params?: Record<string, string | number> },
): Promise<T> {
  const key = process.env.FOOTBALL_DATA_API_KEY;
  if (!key) throw new FootballDataError("Clé football-data.org absente");

  const url = new URL(`${FOOTBALL_DATA_API}${path}`);
  for (const [name, value] of Object.entries(params ?? {})) {
    url.searchParams.set(name, String(value));
  }

  // L'offre gratuite autorise 10 requêtes par minute : le Data Cache de Next.js
  // garantit un seul appel par période, quel que soit le trafic.
  const response = await fetch(url, {
    headers: { "X-Auth-Token": key, Accept: "application/json" },
    next: { revalidate, tags: ["football-data"] },
  });
  if (!response.ok) {
    throw new FootballDataError(`football-data.org a répondu ${response.status}`, response.status);
  }
  return (await response.json()) as T;
}
