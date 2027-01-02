// The same reviewed record drives the offline notice, export text and canvas.
// Direct Commons IDs are short enough to survive a 1080px-wide video frame.
const commons = (page) => 'https://commons.wikimedia.org/?curid=' + page
const title = (c) =>
  c.source.title || decodeURIComponent(c.url.split('/wiki/File:')[1]).replaceAll('_', ' ')
const attribution = (c) => c.source.credit || [c.author, 'Wikimedia Commons', c.license].join(' / ')
const shareAlike = (c) => c.license.startsWith('CC BY-SA ')
const musicCredit = (track) => 'Music · ' + track.title + ' by Toptick · © 2026 Plamen'
const musicTerms = 'CC BY 4.0 · https://creativecommons.org/licenses/by/4.0/'
const musicEdit = 'Excerpt synchronized to video. Timing and level may be adjusted.'

export function photoCredit(c) {
  const s = c.source
  return [
    '“' + title(c) + '”',
    attribution(c),
    c.url,
    s.originalPageId && 'Before cropping · ' + commons(s.originalPageId),
    s.flickr && 'Flickr source as listed on Commons · ' + s.flickr,
    c.license + ' ' + c.licenseUrl,
    s.sourceNotice && 'Embedded source notice · ' + s.sourceNotice,
    s.review,
    s.prior,
    'Toptick · ' + s.changes,
    shareAlike(c) && 'ShareAlike · Adapted photo under the same ' + c.license + ' licence.',
  ]
    .filter(Boolean)
    .join('\n')
}

// Every shot carries its own credit even if a platform strips metadata.
export function frameCredits(photo, track, provider) {
  const lines = []
  if (provider || track)
    lines.push([provider, track && musicCredit(track)].filter(Boolean).join('   •   '))
  if (track) lines.push('Synced excerpt · ' + musicTerms)
  if (photo) {
    const { source: s } = photo
    lines.push(
      ['“' + title(photo) + '”', s.prior].filter(Boolean).join(' · '),
      [attribution(photo), s.sourceNotice && 'Source tag · ' + s.sourceNotice]
        .filter(Boolean)
        .join(' · '),
      commons(s.pageId) + '   ·   ' + photo.licenseUrl,
      'Photo adapted · Reframed, shaded and overlaid' +
        (shareAlike(photo) ? ' · ShareAlike under the same licence' : ''),
    )
  }
  return lines
}

export function exportCredits(shots, track, provider, image) {
  // Save PNG paints fraction 1, i.e. just the last shot, without sound.
  const selected = image ? shots.slice(-1) : shots
  return [
    ...selected.map(photoCredit),
    selected.length &&
      (image
        ? 'Export · Photo reframed, shaded and overlaid with trade graphics.'
        : 'Export · Photos reframed, shaded and overlaid with trade graphics. Motion may include pans and zooms.'),
    !image && track && [musicCredit(track), musicTerms, musicEdit, 'No warranty.'].join('\n'),
    provider,
  ]
    .filter(Boolean)
    .join('\n\n')
}
