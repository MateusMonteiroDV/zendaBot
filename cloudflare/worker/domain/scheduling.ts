export function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function optionalTrimmedString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function parseHm(hm: string, fallbackH: number, fallbackM: number): [number, number] {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hm || "");
  if (!m) return [fallbackH, fallbackM];
  return [Math.min(23, Number(m[1])), Math.min(59, Number(m[2]))];
}

export function resolveRelativeDate(raw: string | undefined, defaultDate: string): string {
  const lower = (raw || "").toLowerCase().trim();
  const today = new Date();
  if (!lower || lower === "tomorrow" || lower === "amanha" || lower === "amanhã") {
    return new Date(today.getTime() + 86400_000).toISOString().slice(0, 10);
  }
  if (lower === "today" || lower === "hoje") {
    return today.toISOString().slice(0, 10);
  }
  if (isValidIsoDate(lower)) return lower;
  return defaultDate;
}

export function parseBookingDate(
  raw: string | undefined,
  todayIso: string,
  tomorrowIso: string
): { valid: true; isoDate: string } | { valid: false } {
  const lower = (raw || "").toLowerCase().trim();
  if (!lower || lower === "tomorrow" || lower === "amanha" || lower === "amanhã") {
    return { valid: true, isoDate: tomorrowIso };
  }
  if (lower === "today" || lower === "hoje") {
    return { valid: true, isoDate: todayIso };
  }
  if (isValidIsoDate(lower)) {
    return { valid: true, isoDate: lower };
  }
  return { valid: false };
}

export function normalizeTimeHm(raw: string | undefined): string | null {
  if (!raw) return null;
  const m = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i.exec(raw.trim());
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2] || "0");
  const mer = m[3]?.toLowerCase();
  if (mer) {
    if (h < 1 || h > 12) return null;
    if (mer === "pm" && h < 12) h += 12;
    if (mer === "am" && h === 12) h = 0;
  }
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}
