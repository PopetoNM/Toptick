// Run this in the disposable Windows account against the packaged media helper.
// Measure the pixels directly even when the OS encoder omits its colour tags.
const { readFileSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')
const assert = require('node:assert/strict')
module.exports = function probe(tree) {
  const tests = join(tree, 'windows', 'test')
  const original = readFileSync(join(tests, 'movie-ffmpeg.test.cjs'), 'utf8')
  const begin = original.indexOf('        assert.equal(video.color_space,')
  const end = original.indexOf('        assert.equal(video.avg_frame_rate,', begin)
  assert(begin > 0 && end > begin)
  const probe = `
        console.log('STREAM', JSON.stringify([video.color_space,video.color_range,video.avg_frame_rate,video.nb_frames,video.duration,audio?.duration]))
        if (video.color_space !== undefined) assert.equal(video.color_space, 'bt709')
        if (video.color_range !== undefined) assert.equal(video.color_range, 'tv')
        const samples = execFileSync(fixtures, [
          '-v', 'error', '-xerror', '-i', output, '-an', '-vf', 'crop=2:2',
          '-pix_fmt', 'yuv420p', '-f', 'rawvideo', 'pipe:1'
        ], { windowsHide: true })
        assert.equal(samples.length, options.seconds * 24 * 6)
        console.log('YUV', Array.from(samples.subarray(0,6)), Array.from(samples.subarray(-6)))
        for (let i=0; i<samples.length; i+=6) {
          const [y,cb,cr] = i < samples.length/2 ? [63,102,240] : [32,240,118]
          for (const [k,v] of [y,y,y,y,cb,cr].entries()) assert(Math.abs(samples[i+k]-v)<=5,
            'Wrong BT.709 sample at ' + (i+k) + ': ' + samples[i+k] + ' vs ' + v)
        }
`
  const file = join(tests, 'measured-colour.test.cjs')
  writeFileSync(file, original.slice(0, begin) + probe + original.slice(end), { flag: 'wx' })
  return file
}
