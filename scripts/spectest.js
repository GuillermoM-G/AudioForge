// Valida la detección de corte de frecuencia del espectrograma.
// Genera audios con cortes conocidos, extrae el espectrograma como RGB crudo
// (mismos píxeles que verá el canvas del navegador) y aplica el mismo algoritmo.
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import os from 'node:os'
import { readFileSync, mkdirSync } from 'node:fs'
import { getFfmpegPath } from '../electron/ffmpeg-paths.js'

const FFMPEG = getFfmpegPath()
const tmp = join(os.tmpdir(), 'af-spectest')
mkdirSync(tmp, { recursive: true })
const W = 1024, H = 320
const LAVFI = `aformat=channel_layouts=mono,showspectrumpic=s=${W}x${H}:mode=combined:color=intensity:scale=log:fscale=lin:legend=0:gain=1.1`

function gen(name, srcArgs) {
  const out = join(tmp, name)
  const r = spawnSync(FFMPEG, ['-y', ...srcArgs, out])
  if (r.status !== 0) throw new Error(`gen ${name} falló: ${r.stderr}`)
  return out
}

function spectroRaw(input) {
  const raw = join(tmp, 'frame.rgb')
  const r = spawnSync(FFMPEG, ['-y', '-i', input, '-lavfi', LAVFI, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-frames:v', '1', raw], { maxBuffer: 1 << 26 })
  if (r.status !== 0) throw new Error(`spectro falló: ${r.stderr}`)
  return readFileSync(raw)
}

function cutoff(buf, nyquist, debug) {
  const raw = new Float32Array(H)
  for (let y = 0; y < H; y++) {
    let sum = 0
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 3
      sum += 0.299 * buf[i] + 0.587 * buf[i + 1] + 0.114 * buf[i + 2]
    }
    raw[y] = sum / W
  }
  return cutoffFromRows(raw, H, nyquist, debug)
}

// Detección de corte por DETECCIÓN DE BORDE + nitidez. El corte de un códec es un
// "acantilado": la energía cae abruptamente al suelo de ruido. Distinguimos ese
// acantilado de la caída natural y gradual de la música (que NO es un corte) exigiendo
// que (a) por encima del borde haya prácticamente silencio y (b) la caída sea brusca.
export function cutoffFromRows(raw, H, nyquist, debug = false) {
  const sm = new Float32Array(H)
  const k = 2
  for (let y = 0; y < H; y++) {
    let s = 0, n = 0
    for (let j = -k; j <= k; j++) { const yy = y + j; if (yy >= 0 && yy < H) { s += raw[yy]; n++ } }
    sm[y] = s / n
  }
  const sorted = Array.from(sm).sort((a, b) => a - b)
  const floor = sorted[Math.floor(sorted.length * 0.05)]
  const max = sorted[sorted.length - 1]
  const range = Math.max(1, max - floor)

  const w = 5
  // Banda de transición a saltar al medir el silencio "lejos" por encima del borde
  const bandRows = Math.max(6, Math.round((700 * H) / nyquist))
  // Buscar el borde solo en frecuencias plausibles de corte (>= 3.5 kHz)
  const yMax = Math.min(H - 1 - w, Math.floor(H * (1 - 3500 / nyquist)))
  const mean = (a, b) => { let s = 0, n = 0; for (let y = Math.max(0, a); y <= Math.min(H - 1, b); y++) { s += sm[y]; n++ } return n ? s / n : floor }
  let bestY = -1, bestE = -Infinity, bestBelow = 0, bestFar = 0
  for (let y = w; y <= yMax; y++) {
    const below = mean(y + 1, y + w)
    const above = mean(y - w, y - 1)
    const e = below - above
    if (e > bestE) {
      bestE = e; bestY = y; bestBelow = below
      bestFar = mean(y - bandRows - w, y - bandRows) // silencio lejos, pasada la transición
    }
  }

  // Debe existir una región realmente oscura (silencio) para que haya un corte:
  // un espectro uniformemente brillante (p.ej. ruido blanco completo) NO tiene corte.
  const hasDarkRegion = range >= max * 0.15
  const aboveIsSilent = bestFar <= floor + range * 0.18
  const belowHasContent = bestBelow >= floor + range * 0.15
  const isSharp = bestE >= Math.max(8, (bestBelow - floor) * 0.45)
  const isCutoff = bestY > 0 && hasDarkRegion && aboveIsSilent && belowHasContent && isSharp
  const cutoffRow = isCutoff ? bestY : 0

  if (debug) {
    const f = (r) => ((nyquist * (H - 1 - r)) / (H - 1) / 1000).toFixed(1)
    console.log(`   [dbg bestY=${f(bestY)}k E=${bestE.toFixed(1)} below=${bestBelow.toFixed(1)} far=${bestFar.toFixed(1)} floor=${floor.toFixed(1)} range=${range.toFixed(1)} silent=${aboveIsSilent} content=${belowHasContent} sharp=${isSharp}]`)
  }
  return (nyquist * (H - 1 - cutoffRow)) / (H - 1)
}

const sr = 44100
const nyquist = sr / 2
// Cortes abruptos realistas vía remuestreo: bajar a 2*fc Hz y volver a 44.1k
// limita el contenido a fc con una pendiente pronunciada, como un códec real.
const band = (fc) => `aresample=${fc * 2},aresample=${sr}`
const N = (c) => `anoisesrc=color=${c}:r=${sr}:d=4`
// Casos realistas: el ruido rosa aproxima el espectro de la música (más energía en
// graves). El blanco completo se incluye como prueba de "genuino" (sin corte).
const cases = [
  { name: 'p-full.flac', args: ['-f', 'lavfi', '-i', N('pink'), '-ac', '1'], expect: 22050, label: 'rosa completo (genuino)' },
  { name: 'w-full.flac', args: ['-f', 'lavfi', '-i', N('white'), '-ac', '1'], expect: 22050, label: 'blanco completo (genuino)' },
  { name: 'p8k.flac', args: ['-f', 'lavfi', '-i', N('pink'), '-af', band(8000), '-ac', '1'], expect: 8000, label: 'rosa corte 8 kHz' },
  { name: 'p14k.flac', args: ['-f', 'lavfi', '-i', N('pink'), '-af', band(14000), '-ac', '1'], expect: 14000, label: 'rosa corte 14 kHz (flac falso)' },
  { name: 'p16k.mp3', args: ['-f', 'lavfi', '-i', N('pink'), '-af', band(16000), '-b:a', '320k', '-ac', '1'], expect: 16000, label: 'rosa corte 16 kHz @ "320k" (falso)' },
]

console.log('ffmpeg:', FFMPEG, '\n')
let ok = 0
for (const c of cases) {
  const file = gen(c.name, c.args)
  const buf = spectroRaw(file)
  const detected = cutoff(buf, nyquist, true)
  const errHz = Math.abs(detected - c.expect)
  const pass = errHz < 2500 // tolerancia 2.5 kHz (el contenido agudo tenue hace el corte aproximado)
  if (pass) ok++
  console.log(`${pass ? 'OK ' : 'XX '} ${c.label.padEnd(28)} esperado ~${(c.expect/1000).toFixed(1)}k · detectado ${(detected/1000).toFixed(1)}k (err ${(errHz/1000).toFixed(1)}k)`)
}
console.log(`\nResultado: ${ok}/${cases.length}`)
process.exit(ok === cases.length ? 0 : 1)
