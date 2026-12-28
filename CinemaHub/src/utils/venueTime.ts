export const VENUE_TZ = 'Australia/Melbourne'

export function venueDate(dayOffset: number, now: Date = new Date()): string {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: VENUE_TZ }).format(now)
  const d = new Date(`${today}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + dayOffset)
  return d.toISOString().slice(0, 10)
}

export function showtimeInstant(date: string, time: string): Date {
  const wall = Date.parse(`${date}T${time}:00Z`)
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: VENUE_TZ,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
  const offset = (t: number) => {
    const p = Object.fromEntries(fmt.formatToParts(t).map(x => [x.type, x.value]))
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - t
  }
  return new Date(wall - offset(wall - offset(wall)))
}

export function resolveDate<T extends { date?: string; dayOffset?: number }>(
  showtime: T,
  now: Date = new Date(),
): T & { date: string } {
  if (typeof showtime.dayOffset === 'number') {
    return { ...showtime, date: venueDate(showtime.dayOffset, now) }
  }
  if (typeof showtime.date === 'string') {
    return showtime as T & { date: string }
  }
  throw new Error('Showtime needs a date or dayOffset')
}
