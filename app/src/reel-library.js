import first from '../media/garage-a/catalog.json'
import second from '../media/garage-b/catalog.json'
import tracks from '../media/soundtracks/catalog.json'
import provenance from '../media/reel-provenance.json'
export const music = tracks
export const cars = [first, second].flatMap((set, i) =>
  set.map((c) => ({
    ...c,
    source: provenance.photos[c.file],
    folder: i ? 'garage-b' : 'garage-a',
  })),
)
export const brands = [...new Set(cars.map((c) => c.brand))].sort()
export const byBrand = (brand) => cars.filter((c) => c.brand === brand)
