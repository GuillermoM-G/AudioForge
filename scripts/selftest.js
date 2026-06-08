// Prueba de humo del motor: genera un tono, lo prueba y lo convierte a varios formatos.
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import os from 'node:os'
import { existsSync, statSync, mkdirSync } from 'node:fs'
import { getFfmpegPath, getFfprobePath } from '../electron/ffmpeg-paths.js'
import { probeMedia, buildArgs, convertFile } from '../electron/converter.js'

const FFMPEG = getFfmpegPath()
const FFPROBE = getFfprobePath()
const tmp = join(os.tmpdir(), 'af-selftest')
mkdirSync(tmp, { recursive: true })

const src = join(tmp, 'tone.wav')
console.log('ffmpeg:', FFMPEG)
console.log('ffprobe:', FFPROBE)

// Generar un tono de 3s con metadata
spawnSync(FFMPEG, ['-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3', '-metadata', 'title=Tono', '-metadata', 'artist=AudioForge', src])
console.log('Origen creado:', existsSync(src), statSync(src).size, 'bytes')

const info = await probeMedia(FFPROBE, src)
console.log('Probe:', { duration: info.duration, sampleRate: info.sampleRate, channels: info.channels, codec: info.codec, tags: info.tags })

const cases = [
  { format: 'mp3', bitrateMode: 'cbr', bitrate: 320, sampleRate: 'original', channels: 'original', keepCover: true },
  { format: 'mp3', bitrateMode: 'vbr', quality: 'high', sampleRate: 44100, channels: 'mono' },
  { format: 'flac', bitDepth: '16', sampleRate: 'original', channels: 'stereo' },
  { format: 'aac', bitrateMode: 'cbr', bitrate: 256 },
  { format: 'm4a', bitrateMode: 'cbr', bitrate: 192 },
  { format: 'ogg', bitrateMode: 'vbr', quality: 'medium' },
  { format: 'wav', bitDepth: '24' },
  { format: 'aiff', bitDepth: '16' },
  { format: 'mp3', bitrateMode: 'cbr', bitrate: 128, normalize: true, metadata: { artist: 'Editado' } },
]

let pass = 0
for (let i = 0; i < cases.length; i++) {
  const options = cases[i]
  const out = join(tmp, `out_${i}_${options.format}_${options.bitrateMode || 'll'}${options.normalize ? '_norm' : ''}.${options.format}`)
  const args = buildArgs({ input: src, output: out, options, probe: { hasCover: false } })
  try {
    await convertFile({ ffmpegPath: FFMPEG, args, durationSec: info.duration, onProgress: () => {} })
    const ok = existsSync(out) && statSync(out).size > 0
    console.log(`${ok ? 'OK ' : 'XX '} ${options.format.padEnd(4)} ${(options.bitrateMode || 'lossless').padEnd(8)} -> ${statSync(out).size} bytes`)
    if (ok) pass++
  } catch (e) {
    console.log(`XX ${options.format} FALLÓ: ${e.message}`)
  }
}
console.log(`\nResultado: ${pass}/${cases.length} conversiones correctas`)
process.exit(pass === cases.length ? 0 : 1)
