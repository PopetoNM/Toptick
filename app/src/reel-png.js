// Add an uncompressed UTF-8 iTXt description to a canvas PNG immediately
// before IEND. Both native bridges save the PNG bytes without re-encoding.
export function creditedPng(png, description) {
  if (!description) return png
  const at = png.length - 12
  if (at < 8 || new DataView(png.buffer, png.byteOffset).getUint32(at + 4) !== 0x49454e44)
    throw Error('Could not attach the PNG credits.')
  const chunk = new TextEncoder().encode('iTXtDescription\0\0\0\0\0' + description)
  let crc = 0xffffffff
  for (const byte of chunk) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
  }
  const bytes = new Uint8Array(png.length + chunk.length + 8)
  const view = new DataView(bytes.buffer)
  bytes.set(png.subarray(0, at))
  view.setUint32(at, chunk.length - 4)
  bytes.set(chunk, at + 4)
  view.setUint32(at + 4 + chunk.length, ~crc)
  bytes.set(png.subarray(at), at + 8 + chunk.length)
  return bytes
}
