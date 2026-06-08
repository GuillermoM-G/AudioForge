// Reproduce la detección de corte del renderer sobre WAV creados desde MP3 reales.
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import os from 'node:os'
import { readFileSync, mkdirSync } from 'node:fs'
import { getFfmpegPath } from '../electron/ffmpeg-paths.js'

const FF = getFfmpegPath()
const tmp = join(os.tmpdir(), 'af-detect'); mkdirSync(tmp, { recursive: true })
const W = 1024, H = 320, SR = 44100, nyquist = SR / 2
const LAVFI = `aformat=channel_layouts=mono,showspectrumpic=s=${W}x${H}:mode=combined:color=intensity:scale=log:fscale=lin:legend=0:gain=1.1`

// detección idéntica a analyzeCutoff del renderer (RGB stride 3)
function detect(buf) {
  const raw = new Float32Array(H)
  for (let y = 0; y < H; y++) { let s = 0; for (let x = 0; x < W; x++) { const i = (y * W + x) * 3; s += 0.299 * buf[i] + 0.587 * buf[i + 1] + 0.114 * buf[i + 2] } raw[y] = s / W }
  const sm = new Float32Array(H)
  for (let y = 0; y < H; y++) { let s = 0, n = 0; for (let j = -2; j <= 2; j++) { const yy = y + j; if (yy >= 0 && yy < H) { s += raw[yy]; n++ } } sm[y] = s / n }
  const sorted = Array.from(sm).sort((a, b) => a - b)
  const floor = sorted[Math.floor(sorted.length * 0.05)], max = sorted[sorted.length - 1], range = Math.max(1, max - floor)
  const w = 5, bandRows = Math.max(6, Math.round((700 * H) / nyquist)), yMax = Math.min(H - 1 - w, Math.floor(H * (1 - 3500 / nyquist)))
  const mean = (a, b) => { let s = 0, n = 0; for (let y = Math.max(0, a); y <= Math.min(H - 1, b); y++) { s += sm[y]; n++ } return n ? s / n : floor }
  let bestY = -1, bestE = -Infinity, bestBelow = 0, bestFar = 0
  for (let y = w; y <= yMax; y++) { const below = mean(y + 1, y + w), above = mean(y - w, y - 1), e = below - above; if (e > bestE) { bestE = e; bestY = y; bestBelow = below; bestFar = mean(y - bandRows - w, y - bandRows) } }
  const hasDarkRegion = range >= max * 0.15
  const aboveIsSilent = bestFar <= floor + range * 0.18
  const belowHasContent = bestBelow >= floor + range * 0.15
  const isSharp = bestE >= Math.max(8, (bestBelow - floor) * 0.45)
  const isCutoff = bestY > 0 && hasDarkRegion && aboveIsSilent && belowHasContent && isSharp
  const cutoffRow = isCutoff ? bestY : 0
  let kHz = (nyquist * (H - 1 - cutoffRow)) / (H - 1) / 1000
  if (isCutoff) kHz = Math.max(0, kHz - 0.8)
  return { kHz, isCutoff, dbg: { floor: floor.toFixed(0), max: max.toFixed(0), range: range.toFixed(0), bestY_kHz: ((nyquist * (H - 1 - bestY)) / (H - 1) / 1000).toFixed(1), bestE: bestE.toFixed(1), bestBelow: bestBelow.toFixed(1), bestFar: bestFar.toFixed(1), hasDarkRegion, aboveIsSilent, belowHasContent, isSharp } }
}
function spectro(file) {
  const raw = join(tmp, 'f.rgb')
  spawnSync(FF, ['-y', '-i', file, '-lavfi', LAVFI, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-frames:v', '1', raw], { maxBuffer: 1 << 26 })
  return readFileSync(raw)
}
function genuineVerdict(kHz, isCutoff) { return !isCutoff || kHz >= Math.min(21, nyquist / 1000 - 0.6) }

const src = join(tmp, 'src.flac')
spawnSync(FF, ['-y', '-f', 'lavfi', '-i', `anoisesrc=color=pink:r=${SR}:d=10`, '-ac', '1', src])

const cases = [
  { n: 'genuine.wav', a: ['-i', src, '-c:a', 'pcm_s16le'] },
  { n: 'mp3-320.wav', mp3: '320k' },
  { n: 'mp3-192.wav', mp3: '192k' },
  { n: 'mp3-128.wav', mp3: '128k' },
  { n: 'mp3-64.wav', mp3: '64k' },
]
for (const c of cases) {
  const out = join(tmp, c.n)
  if (c.mp3) {
    const m = join(tmp, c.n + '.mp3')
    spawnSync(FF, ['-y', '-i', src, '-b:a', c.mp3, '-ac', '2', m]) // estéreo (como los MP3 reales)
    spawnSync(FF, ['-y', '-i', m, '-c:a', 'pcm_s16le', out])
  } else {
    spawnSync(FF, ['-y', ...c.a, out])
  }
  const { kHz, isCutoff, dbg } = detect(spectro(out))
  console.log(`${c.n.padEnd(13)} corte=${kHz.toFixed(1)}kHz  genuino=${genuineVerdict(kHz, isCutoff) ? 'SÍ' : 'no'}`)
}
