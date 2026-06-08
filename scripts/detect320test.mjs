// Regresión del item #3: distinguir MP3 320 (fake) de lossless real a 44.1 kHz,
// y NO infravalorar un lossless genuino con espectro natural (música real ≈ pink).
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import os from 'node:os'
import { readFileSync, mkdirSync } from 'node:fs'
import { getFfmpegPath, getFfprobePath } from '../electron/ffmpeg-paths.js'
import { probeMedia } from '../electron/converter.js'
import { computeSpectrum, buildVerdict } from '../electron/quality-core.js'

const FF = getFfmpegPath(), FP = getFfprobePath()
const tmp = join(os.tmpdir(), 'af-detect320'); mkdirSync(tmp, { recursive: true })
const W = 1024, H = 320
const ff = (...a) => spawnSync(FF, ['-y', ...a], { maxBuffer: 1 << 26 })
const LAVFI = `aformat=channel_layouts=mono,showspectrumpic=s=${W}x${H}:mode=combined:color=intensity:scale=log:fscale=lin:legend=0:gain=1.1`

function rows(file) {
  const raw = join(tmp, 'f.rgb')
  ff('-i', file, '-lavfi', LAVFI, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-frames:v', '1', raw)
  const buf = readFileSync(raw)
  const r = new Float32Array(H)
  for (let y = 0; y < H; y++) { let s = 0; for (let x = 0; x < W; x++) { const i = (y * W + x) * 3; s += 0.299 * buf[i] + 0.587 * buf[i + 1] + 0.114 * buf[i + 2] } r[y] = s / W }
  return r
}
async function analyze(file, ext) {
  const probe = await probeMedia(FP, file)
  const sp = computeSpectrum(rows(file), H, (probe.sampleRate || 44100) / 2)
  return buildVerdict({ ext, probe, astats: null, spectrum: sp })
}

function check(name, r, exp) {
  const parts = Object.keys(exp).map((k) => {
    const e = exp[k], v = r[k]
    const pass = Array.isArray(e) ? e.includes(v) : v === e
    return `${pass ? '✓' : '✗'} ${k}=${v}${pass ? '' : ` (esp ${JSON.stringify(e)})`}`
  })
  const ok = parts.every((s) => s.startsWith('✓'))
  console.log(`${ok ? 'PASS' : 'FAIL'} — ${name}\n   ${parts.join('  ')}`)
  return ok
}

// Másters
const mPink = join(tmp, 'mpink.wav'); ff('-f', 'lavfi', '-i', 'anoisesrc=color=pink:r=44100:d=8', '-ac', '2', mPink)
const mWhite = join(tmp, 'mwhite.wav'); ff('-f', 'lavfi', '-i', 'anoisesrc=color=white:r=44100:d=8', '-ac', '2', mWhite)
// MP3 320 (de máster pink, como música real) -> WAV
const mp3 = join(tmp, 'p320.mp3'); ff('-i', mPink, '-b:a', '320k', '-ac', '2', mp3)
const mp3wav = join(tmp, 'p320.wav'); ff('-i', mp3, '-c:a', 'pcm_s16le', mp3wav)
// Lossless band-limitado (máster real con roll-off a 20k)
const lp20 = join(tmp, 'lp20.wav'); ff('-i', mWhite, '-af', 'lowpass=f=20000', '-c:a', 'pcm_s16le', lp20)

let pass = 0, total = 0
const T = async (name, file, ext, exp) => { total++; if (check(name, await analyze(file, ext), exp)) pass++ }

// MP3 320 -> WAV: debe seguir detectándose como falso lossless.
await T('MP3 320 (pink) -> WAV = falso', mp3wav, 'wav', { isFakeUpscale: true, isTranscoded: true, qualityCode: ['regular', 'mala'] })
// Lossless genuino con espectro pink natural: NO falso, NO 'mala', sin artefactos, est=lossless.
await T('WAV pink genuino (no infravalorar)', mPink, 'wav', { isFakeUpscale: false, qualityCode: ['buena', 'excelente'], artifactsCode: 'none', estBitrateCode: 'lossless' })
// Lossless full-spectrum (white): excelente.
await T('WAV white full = excelente', mWhite, 'wav', { isFakeUpscale: false, qualityCode: 'excelente', fullSpectrum: true })
// Lossless band-limitado genuino (roll-off a 20k, sin cliff): NO falso, >= buena.
await T('WAV lowpass 20k genuino', lp20, 'wav', { isFakeUpscale: false, qualityCode: ['buena', 'excelente'] })

console.log(`\n=== ${pass}/${total} OK ===`)
process.exit(pass === total ? 0 : 1)
