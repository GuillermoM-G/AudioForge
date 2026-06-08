// Verifica que la normalización PRESERVA la profundidad de bits en formatos sin
// pérdida (WAV/AIFF/FLAC). Antes re-codificaba siempre a 16-bit.
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import os from 'node:os'
import { mkdirSync } from 'node:fs'
import { getFfmpegPath, getFfprobePath } from '../electron/ffmpeg-paths.js'
import { probeMedia, buildNormalizeArgs } from '../electron/converter.js'

const FF = getFfmpegPath(), FP = getFfprobePath()
const tmp = join(os.tmpdir(), 'af-bitdepthtest'); mkdirSync(tmp, { recursive: true })
const ff = (...a) => spawnSync(FF, ['-y', ...a], { maxBuffer: 1 << 26 })

let pass = 0, total = 0
const ok = (name, c, extra = '') => { total++; if (c) pass++; console.log(`${c ? 'PASS' : 'FAIL'} — ${name} ${extra}`) }

// Genera un máster 24-bit en cada formato lossless, normaliza, y comprueba el bit depth resultante.
const cases = [
  { ext: 'wav', codec: 'pcm_s24le' },
  { ext: 'aiff', codec: 'pcm_s24be' },
  { ext: 'flac', codec: 'flac', sfmt: 's32' },
]

for (const c of cases) {
  const src = join(tmp, `src.${c.ext}`)
  const a = ['-f', 'lavfi', '-i', 'anoisesrc=color=pink:r=48000:d=4', '-af', 'volume=-18dB', '-ac', '2', '-c:a', c.codec]
  if (c.sfmt) a.push('-sample_fmt', c.sfmt)
  ff(...a, src)
  const psrc = await probeMedia(FP, src)

  // Normaliza preservando bit depth (manual +6dB)
  const out = join(tmp, `out.${c.ext}`)
  const { args } = buildNormalizeArgs({ input: src, output: out, ext: c.ext, method: 'manual', gainDb: 6, peakDb: psrc.bitDepth ? -18 : -18, bitDepth: psrc.bitDepth })
  ff(...args)
  const pout = await probeMedia(FP, out)

  ok(`${c.ext.toUpperCase()} 24-bit preservado`, psrc.bitDepth >= 24 && pout.bitDepth >= 24, `(src=${psrc.bitDepth} → out=${pout.bitDepth} bits)`)
}

// Control negativo: sin pasar bitDepth, WAV cae a 16-bit (comportamiento por defecto).
const src16 = join(tmp, 'src24.wav')
ff('-f', 'lavfi', '-i', 'anoisesrc=color=pink:r=48000:d=3', '-c:a', 'pcm_s24le', '-ac', '2', src16)
const out16 = join(tmp, 'out16.wav')
const { args: a16 } = buildNormalizeArgs({ input: src16, output: out16, ext: 'wav', method: 'manual', gainDb: 3, peakDb: -18 /* sin bitDepth */ })
ff(...a16)
const p16 = await probeMedia(FP, out16)
ok('Sin bitDepth → WAV por defecto 16-bit', p16.bitDepth === 16, `(out=${p16.bitDepth} bits)`)

console.log(`\n=== ${pass}/${total} OK ===`)
process.exit(pass === total ? 0 : 1)
