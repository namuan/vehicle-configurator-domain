/** A half-open interval [start, end) used for appointments. */
export class TimeSlot {
  constructor(
    readonly start: Date,
    readonly end: Date,
  ) {
    if (Number.isNaN(start.getTime())) {
      throw new Error('TimeSlot: start must be a valid Date');
    }
    if (Number.isNaN(end.getTime())) {
      throw new Error('TimeSlot: end must be a valid Date');
    }
    if (end.getTime() <= start.getTime()) {
      throw new Error('TimeSlot: end must be strictly after start');
    }
  }

  get durationMinutes(): number {
    return (this.end.getTime() - this.start.getTime()) / 60_000;
  }

  overlaps(other: TimeSlot): boolean {
    return this.start.getTime() < other.end.getTime()
      && other.start.getTime() < this.end.getTime();
  }

  contains(instant: Date): boolean {
    return (
      instant.getTime() >= this.start.getTime()
      && instant.getTime() < this.end.getTime()
    );
  }

  equals(other: TimeSlot): boolean {
    return (
      this.start.getTime() === other.start.getTime()
      && this.end.getTime() === other.end.getTime()
    );
  }
}

/** Minutes since local midnight for a given instant, e.g. 09:00 -> 540. */
export function minutesOfDay(date: Date): number {
  return date.getHours() * 60 + date.getMinutes();
}

/** Minutes since midnight for an "HH:MM" string, e.g. "09:00" -> 540. */
export function parseTimeOfDay(hhmm: string): number {
  const [h, m] = hhmm.split(':').map((part) => Number(part));
  if (h === undefined || m === undefined || Number.isNaN(h) || Number.isNaN(m)) {
    throw new Error(`parseTimeOfDay: "${hhmm}" is not in HH:MM format`);
  }
  return h * 60 + m;
}

/** Local calendar day (00:00) containing the given instant. */
export function startOfLocalDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

/** ISO-8601 weekday: 1 = Monday … 7 = Sunday. */
export function isoWeekday(date: Date): number {
  const jsDay = date.getDay(); // 0 = Sunday
  return jsDay === 0 ? 7 : jsDay;
}
