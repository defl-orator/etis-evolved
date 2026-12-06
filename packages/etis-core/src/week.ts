import type { ITimeTable } from './models/index.ts';

export function inferActualWeekFromTimetable(
  tt: ITimeTable | undefined | null,
  referenceDate: Date = new Date(),
): number | undefined {
  if (!tt || !Array.isArray(tt.days)) return undefined;
  for (const day of tt.days) {
    if (!day.isoDate) continue;
    const m = day.isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) continue;
    const dUtc = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0));
    if (Number.isNaN(dUtc.getTime())) continue;

    const ttOffset = (dUtc.getUTCDay() + 6) % 7;
    const ttMondayMs = dUtc.getTime() - ttOffset * 86_400_000;

    const nowUtc = new Date(
      Date.UTC(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate(), 12, 0, 0),
    );
    const nowOffset = (nowUtc.getUTCDay() + 6) % 7;
    const nowMondayMs = nowUtc.getTime() - nowOffset * 86_400_000;

    const weekDiff = Math.round((nowMondayMs - ttMondayMs) / (7 * 86_400_000));
    const candidate = tt.week + weekDiff;
    if (candidate >= tt.weekInfo.first && candidate <= tt.weekInfo.last) {
      return candidate;
    }
    return undefined;
  }
  return undefined;
}
