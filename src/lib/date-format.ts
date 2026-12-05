/**
 * Egypt reads dates day/month/year. The string is built by hand because locale formatting
 * (ar-EG) inserts invisible RTL marks between the parts, and inside Arabic text the parts then
 * reorder visually, so "30/11/2026" can read as "2026/11/30" and "12/11" as "11/12".
 *
 * The digits stay Latin in both languages: every other number in the app (scores, counts,
 * percentages) is Latin, so Arabic-Indic dates looked out of place next to them.
 */
const USE_ARABIC_DIGITS = false;

const ARABIC_DIGITS = ["٠", "١", "٢", "٣", "٤", "٥", "٦", "٧", "٨", "٩"] as const;

function digits(text: string, arabic: boolean) {
  if (!arabic || !USE_ARABIC_DIGITS) return text;
  return text.replace(/[0-9]/g, (digit) => ARABIC_DIGITS[Number(digit)] ?? digit);
}

/** A stored timestamp, shown as day/month/year in the viewer's own timezone. */
export function formatDay(value: string | null | undefined, arabic: boolean): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  const day = String(date.getDate()).padStart(2, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  return digits(`${day}/${month}/${date.getFullYear()}`, arabic);
}

/** The same day with the clock time, for message lists. */
export function formatDayTime(value: string | null | undefined, arabic: boolean): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return `${formatDay(value, arabic)} ${digits(`${hours}:${minutes}`, arabic)}`;
}

/** A day-only stored value (YYYY-MM-DD), which must not shift with the viewer's timezone. */
export function formatStoredDay(value: string | null | undefined, arabic: boolean): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value ?? "");
  if (!match) return "—";
  return digits(`${match[3]}/${match[2]}/${match[1]}`, arabic);
}
