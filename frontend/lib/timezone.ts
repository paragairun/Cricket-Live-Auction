/** Time-zone-safe conversion for datetime-local inputs and event schedules. */
function parseUtcTimestamp(value: string): Date {
  // SQLite may serialize a DateTime(timezone=True) value without its UTC
  // suffix. The API normalizes this, but treat legacy naive values as UTC too.
  const hasOffset = /(?:Z|[+-]\\d{2}:?\\d{2})$/i.test(value);
  return new Date(hasOffset ? value : value + "Z");
}
function partsAt(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  return Object.fromEntries(parts.filter((p) => p.type !== "literal").map((p) => [p.type, Number(p.value)]));
}

export function formatInTimeZone(
  iso: string | null | undefined,
  timeZone: string,
  options: Intl.DateTimeFormatOptions
): string {
  if (!iso) return "";
  return parseUtcTimestamp(iso).toLocaleString("en-IN", { ...options, timeZone });
}

export function toDateTimeLocalInTimeZone(
  iso: string | null | undefined,
  timeZone: string
): string {
  if (!iso) return "";
  const p = partsAt(parseUtcTimestamp(iso), timeZone);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`;
}

/** Interpret the wall-clock value in the selected IANA zone, not the browser zone. */
export function fromDateTimeLocalInTimeZone(value: string, timeZone: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!match) throw new Error("Enter a valid date and time");
  const [, ys, mos, ds, hs, mins] = match;
  const target = Date.UTC(Number(ys), Number(mos) - 1, Number(ds), Number(hs), Number(mins));
  let candidate = target;

  // Resolve the UTC instant by comparing the requested wall time with the
  // same instant rendered in the selected zone. This also handles half-hour
  // and quarter-hour offsets without assuming a fixed UTC difference.
  for (let i = 0; i < 4; i++) {
    const p = partsAt(new Date(candidate), timeZone);
    const rendered = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    candidate += target - rendered;
  }

  const resolved = partsAt(new Date(candidate), timeZone);
  if (
    resolved.year !== Number(ys) ||
    resolved.month !== Number(mos) ||
    resolved.day !== Number(ds) ||
    resolved.hour !== Number(hs) ||
    resolved.minute !== Number(mins)
  ) {
    throw new Error("This local time does not exist in the selected time zone because of a daylight-saving transition.");
  }
  return new Date(candidate).toISOString();
}
