import {
  createElement,
  X,
  Clapperboard,
  Download,
  Image as Photo,
  Play,
  Pause,
  Upload,
  Music2,
  ChartCandlestick,
  CarFront,
  AudioLines,
  Film,
  Square,
  RectangleVertical,
  RectangleHorizontal,
} from 'lucide'
import { paletteFor } from './preferences.js'
import { journalFeed } from './history.js'
import { formats, fps, previewTime, reelData, musicSamples, musicWav } from './trade-reel.js'
import { brands, byBrand, music } from './reel-library.js'
import { escapeHtml as esc } from './markup.js'
import { frames, label } from './chart.js'
import { paintReel } from './reel-paint.js'
import { exportCredits } from './reel-credits.js'
import { creditedPng } from './reel-png.js'

const bridge = window.webkit?.messageHandlers?.tradeMovie
const icon = (name, size = 18) =>
  createElement(name, { height: size, width: size, 'stroke-width': 1.7, 'aria-hidden': true })
    .outerHTML
const clock = (t) => Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0')
function base64(buffer) {
  const bytes = new Uint8Array(buffer),
    parts = []
  for (let i = 0; i < bytes.length; i += 16384)
    parts.push(String.fromCharCode(...bytes.subarray(i, i + 16384)))
  return btoa(parts.join(''))
}
function ready(el, event) {
  return new Promise((resolve, reject) => {
    const finish = (e) => {
      clearTimeout(timer)
      el.removeEventListener(event, finish)
      el.removeEventListener('error', finish)
      if (e?.type === event) resolve()
      else reject(Error('Could not read the file. Try a JPEG, PNG or a compatible video such as WebM on Windows or MP4 on Mac.'))
    }
    const timer = setTimeout(finish, 10000)
    el.addEventListener(event, finish, { once: true })
    el.addEventListener('error', finish, { once: true })
  })
}
function release(media) {
  if (!media) return
  media.pause?.()
  URL.revokeObjectURL(media.src)
  media.removeAttribute('src')
  media.load?.()
}
async function loadMedia(file) {
  const video = file.type.startsWith('video/')
  if (!video && !file.type.startsWith('image/')) throw Error('Choose an image or a video.')
  const el = document.createElement(video ? 'video' : 'img')
  if (video) {
    el.muted = true
    el.playsInline = true
    el.loop = true
    el.preload = 'auto'
  }
  try {
    const loaded = ready(el, video ? 'loadeddata' : 'load')
    el.src = URL.createObjectURL(file)
    await loaded
    if (video && !(el.videoWidth && Number.isFinite(el.duration) && el.duration > 0))
      throw Error('Video has no playable frames.')
    return el
  } catch (e) {
    release(el)
    throw e
  }
}
async function seek(media, time) {
  if (!media?.videoWidth) return
  const target = time % media.duration
  if (Math.abs(media.currentTime - target) < 0.001 && !media.seeking) return
  const done = ready(media, 'seeked')
  media.currentTime = target
  await done
}
function layout() {
  return `<div class="rv-top">
  <div class="rv-heading">${icon(Clapperboard, 23)}<strong>Trade video</strong><small></small></div>
  <div class="rv-output"><button data-pane-btn="credits" hidden>Credits</button><button data-rv="image" title="Save the final frame as PNG">${icon(Photo)} Save PNG</button><button data-rv="export">${icon(Download)} Export MP4</button></div>
  <button data-rv="close" title="Close video editor" aria-label="Close video editor">${icon(X, 21)}</button>
 </div>
 <div class="rv-body">
  <section class="rv-preview">
   <div class="rv-format">${[
     ['square', Square, '1:1'],
     ['story', RectangleVertical, '9:16'],
     ['wide', RectangleHorizontal, '16:9'],
   ]
     .map(
       ([key, node, name]) =>
         `<button data-format="${key}" aria-label="${key} ${name}">${icon(node, 15)}${name}</button>`,
     )
     .join('')}</div>
   <div class="rv-stage"><canvas aria-label="Simulated trade preview"></canvas></div>
   <div class="rv-player"><button data-rv="play" aria-label="Play preview">${icon(Play, 17)}</button><input type="range" min="0" max="1" step=".001" value="1" data-rv="position" aria-label="Preview position"><output></output></div>
   <div class="rv-status" role="status"></div>
  </section>
  <aside class="rv-settings">
   <div class="rv-trade"><strong></strong><span></span></div>
   <div class="rv-panels">
   <div data-pane="backdrop">
    <h3>Background</h3>
    <input type="file" accept="image/*,video/*" data-rv="file" hidden>
    <button class="rv-drop" data-rv="media">${icon(Upload, 24)}<span>Choose photo or video</span><small>or drop a file here</small></button>
    <div class="rv-swatches">${['#0b0b0c', '#212833', '#152e26', '#3b1725', '#433151'].map((c) => `<button aria-label="Solid ${c}" data-color="${c}" style="--swatch:${c}"></button>`).join('')}</div>
    <button class="rv-file" data-pane-btn="garage">${icon(CarFront)}Browse car edits</button>
    <label data-trim hidden>Video start<input type="range" min="0" max="0" value="0" step=".1" data-rv="vstart"><output></output></label>
    <button class="rv-file" data-rv="original" hidden>${icon(AudioLines)}Use video soundtrack</button>
   </div>
   <div data-pane="garage" hidden>
    <h3>Car edits</h3>
    <select data-rv="brand" aria-label="Car brand">${brands.map((b) => `<option>${esc(b)}</option>`).join('')}</select>
    <div class="rv-cars"></div>
    <button class="rv-file" data-rv="mix">${icon(Clapperboard)}Use all four</button>
    <p class="rv-credit"></p>
   </div>
   <div data-pane="credits" hidden>
    <h3>Export credits</h3>
    <label>Credits for<select data-rv="creditType"><option value="movie">MP4 post</option><option value="image">PNG post</option></select></label>
    <p class="rv-rights"></p>
    <textarea data-rv="creditText" aria-label="Export credits" rows="9" readonly></textarea>
    <button class="rv-file" data-rv="copyCredits">Copy credits</button>
   </div>
   <div data-pane="chart" hidden>
    <h3>Chart &amp; colour</h3>
    <label>Chart<select data-rv="chart"><option value="candles">Entry chart</option><option value="color">Teal &amp; red</option><option value="mono">Monochrome</option><option value="line">White line</option></select></label>
    <label>Interval<select data-rv="interval"></select></label>
    <label>Show net P&amp;L<input type="checkbox" data-rv="amount" checked></label>
    <label>Signature<input data-rv="handle" type="text" placeholder="@username" maxlength="24" autocomplete="off"></label>
    <p>Prices, size and date remain visible. Notes stay private.</p>
   </div>
   <div data-pane="music" hidden>
    <h3>Music</h3>
    <input type="file" data-rv="audio" accept="audio/*" hidden>
    <button class="rv-file" data-rv="upload">${icon(Upload)}Choose audio file</button>
    <select aria-label="Soundtrack" data-rv="song"><option value="none">No music</option>${music.map((t, i) => `<option value="${i}">${esc(t.title)} · ${t.bpm} BPM</option>`).join('')}</select>
    <label>Volume<input data-rv="volume" type="range" min="0" max="100" value="70"></label>
    <label>Start<input data-rv="offset" type="range" min="0" max="0" value="0" step=".1"><output></output></label>
    <div class="rv-songs">${music.map((t, i) => `<button data-track="${i}">${icon(Play, 15)}<span>${esc(t.title)}<small>${esc(t.genre)}</small></span><i>${t.bpm} BPM</i></button>`).join('')}</div>
   </div>
   </div>
   <div class="rv-shared">
   <label>Duration<select data-rv="duration"><option value="6">6 seconds</option><option selected value="9">9 seconds</option><option value="12">12 seconds</option></select></label>
   <label>Motion<select data-rv="motion"><option value="cut">Beat cuts</option><option value="slow">Slow zoom</option><option value="still">Still</option></select></label>
   <label>Shade<input data-rv="dim" type="range" min="0" max="85" value="22"></label>
   </div>
  </aside>
 </div>
 <div class="rv-dock">${[
   ['backdrop', 'Background', Photo],
   ['garage', 'Car edits', CarFront],
   ['chart', 'Chart & colour', ChartCandlestick],
   ['music', 'Music', Music2],
 ]
   .map(
     ([key, title, glyph]) =>
       `<button data-pane-btn="${key}" aria-pressed="${key === 'backdrop'}">${icon(glyph, 20)}${title}</button>`,
   )
   .join('')}</div>

 <div class="rv-progress" hidden>${icon(Film, 26)}<b>Rendering video</b><progress max="1" value="0"></progress><button data-rv="cancel">Cancel</button></div>`
}
async function createVideo(item, index, catalog) {
  if (document.getElementById('tradeVideo')) return
  const trade = item.account.trades[index]
  if (!trade) return
  const t = { ...trade, journal: { source: item.source, ...trade.journal } }
  const fallback = t.journal.tf ? 0 : item.tf?.[t.symbol] || 0
  const dialog = document.createElement('dialog')
  dialog.id = 'tradeVideo'
  dialog.setAttribute('aria-label', 'Trade video')
  dialog.innerHTML = layout()
  const find = (q) => dialog.querySelector(q),
    get = (id) => find('[data-rv="' + id + '"]')
  const canvas = find('.rv-stage canvas'),
    position = get('position'),
    progress = find('.rv-progress')
  const prefs = t.journal?.chart || item
  const style = {
    palette: prefs.dark != null || prefs.dayColors || prefs.nightColors ? paletteFor(prefs) : null,
    candleStyle: prefs.candleStyle || 'candles',
    borders: prefs.borders ?? !prefs.dark,
    showWicks: prefs.showWicks !== false,
    color: '#0b0b0c',
    chart: 'candles',
    format: 'square',
    dim: 22,
    amount: true,
    handle: '',
    motion: 'cut',
    seconds: 9,
    bpm: 0,
    shots: [],
  }
  const base = t.journal?.base || item.base
  let bars = t.journal?.bars,
    movieFile,
    userSong,
    currentSong = 'none'
  let data,
    media,
    song,
    audio,
    source,
    playing = false,
    exporting = false,
    cancelled = false,
    loading = true,
    frame,
    started
  let seconds = 9,
    fraction = 1
  const status = (msg, error = false) => {
    find('.rv-status').textContent = msg
    find('.rv-status').classList.toggle('bad', error)
  }
  function notice() {
    if (!data) return
    const [width, height] = formats[style.format]
    status(
      width +
        ' × ' +
        height +
        '   ·   ' +
        fps +
        ' fps   ·   ' +
        data.mode +
        (data.interval ? '   ·   ' + data.interval : ''),
    )
  }
  const credits = (image) => exportCredits(style.shots, music[+currentSong], data?.credit, image)
  function showCredits() {
    const image = get('creditType').value === 'image'
    const text = credits(image)
    const hasPhoto = style.shots.length > 0
    find('.rv-rights').textContent = hasPhoto
      ? 'Keep the credits and links with your post. Describe further changes and follow the listed ShareAlike terms. PNG credits only the last photo.'
      : text
        ? 'Share with these credits and links. Describe further changes.'
        : 'No bundled credits for this export.'
    get('creditText').value = text
    get('copyCredits').disabled = !text
  }
  async function copyCredits() {
    const field = get('creditText')
    field.focus()
    field.select()
    try {
      await navigator.clipboard.writeText(field.value)
      status('Credits copied')
    } catch {
      status('Credits selected. Press ⌘C or Ctrl+C to copy.')
    }
  }
  function update() {
    const creditButton = find('[data-pane-btn="credits"]')
    creditButton.hidden = !style.shots.length && !music[+currentSong] && !data?.credit
    if (!find('[data-pane="credits"]').hidden) {
      if (creditButton.hidden) showPane('backdrop')
      else showCredits()
    }
    for (const key of ['format', 'color', 'track', 'car']) {
      for (const btn of dialog.querySelectorAll('[data-' + key + ']')) {
        const value = btn.dataset[key]
        const selected =
          key === 'color'
            ? !media && !style.shots.length && value === style.color
            : key === 'track'
              ? value === songKey()
              : key === 'car'
                ? style.shots.some((s) => s.file === byBrand(get('brand').value)[+value]?.file)
                : value === style.format
        btn.setAttribute('aria-pressed', String(selected))
      }
    }
    get('volume').disabled = songKey() === 'none'
    get('offset').disabled = songKey() === 'none'
    get('offset').max = String(Math.max(0, (song?.duration || 0) - seconds))
    get('vstart').max = String(Math.max(0, (media?.duration || 0) - seconds))
    for (const key of ['offset', 'vstart'])
      get(key).nextElementSibling.textContent = (+get(key).value).toFixed(1) + 's'
    get('original').hidden = !movieFile
    find('[data-trim]').hidden = !movieFile
    get('dim').disabled = !media && !style.shots.length
    get('motion').disabled = !style.shots.length && (!media || !!movieFile)
    find('.rv-dock').inert = loading || exporting
    for (const button of dialog.querySelectorAll('.rv-output button,.rv-player button'))
      button.disabled = loading || !data
    find('.rv-settings').inert = loading || exporting
    find('.rv-preview').inert = loading || exporting
    find('.rv-top').inert = exporting
    progress.hidden = !exporting
  }
  function paint(image = false) {
    if (!data) return
    style.track = image ? null : music[+currentSong]
    style.offset = +get('offset').value
    paintReel(canvas, data, style, fraction, media)
    position.value = fraction
    find('.rv-player output').textContent = clock(seconds * fraction) + ' / ' + clock(seconds)
  }
  function format() {
    const [w, h] = formats[style.format]
    canvas.width = w
    canvas.height = h
    paint()
    update()
    notice()
  }
  const offset = () => +get('vstart').value
  const songKey = () => get('song').value
  const soundtrack = () =>
    songKey() === 'none' || !song
      ? null
      : musicSamples(song, seconds, +get('volume').value / 100, 44100, +get('offset').value)
  function showPane(id) {
    if (id === 'credits') showCredits()
    for (const panel of dialog.querySelectorAll('[data-pane]'))
      panel.hidden = panel.dataset.pane !== id
    for (const button of dialog.querySelectorAll('.rv-dock button'))
      button.setAttribute('aria-pressed', String(button.dataset.paneBtn === id))
    find('.rv-panels').scrollTop = 0
  }
  function showCars() {
    const rows = byBrand(get('brand').value)
    find('.rv-cars').innerHTML = rows
      .map(
        (c, i) =>
          `<button data-car="${i}" aria-label="${esc(c.brand + ' ' + c.model)}"><img alt="" src="media/${c.folder}/${c.file}"><span>${esc(c.model)}</span></button>`,
      )
      .join('')
  }
  function removeBackground() {
    release(media)
    media = null
    for (const s of style.shots) release(s.img)
    style.shots = []
    movieFile = null
    get('vstart').value = 0
    get('media').querySelector('span').textContent = 'Choose photo or video'
    find('.rv-credit').textContent = ''
  }
  async function asset(folder, file) {
    const encoded = await bridge.postMessage({ action: 'asset', folder, file })
    return Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0))
  }
  async function loadingMedia(fn) {
    if (loading || exporting) return
    pause()
    loading = true
    update()
    status('Opening media…')
    try {
      await fn()
      if (dialog.open) {
        paint()
        notice()
      }
    } catch (error) {
      status(error.message || String(error), true)
    } finally {
      loading = false
      update()
    }
  }
  async function carEdit(car) {
    const rows = byBrand(get('brand').value)
    const selection = car == null ? rows : [rows[+car]]
    await loadingMedia(async () => {
      const shots = []
      try {
        for (const c of selection) {
          const bytes = await asset(c.folder, c.file)
          const img = await loadMedia(new Blob([bytes], { type: 'image/jpeg' }))
          shots.push({ ...c, img })
        }
        if (!dialog.open) return
        removeBackground()
        style.shots = shots
        find('.rv-credit').textContent = shots
          .map((c) => c.model + ' · ' + c.author + ' · ' + c.license)
          .join('  /  ')
      } finally {
        if (style.shots !== shots) for (const s of shots) release(s.img)
      }
    })
  }
  async function decode(bytes) {
    audio ??= new AudioContext()
    const result = await audio.decodeAudioData(bytes)
    if (!result.length) throw Error('No playable audio.')
    return result
  }
  function pickSong(key, buffer) {
    song = buffer
    get('song').value = key
    get('offset').max = String(Math.max(0, (song?.duration || 0) - seconds))
    get('offset').value = 0
    style.bpm = music[+key]?.bpm || 0
    currentSong = key
  }
  async function chooseSong(key, listen = false) {
    let success = false
    await loadingMedia(async () => {
      try {
        const track = music[+key]
        const buffer =
          key === 'none'
            ? null
            : key === 'custom'
              ? userSong
              : await decode((await asset('soundtracks', track.file)).buffer)
        pickSong(key, buffer)
        success = true
      } catch (e) {
        get('song').value = currentSong
        throw e
      }
    })
    if (success && listen && dialog.open) {
      fraction = 0
      play()
    }
  }
  async function chooseFile(file, isAudio) {
    if (!file) return
    await loadingMedia(async () => {
      if (isAudio) {
        if (file.size > 36 * 1024 * 1024) throw Error('Choose a file smaller than 36 MB for audio.')
        userSong = await decode(await file.arrayBuffer())
        const option = get('song').querySelector('[value=custom]') || new Option('', 'custom')
        option.textContent = file.name
        get('song').append(option)
        pickSong('custom', userSong)
        if (file === movieFile) get('offset').value = offset()
        showPane('music')
      } else {
        const next = await loadMedia(file)
        if (!dialog.open) {
          release(next)
          return
        }
        removeBackground()
        media = next
        if (media.videoWidth) movieFile = file
        next.onseeked = () => {
          if (!playing && !exporting && dialog.open) paint()
        }
        get('media').querySelector('span').textContent = file.name
        showPane('backdrop')
        await seek(media, previewTime(fraction, seconds, offset()))
      }
    })
  }

  function pause() {
    cancelAnimationFrame(frame)
    playing = false
    if (source) {
      source.stop()
      source.disconnect()
      source = null
    }
    media?.pause?.()
    get('play').innerHTML = icon(Play, 17)
    get('play').setAttribute('aria-label', 'Play preview')
  }
  function animate(now) {
    if (!playing || !dialog.open) return
    fraction = Math.max(0, Math.min(1, (now - started) / (seconds * 1000)))
    paint()
    if (fraction >= 1) {
      pause()
      if (media?.videoWidth) media.currentTime = previewTime(1, seconds, offset()) % media.duration
    } else frame = requestAnimationFrame(animate)
  }
  async function play() {
    if (playing) return pause()
    if (fraction >= 0.999) fraction = 0
    notice()
    const sounds = soundtrack()
    playing = true
    try {
      if (sounds) {
        audio ??= new AudioContext()
        await audio.resume()
      }
      if (media?.videoWidth) {
        media.currentTime = previewTime(fraction, seconds, offset()) % media.duration
        await media.play()
      }
      if (!playing || !dialog.open) return
      if (sounds) {
        const buffer = audio.createBuffer(2, sounds.left.length, sounds.rate)
        buffer.copyToChannel(sounds.left, 0)
        buffer.copyToChannel(sounds.right, 1)
        source = audio.createBufferSource()
        source.buffer = buffer
        source.connect(audio.destination)
        source.start(0, seconds * fraction)
      }
      get('play').innerHTML = icon(Pause, 17)
      get('play').setAttribute('aria-label', 'Pause preview')
      started = performance.now() - fraction * seconds * 1000
      frame = requestAnimationFrame(animate)
    } catch (e) {
      pause()
      status('Preview failed. ' + e.message, true)
    }
  }

  function pngData() {
    const png = canvas.toDataURL('image/png').split(',')[1]
    const description = credits(true)
    if (!description) return png
    const bytes = Uint8Array.from(atob(png), (c) => c.charCodeAt(0))
    return base64(creditedPng(bytes, description))
  }
  async function saveMovie(image) {
    if (!data || exporting || loading) return
    pause()
    exporting = true
    cancelled = false
    const meter = find('progress')
    meter.value = 0
    get('cancel').disabled = image
    find('.rv-progress b').textContent = image ? 'Preparing PNG' : 'Rendering video'
    update()
    const send = (action, body = {}) => bridge.postMessage({ action, ...body })
    try {
      let result
      if (image) {
        fraction = 1
        await seek(media, previewTime(1, seconds, offset()))
        paint(true)
        result = await send('image', { data: pngData() })
      } else {
        await send('begin', { width: canvas.width, height: canvas.height, seconds })
        const frames = seconds * fps
        for (let i = 0; i < frames; i++) {
          if (cancelled || !dialog.open) {
            await send('cancel')
            status('Export cancelled')
            return
          }
          fraction = i / (frames - 1)
          await seek(media, offset() + i / fps)
          paint()
          const jpeg = canvas.toDataURL('image/jpeg', 0.94).split(',')[1]
          await send('frame', { data: jpeg })
          meter.value = (i + 1) / frames
        }
        get('cancel').disabled = true
        find('.rv-progress b').textContent = 'Finishing MP4…'
        const track = soundtrack()
        result = await send('finish', track ? { audio: base64(musicWav(track)) } : {})
      }
      if (result === 'saved') get('creditType').value = image ? 'image' : 'movie'
      status(result === 'saved' ? (image ? 'PNG saved' : 'MP4 saved') : 'Export cancelled')
    } catch (e) {
      await send('cancel').catch(() => {})
      status('Export failed. ' + (e.message || String(e)), true)
    } finally {
      exporting = false
      if (image && dialog.open) paint()
      update()
    }
  }
  dialog.oncancel = (e) => {
    if (exporting) {
      e.preventDefault()
      if (!get('cancel').disabled) cancelled = true
    }
  }
  dialog.onclose = () => {
    pause()
    removeBackground()
    audio?.close()
    dialog.remove()
  }
  dialog.onkeydown = (e) => {
    e.stopPropagation()
    if (e.code === 'Space' && !exporting && !loading && e.target === dialog) {
      e.preventDefault()
      play()
    }
  }
  dialog.onclick = (e) => {
    const button = e.target.closest('button')
    if (!button) return
    const { rv, paneBtn, car, track, format: ratio, color } = button.dataset
    if (rv === 'cancel') {
      cancelled = true
      return
    }
    if (exporting) return
    if (rv === 'close') return dialog.close()
    if (loading) return
    if (paneBtn) return showPane(paneBtn)
    if (rv === 'copyCredits') return copyCredits()
    if (car != null || rv === 'mix') return carEdit(car)
    if (track != null) {
      if (track === songKey() && playing) return pause()
      audio ??= new AudioContext()
      audio.resume().catch(() => {})
      return chooseSong(track, true)
    }
    if (rv === 'original') return chooseFile(movieFile, true)
    if (rv === 'play') return play()
    if (rv === 'media') return get('file').click()
    if (rv === 'upload') return get('audio').click()
    if (rv === 'export' || rv === 'image') return saveMovie(rv === 'image')
    pause()
    if (ratio) style.format = ratio
    if (color) {
      removeBackground()
      style.color = color
    }
    format()
  }
  dialog.oninput = async (e) => {
    const key = e.target.dataset.rv
    if (!key || loading || exporting || key === 'audio' || key === 'file') return
    pause()
    if (key === 'creditType') return showCredits()
    if (key === 'brand') {
      showCars()
      update()
      return
    }
    if (key === 'song') return chooseSong(songKey())
    if (key === 'interval') data = reelData(t, bars, base, +get('interval').value || fallback)
    style.chart = get('chart').value
    style.motion = get('motion').value
    style.dim = +get('dim').value
    style.handle = get('handle').value
    style.amount = get('amount').checked
    seconds = style.seconds = +get('duration').value
    update()
    if (key === 'position' || key === 'duration' || key === 'vstart') {
      fraction = +position.value
      if (media?.videoWidth)
        media.currentTime = previewTime(fraction, seconds, offset()) % media.duration
    }
    paint()
    notice()
  }
  for (const name of ['file', 'audio'])
    get(name).onchange = (e) => {
      const f = e.target.files[0]
      e.target.value = ''
      chooseFile(f, name === 'audio')
    }
  dialog.ondragover = (e) => e.preventDefault()
  dialog.ondrop = (e) => {
    e.preventDefault()
    const file = e.dataTransfer.files[0]
    if (file) chooseFile(file, file.type.startsWith('audio/'))
  }
  get('brand').value = brands.includes('Ferrari') ? 'Ferrari' : brands[0]
  showCars()
  document.body.append(dialog)
  dialog.tabIndex = -1
  dialog.showModal()
  dialog.focus()
  status('Reading trade…')
  update()
  try {
    if (!bars?.length && (!['NQ', 'ES'].includes(t.symbol) || t.journal.source === 'NQ-1')) {
      try {
        bars = await journalFeed(catalog, t.symbol, base, t.start, t.end, t.journal.source)
      } catch {
        bars = null
      }
    }
    if (!dialog.open) return
    data = reelData(t, bars, base, fallback)
    style.amount = !item.hidePL
    get('amount').checked = style.amount
    find('.rv-heading small').textContent = 'Trade #' + (index + 1)
    find('.rv-trade strong').textContent =
      data.symbol + '  ·  ' + (data.direction === 'LONG' ? 'Long' : 'Short')
    find('.rv-trade span').textContent = data.date + '   ·   ' + data.quantity
    await document.fonts.ready
    get('interval').append(
      new Option(
        data.interval
          ? (t.journal?.tf === data.step ? 'Entry · ' : 'Auto · ') + data.interval
          : 'Fills only',
        '0',
      ),
    )
    get('interval').disabled = !data.candles.length
    if (data.candles.length)
      for (const step of frames) {
        if (step >= base && step !== data.step)
          get('interval').append(new Option(label(step), step))
      }
    loading = false
    format()
  } catch (e) {
    status(e.message, true)
  }
}
if (bridge) window.toptickTradeVideo = createVideo
