const accents = /[\u0300-\u036f]/g
export const normalize = (text) =>
  String(text ?? '')
    .normalize('NFD')
    .replace(accents, '')
    .toLowerCase()
    .replace(/[-_–—/.,()·]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

// The same query works for built-ins, saved scripts, and active settings.
export function matchStudy(term) {
  const words = term.split(' ')
  return (row) => {
    if (!term) return 1
    const name = normalize(row.name)
    const alias = normalize(row.alias)
    if (term === name || term === alias) return 5
    if (name.startsWith(term) || alias.startsWith(term)) return 4
    const title = name + ' ' + alias
    if (words.every((w) => title.includes(w))) return 3
    const more =
      title +
      ' ' +
      normalize(
        [
          row.terms,
          row.kind,
          row.provider,
          row.categories.includes('flow') ? 'order flow' : '',
        ].join(' '),
      )
    return words.every((w) => more.includes(w)) ? 2 : 0
  }
}
