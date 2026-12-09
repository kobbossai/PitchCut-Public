export type Product = {
  id: string
  name: string
  url: string
  price: string
  commission: string
  notes: string
  createdAt: number
}

export type ScheduledPost = {
  id: string
  clipName: string
  productId: string
  title: string
  caption: string
  date: string
  time: string
  status: 'planned' | 'exported'
}

export function parseProductCsv(text: string): Omit<Product, 'id' | 'createdAt'>[] {
  const rows = parseCsvRows(text)
  if (rows.length < 2) throw new Error('Add a header row and at least one product.')
  const headers = rows[0].map((header) => header.trim().toLowerCase())
  const index = (names: string[]) => headers.findIndex((header) => names.includes(header))
  const nameIndex = index(['name', 'product', 'product name'])
  const urlIndex = index(['url', 'link', 'product url'])
  if (nameIndex < 0 || urlIndex < 0) throw new Error('CSV needs name and url columns.')
  return rows.slice(1).filter((row) => row[nameIndex]?.trim()).map((row) => ({
    name: row[nameIndex]?.trim() ?? '',
    url: row[urlIndex]?.trim() ?? '',
    price: row[index(['price'])]?.trim() ?? '',
    commission: row[index(['commission', 'commission rate'])]?.trim() ?? '',
    notes: row[index(['notes'])]?.trim() ?? '',
  }))
}

function parseCsvRows(text: string) {
  const rows: string[][] = []
  let row: string[] = []
  let value = ''
  let quoted = false
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i]
    if (char === '"' && quoted && text[i + 1] === '"') { value += '"'; i += 1 }
    else if (char === '"') quoted = !quoted
    else if (char === ',' && !quoted) { row.push(value); value = '' }
    else if ((char === '\n' || char === '\r') && !quoted) {
      if (char === '\r' && text[i + 1] === '\n') i += 1
      row.push(value); value = ''
      if (row.some((cell) => cell.trim())) rows.push(row)
      row = []
    } else value += char
  }
  row.push(value)
  if (row.some((cell) => cell.trim())) rows.push(row)
  return rows
}

export function calendarFile(post: ScheduledPost, product?: Product) {
  const start = new Date(`${post.date}T${post.time}:00`)
  if (Number.isNaN(start.getTime())) throw new Error('Choose a valid date and time.')
  const end = new Date(start.getTime() + 30 * 60_000)
  const stamp = (date: Date) => date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
  const escape = (value: string) => value.replace(/\\/g, '\\\\').replace(/,/g, '\\,').replace(/;/g, '\\;').replace(/\n/g, '\\n')
  const description = `${post.caption}\n${product ? `Product: ${product.name}\n${product.url}` : ''}\nThis is a calendar reminder, not an automatic TikTok post.`
  return `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//PitchCut//Posting Planner//EN\r\nBEGIN:VEVENT\r\nUID:${post.id}@pitchcut.app\r\nDTSTAMP:${stamp(new Date())}\r\nDTSTART:${stamp(start)}\r\nDTEND:${stamp(end)}\r\nSUMMARY:${escape(`Post ${post.clipName} to TikTok`)}\r\nDESCRIPTION:${escape(description)}\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`
}
