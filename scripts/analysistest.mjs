// Verifica el análisis de calidad (corte + genuino + aviso) en TODOS los formatos.
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import os from 'node:os'
import { readFileSync, mkdirSync } from 'node:fs'
import { getFfmpegPath } from '../electron/ffmpeg-paths.js'

const FF = getFfmpegPath()
const tmp = join(os.tmpdir(), 'af-analysis'); mkdirSync(tmp, { recursive: true })
const W = 1024, H = 320, SR = 44100, nyquist = SR / 2
const LAVFI = `aformat=channel_layouts=mono,showspectrumpic=s=${W}x${H}:mode=combined:color=intensity:scale=log:fscale=lin:legend=0:gain=1.1`
const LOSSLESS = new Set(['wav', 'flac', 'aiff', 'aif'])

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
  const isCutoff = bestY > 0 && range >= max * 0.15 && bestFar <= floor + range * 0.18 && bestBelow >= floor + range * 0.15 && bestE >= Math.max(8, (bestBelow - floor) * 0.45)
  let kHz = (nyquist * (H - 1 - (isCutoff ? bestY : 0))) / (H - 1) / 1000
  if (isCutoff) kHz = Math.max(0, kHz - 0.8)
  return { kHz, isCutoff }
}
function classify(kHz, format, isCutoff) {
  const nyquistK = nyquist / 1000
  const genuineK = Math.min(21, nyquistK - 0.6)
  let q
  if (!isCutoff || kHz >= genuineK) q = 'GENUINA'
  else if (kHz >= 19) q = 'muy buena ~320'
  else if (kHz >= 17) q = 'buena ~256'
  else if (kHz >= 15.5) q = 'media ~192'
  else if (kHz >= 13.5) q = 'baja ~128'
  else if (kHz >= 10.5) q = 'baja ~96'
  else q = 'muy baja ~64'
  const realCutoff = isCutoff && kHz < nyquistK - 0.9
  let warn = ''
  if (realCutoff && LOSSLESS.has(format)) warn = '⚠ FALSO lossless'
  return { q, warn }
}
function spectro(file) {
  const raw = join(tmp, 'f.rgb')
  spawnSync(FF, ['-y', '-i', file, '-lavfi', LAVFI, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-frames:v', '1', raw], { maxBuffer: 1 << 26 })
  return readFileSync(raw)
}

// Fuentes: genuina (espectro completo) y falsa (de un mp3 128k estéreo, corte ~16k)
const genuine = join(tmp, 'genuine.flac')
spawnSync(FF, ['-y', '-f', 'lavfi', '-i', `anoisesrc=color=pink:r=${SR}:d=8`, '-ac', '2', genuine])
const fakeMp3 = join(tmp, 'fake.mp3')
spawnSync(FF, ['-y', '-i', genuine, '-b:a', '128k', '-ac', '2', fakeMp3])

const enc = { wav: ['-c:a', 'pcm_s16le'], flac: ['-c:a', 'flac'], aiff: ['-c:a', 'pcm_s16be'], mp3: ['-c:a', 'libmp3lame', '-b:a', '320k'], aac: ['-c:a', 'aac', '-b:a', '256k'], ogg: ['-c:a', 'libvorbis', '-q:a', '6'], m4a: ['-c:a', 'aac', '-b:a', '256k', '-f', 'ipod'] }

for (const [label, srcFile] of [['GENUINA', genuine], ['FALSA(de mp3 128)', fakeMp3]]) {
  console.log(`\n=== Fuente ${label} ===`)
  for (const fmt of Object.keys(enc)) {
    const out = join(tmp, `o_${label}.${fmt}`)
    spawnSync(FF, ['-y', '-i', srcFile, ...enc[fmt], out])
    const { kHz, isCutoff } = detect(spectro(out))
    const { q, warn } = classify(kHz, fmt, isCutoff)
    console.log(`  ${fmt.padEnd(5)} corte=${kHz.toFixed(1)}kHz  ->  ${q.padEnd(14)} ${warn}`)
  }
}
