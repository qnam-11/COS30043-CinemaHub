import fs from 'fs/promises'
import path from 'path'
import { fileURLToPath } from 'url'

const file = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'showtimes-data.json')
const showtimes = JSON.parse(await fs.readFile(file, 'utf8'))

if (showtimes.some(s => 'date' in s)) {
  const dates = [...new Set(showtimes.map(s => s.date))].sort()
  const offsets = new Map(dates.map((date, index) => [date, index]))
  const converted = showtimes.map(({ date, ...rest }) => ({ ...rest, dayOffset: offsets.get(date) }))
  await fs.writeFile(file, JSON.stringify(converted, null, 4) + '\n', 'utf8')
  console.log(`Converted ${converted.length} showtimes (${dates.length} dates -> dayOffset 0-${dates.length - 1})`)
} else {
  console.log('Showtimes already use dayOffset; nothing to do')
}
