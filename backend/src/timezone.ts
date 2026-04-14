/**
 * Timezone utilities for Pacific Time (America/Los_Angeles).
 * Railway servers run in UTC, so all "today" boundaries and
 * user-facing times must be explicitly converted to PT.
 */

const TZ = "America/Los_Angeles";

/**
 * Get the current date string (YYYY-MM-DD) in Pacific Time.
 */
export function getTodayPT(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: TZ });
}

/**
 * Get the day of week in Pacific Time.
 */
export function getDayOfWeekPT(): string {
  return new Date().toLocaleDateString("en-US", {
    weekday: "long",
    timeZone: TZ,
  });
}

/**
 * Get start and end of "today" in Pacific Time, as ISO strings (UTC).
 * E.g. if it's April 12 in PT, returns:
 *   start = 2026-04-12T07:00:00.000Z (midnight PT = 7am UTC, or 8am during PST)
 *   end   = 2026-04-13T07:00:00.000Z
 */
export function getTodayBoundsPT(): { start: string; end: string } {
  const todayStr = getTodayPT(); // "2026-04-12"
  // Parse as PT by creating a date string with the timezone
  const startLocal = new Date(`${todayStr}T00:00:00`);
  const endLocal = new Date(`${todayStr}T23:59:59.999`);

  // Convert to UTC by using the PT offset
  const startUTC = localPTtoUTC(startLocal, todayStr, "00:00:00");
  const endUTC = localPTtoUTC(endLocal, todayStr, "23:59:59.999");

  return { start: startUTC, end: endUTC };
}

/**
 * Convert a PT date+time to UTC ISO string.
 * Uses Intl to determine the correct offset (handles DST).
 */
function localPTtoUTC(
  _unused: Date,
  dateStr: string,
  timeStr: string
): string {
  // Create a formatter that shows the offset in PT
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
    timeZoneName: "shortOffset",
  });

  // We need to find the UTC offset for this date in PT.
  // Parse a known date to get the offset.
  const refDate = new Date(`${dateStr}T12:00:00Z`);
  const parts = formatter.formatToParts(refDate);
  const offsetPart = parts.find((p) => p.type === "timeZoneName");
  // offsetPart.value is like "GMT-7" or "GMT-8"
  const offsetStr = offsetPart?.value || "GMT-7";
  const offsetMatch = offsetStr.match(/GMT([+-]?\d+)/);
  const offsetHours = offsetMatch ? parseInt(offsetMatch[1], 10) : -7;

  // PT offset is negative (behind UTC), so to go from PT to UTC we subtract the offset
  // e.g. midnight PT (GMT-7) = 07:00 UTC
  const [h, m, sAndMs] = timeStr.split(":");
  const [s, ms] = (sAndMs || "0").split(".");
  const date = new Date(
    Date.UTC(
      parseInt(dateStr.split("-")[0]),
      parseInt(dateStr.split("-")[1]) - 1,
      parseInt(dateStr.split("-")[2]),
      parseInt(h) - offsetHours,
      parseInt(m),
      parseInt(s),
      ms ? parseInt(ms) : 0
    )
  );

  return date.toISOString();
}

/**
 * Get tomorrow's date string (YYYY-MM-DD) in Pacific Time.
 */
export function getTomorrowPT(): string {
  const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
  return tomorrow.toLocaleDateString("en-CA", { timeZone: TZ });
}

/**
 * Get the day of week for tomorrow in Pacific Time.
 */
export function getTomorrowDayOfWeekPT(): string {
  const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
  return tomorrow.toLocaleDateString("en-US", { weekday: "long", timeZone: TZ });
}

/**
 * Get start and end of "tomorrow" in Pacific Time, as ISO strings (UTC).
 */
export function getTomorrowBoundsPT(): { start: string; end: string } {
  const tomorrowStr = getTomorrowPT();
  const startLocal = new Date(`${tomorrowStr}T00:00:00`);
  const endLocal = new Date(`${tomorrowStr}T23:59:59.999`);
  const startUTC = localPTtoUTC(startLocal, tomorrowStr, "00:00:00");
  const endUTC = localPTtoUTC(endLocal, tomorrowStr, "23:59:59.999");
  return { start: startUTC, end: endUTC };
}

/**
 * Get start and end of an arbitrary date in Pacific Time, as ISO strings (UTC).
 * E.g. getDayBoundsPT("2026-04-16") returns UTC boundaries for April 16 PT.
 */
export function getDayBoundsPT(dateStr: string): { start: string; end: string } {
  const startLocal = new Date(`${dateStr}T00:00:00`);
  const endLocal = new Date(`${dateStr}T23:59:59.999`);
  const startUTC = localPTtoUTC(startLocal, dateStr, "00:00:00");
  const endUTC = localPTtoUTC(endLocal, dateStr, "23:59:59.999");
  return { start: startUTC, end: endUTC };
}

/**
 * Get the current hour in Pacific Time (0-23).
 */
export function getCurrentHourPT(): number {
  const hourStr = new Date().toLocaleTimeString("en-US", {
    hour: "numeric",
    hour12: false,
    timeZone: TZ,
  });
  return parseInt(hourStr, 10);
}

/**
 * Format an ISO/UTC time string to a human-readable time in PT.
 * E.g. "2026-04-12T17:00:00.000Z" → "10:00 AM"
 */
export function formatTimePT(isoString: string): string {
  return new Date(isoString).toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone: TZ,
  });
}

/**
 * Format an ISO/UTC time string to HH:MM in PT (24h format).
 * E.g. "2026-04-12T17:00:00.000Z" → "10:00"
 */
export function formatTime24PT(isoString: string): string {
  return new Date(isoString).toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: TZ,
  });
}

/**
 * Convert a naive datetime string in PT to a UTC ISO string.
 * E.g. "2026-04-12T10:00:00" (PT) → "2026-04-12T17:00:00.000Z" (UTC)
 * Handles DST correctly via Intl.
 */
export function ptToUTC(naiveDatetime: string): string {
  // Parse the components
  const clean = naiveDatetime.replace(/\.0+$/, "");
  const [datePart, timePart] = clean.split("T");
  const [year, month, day] = datePart.split("-").map(Number);
  const [hour, minute, secondStr] = (timePart || "00:00:00").split(":");
  const second = parseInt(secondStr || "0");

  // Get the PT offset for this date using Intl
  const refDate = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: TZ,
    timeZoneName: "shortOffset",
  });
  const parts = formatter.formatToParts(refDate);
  const offsetPart = parts.find((p) => p.type === "timeZoneName");
  const offsetStr = offsetPart?.value || "GMT-7";
  const offsetMatch = offsetStr.match(/GMT([+-]?\d+)/);
  const offsetHours = offsetMatch ? parseInt(offsetMatch[1], 10) : -7;

  // Convert PT to UTC: subtract the offset
  const utc = new Date(
    Date.UTC(year, month - 1, day, parseInt(hour) - offsetHours, parseInt(minute), second)
  );

  return utc.toISOString();
}
