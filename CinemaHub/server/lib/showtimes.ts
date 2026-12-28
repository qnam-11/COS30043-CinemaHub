import path from 'path'
import { resolveDate, showtimeInstant } from '../../src/utils/venueTime'

export type Showtime = { id: number; date: string; time: string; [key: string]: any }
type RawShowtime = Omit<Showtime, 'date'> & { date?: string; dayOffset?: number }

let cache: RawShowtime[] | null = null

export async function loadShowtimes(): Promise<Showtime[]> {
  if (!cache) {
    const file = Bun.file(path.join(import.meta.dir, '..', '..', 'public', 'showtimes-data.json'))
    cache = await file.json()
  }
  return cache!.map(s => resolveDate(s) as Showtime)
}

export function isPastShowtime(showtime: Pick<Showtime, 'date' | 'time'>) {
  return showtimeInstant(showtime.date, showtime.time) <= new Date()
}

export async function findBookableShowtime(id: unknown): Promise<{ showtime: Showtime | null; error: string | null }> {
  const showtimeId = Number(id)
  const showtime = (await loadShowtimes()).find(s => s.id === showtimeId)
  if (!showtime) return { showtime: null, error: 'Showtime not found' }
  if (isPastShowtime(showtime)) return { showtime: null, error: 'Showtime has already started' }
  return { showtime, error: null }
}
