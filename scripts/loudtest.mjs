// Regresión de la optimización de loudness: el análisis usa ebur128 (rápido) en
// lugar de loudnorm. Verifica que ebur128 produce el mismo LUFS integrado (I) y
// true peak (TP) que loudnorm (dentro de tolerancia) y que es más rápido.
// Replica el parseo de runLoudness (analyzer.js) — que no se puede importar fuera
// de Electron por la dependencia de nativeImage.
import { spawn, spawnSync } from 'node:child_process'
import { join } from 'node:path'
import os from 'node:os'
import { mkdirSync } from 'node:fs'
import { getFfmpegPath } from '../electron/ffmpeg-paths.js'

const FF = getFfmpegPath()
const tmp = join(os.tmpdir(), 'af-loudtest'); mkdirSync(tmp, { recursive: true })
const master = join(tmp, 'master.flac')
// Volumen moderado para tener LUFS y true-peak no triviales.
spawnSync(FF, ['-y', '-f', 'lavfi', '-i', 'anoisesrc=color=pink:r=44100:d=60', '-af', 'volume=-12dB', '-ac', '2', master], { maxBuffer: 1 << 26 })

const run = (args) => new Promise((r) => { const p = spawn(FF, args); let e = ''; p.stderr.on('data', (d) => { e += d }); p.on('close', () => r(e)) })

// loudnorm (método antiguo)
function parseLoudnorm(err) {
  const m = err.match(/\{[^{}]*"input_i"[\s\S]*?\}/)
  if (!m) return null
  try { const j = JSON.parse(m[0]); return { inputI: parseFloat(j.input_i), inputTp: parseFloat(j.input_tp) } } catch { return null }
}
// ebur128 (método nuevo — mismo parseo que analyzer.js runLoudness)
function parseEbur128(err) {
  const si = err.lastIndexOf('Summary:')
  const sum = si >= 0 ? err.slice(si) : err
  const mI = sum.match(/Integrated loudness:[\s\S]*?I:\s*(-?[\d.]+)\s*LUFS/)
  const mTp = sum.match(/True peak:[\s\S]*?Peak:\s*(-?[\d.]+)\s*dBFS/)
  const inputI = mI ? parseFloat(mI[1]) : NaN
  const inputTp = mTp ? parseFloat(mTp[1]) : NaN
  if (!isFinite(inputI) && !isFinite(inputTp)) return null
  return { inputI, inputTp }
}

let t = performance.now()
const old = parseLoudnorm(await run(['-i', master, '-af', 'loudnorm=print_format=json', '-f', 'null', '-']))
const tOld = Math.round(performance.now() - t)
t = performance.now()
const neu = parseEbur128(await run(['-i', master, '-af', 'ebur128=peak=true', '-f', 'null', '-']))
const tNew = Math.round(performance.now() - t)

console.log(`loudnorm: I=${old?.inputI} TP=${old?.inputTp}  (${tOld} ms)`)
console.log(`ebur128 : I=${neu?.inputI} TP=${neu?.inputTp}  (${tNew} ms)`)
console.log(`speedup : ${(tOld / tNew).toFixed(2)}x`)

const close = (a, b, tol) => a != null && b != null && isFinite(a) && isFinite(b) && Math.abs(a - b) <= tol
let pass = 0, total = 0
const ok = (name, c, extra = '') => { total++; if (c) pass++; console.log(`${c ? 'PASS' : 'FAIL'} — ${name} ${extra}`) }
ok('LUFS integrado coincide (±0.6)', close(old?.inputI, neu?.inputI, 0.6), `(${old?.inputI} vs ${neu?.inputI})`)
ok('True peak coincide (±0.6)', close(old?.inputTp, neu?.inputTp, 0.6), `(${old?.inputTp} vs ${neu?.inputTp})`)
ok('ebur128 más rápido que loudnorm', tNew < tOld, `(${tNew} < ${tOld} ms)`)

console.log(`\n=== ${pass}/${total} OK ===`)
process.exit(pass === total ? 0 : 1)
