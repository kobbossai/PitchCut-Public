// Suggest a title locally. Never alter the shared description or add claims.
export function suggestShortsTitle(description: string, cap = 90): string {
  const clean = description
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/(^|\s)#[^\s#]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!clean) return ''
  const first = clean.match(/^(.+?[.!?])(?:\s|$)/)?.[1] ?? clean
  const line = first.length >= 16 ? first : clean
  if (line.length <= cap) return line
  let last = ''
  for (const word of line.split(' ')) {
    const next = last ? last + ' ' + word : word
    if (next.length > cap - 1) break
    last = next
  }
  if (!last) {
    // Avoid splitting a surrogate pair on an unusually long first token.
    for (const c of line) {
      if ((last + c).length > cap - 1) break
      last += c
    }
  }
  return last.trimEnd().replace(/[,:;\-/]+$/, '') + '…'
}

