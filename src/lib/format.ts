// Toutes les dates sont affichées en heure de Paris, quel que soit le fuseau
// du serveur (Vercel tourne en UTC).
export const TIME_ZONE = "Europe/Paris";

const dayFormatter = new Intl.DateTimeFormat("fr-FR", {
  timeZone: TIME_ZONE,
  weekday: "long",
  day: "numeric",
  month: "long",
});

const timeFormatter = new Intl.DateTimeFormat("fr-FR", {
  timeZone: TIME_ZONE,
  hour: "2-digit",
  minute: "2-digit",
});

const dateTimeFormatter = new Intl.DateTimeFormat("fr-FR", {
  timeZone: TIME_ZONE,
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});

// en-CA produit directement le format AAAA-MM-JJ.
const keyFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

type DateInput = string | Date;

/** Formate une date en écrivant le premier du mois « 1er », comme en français. */
function formatWithOrdinal(formatter: Intl.DateTimeFormat, date: DateInput): string {
  return formatter
    .formatToParts(new Date(date))
    .map((part) => (part.type === "day" && part.value === "1" ? "1er" : part.value))
    .join("");
}

export function formatDay(date: DateInput): string {
  const label = formatWithOrdinal(dayFormatter, date);
  return label.charAt(0).toUpperCase() + label.slice(1);
}

export function formatTime(date: DateInput): string {
  return timeFormatter.format(new Date(date));
}

export function formatDateTime(date: DateInput): string {
  return formatWithOrdinal(dateTimeFormatter, date);
}

/** Clé « AAAA-MM-JJ » du jour, en heure de Paris. */
export function dayKey(date: DateInput): string {
  return keyFormatter.format(new Date(date));
}

/** Format « AAAAMMJJ » attendu par le paramètre `dates` d'ESPN. */
export function espnDate(date: Date): string {
  return dayKey(date).replaceAll("-", "");
}

/** Nombre de jours calendaires (heure de Paris) entre aujourd'hui et un jour « AAAA-MM-JJ ». */
export function daysUntilDay(day: string, now: Date = new Date()): number {
  const toUtc = (key: string) => {
    const [year, month, date] = key.split("-").map(Number);
    return Date.UTC(year, month - 1, date);
  };
  return Math.round((toUtc(day) - toUtc(dayKey(now))) / 86_400_000);
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 86_400_000);
}

export function formatGoalDiff(diff: number): string {
  return diff > 0 ? `+${diff}` : String(diff);
}

export function groupByDay<T extends { date: string }>(items: T[]) {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = dayKey(item.date);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return [...groups].map(([key, groupItems]) => ({
    key,
    label: formatDay(groupItems[0].date),
    items: groupItems,
  }));
}
