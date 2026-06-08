// Tests obligatorios del análisis de calidad (lógica pura, sin Electron).
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import os from 'node:os'
import { readFileSync, mkdirSync } from 'node:fs'
import { getFfmpegPath, getFfprobePath } from '../electron/ffmpeg-paths.js'
import { probeMedia } from '../electron/converter.js'
import { computeSpectrum, buildVerdict } from '../electron/quality-core.js'

const FF = getFfmpegPath(), FP = getFfprobePath()
const tmp = join(os.tmpdir(), 'af-qtest'); mkdirSync(tmp, { recursive: true })
const W = 1024, H = 320
const LAVFI = `aformat=channel_layouts=mono,showspectrumpic=s=${W}x${H}:mode=combined:color=intensity:scale=log:fscale=lin:legend=0:gain=1.1`

function spectrum(file, nyquist) {
  const raw = join(tmp, 'f.rgb')
  spawnSync(FF, ['-y', '-i', file, '-lavfi', LAVFI, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-frames:v', '1', raw], { maxBuffer: 1 << 26 })
  const buf = readFileSync(raw)
  const rows = new Float32Array(H)
  for (let y = 0; y < H; y++) { let s = 0; for (let x = 0; x < W; x++) { const i = (y * W + x) * 3; s += 0.299 * buf[i] + 0.587 * buf[i + 1] + 0.114 * buf[i + 2] } rows[y] = s / W }
  return computeSpectrum(rows, H, nyquist)
}
function astats(file) {
  const r = spawnSync(FF, ['-i', file, '-af', 'astats=metadata=1:measure_perchannel=none', '-f', 'null', '-'], { encoding: 'utf-8', maxBuffer: 1 << 24 })
  const err = r.stderr || ''
  const num = (re) => { const m = err.match(re); return m ? parseFloat(m[1]) : null }
  return { peakDb: num(/Peak level dB:\s*(-?[\d.]+)/), rmsDb: num(/RMS level dB:\s*(-?[\d.]+)/), flatFactor: num(/Flat factor:\s*(-?[\d.]+)/), peakCount: num(/Peak count:\s*(-?[\d.]+)/), bitDepthUsed: (err.match(/Bit depth:\s*(\d+)/) || [])[1] }
}
async function analyze(file, ext) {
  const probe = await probeMedia(FP, file)
  const sp = spectrum(file, (probe.sampleRate || 44100) / 2)
  return buildVerdict({ ext, probe, astats: astats(file), spectrum: sp })
}

const ff = (...a) => spawnSync(FF, ['-y', ...a], { maxBuffer: 1 << 26 })
const master = join(tmp, 'master.wav') // máster sin pérdida de espectro completo (ruido blanco)
ff('-f', 'lavfi', '-i', 'anoisesrc=color=white:r=44100:d=10', '-ac', '2', master)

// Construir entradas de cada test
const t1mp3 = join(tmp, 't1.mp3'); ff('-i', master, '-b:a', '320k', '-ac', '2', t1mp3)
const t1 = join(tmp, 't1_frommp3.wav'); ff('-i', t1mp3, '-c:a', 'pcm_s16le', t1)

const clip = join(tmp, 't2_clip.mp3'); ff('-i', master, '-af', 'volume=25dB', '-b:a', '320k', '-ac', '2', clip)

const t3 = join(tmp, 't3_real.wav'); ff('-i', master, '-c:a', 'pcm_s16le', t3)

const t4mp3 = join(tmp, 't4.mp3'); ff('-i', master, '-b:a', '128k', '-ac', '2', t4mp3)
const t4 = join(tmp, 't4_frommp3.flac'); ff('-i', t4mp3, t4)

function check(name, r, exp) {
  const ok = []
  for (const k of Object.keys(exp)) {
    const v = r[k]
    const e = exp[k]
    const pass = Array.isArray(e) ? e.includes(v) : v === e
    ok.push(`${pass ? '✓' : '✗'} ${k}=${v}${pass ? '' : ` (esperado ${JSON.stringify(e)})`}`)
  }
  const allPass = ok.every((s) => s.startsWith('✓'))
  console.log(`\n${allPass ? 'PASS' : 'FAIL'} — ${name}`)
  console.log('   ' + ok.join('  '))
  return allPass
}

let pass = 0, total = 0
const T = async (name, file, ext, exp) => { total++; if (check(name, await analyze(file, ext), exp)) pass++ }

await T('Test1: MP3 320 -> WAV', t1, 'wav', { qualityCode: ['regular', 'mala'], isTranscoded: true, isFakeUpscale: true })
await T('Test2: MP3 320 con clipping', clip, 'mp3', { qualityCode: ['regular', 'mala'], clipping: true })
await T('Test3: WAV real (lossless)', t3, 'wav', { qualityCode: ['buena', 'excelente'], isTranscoded: false, isFakeUpscale: false })
await T('Test4: FLAC desde MP3 128', t4, 'flac', { qualityCode: 'mala', isTranscoded: true, isFakeUpscale: true })

console.log(`\n=== ${pass}/${total} tests OK ===`)
process.exit(pass === total ? 0 : 1)
