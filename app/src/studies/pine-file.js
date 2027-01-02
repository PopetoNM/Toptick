// Read a user-chosen text file into a new, unsaved draft. Pine is evaluated
// only after the user runs it through the existing isolated worker.
export async function pineDraft(file) {
  if (!file || !/\.(?:pine|txt)$/i.test(file.name)) throw Error('Choose a .pine or .txt file.')
  if (!file.size || file.size > 128000)
    throw Error('Choose a nonempty file of up to 32,000 characters.')
  const source = (await file.text()).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  if (!source.trim() || source.length > 32000 || /[\u0000\uFFFD]/.test(source))
    throw Error('Use UTF-8 text with up to 32,000 characters.')
  if (!/^\s*\/\/@version\s*=\s*[56]\s*$/m.test(source) || !/^\s*indicator\s*\(/m.test(source))
    throw Error('Unavailable in replay. Choose a Pine v5 or v6 indicator.')
  return {
    source,
    imported: true,
    name: (
      source.match(/^\s*indicator\s*\(\s*(?:title\s*=\s*)?["']([^"'\n]+)/m)?.[1] ||
      file.name.replace(/\.[^.]*$/, '')
    ).slice(0, 80),
  }
}
