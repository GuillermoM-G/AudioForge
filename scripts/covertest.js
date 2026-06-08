// Prueba si la carátula se conserva al convertir.
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import os from 'node:os'
import { existsSync, mkdirSync } from 'node:fs'
import { getFfmpegPath, getFfprobePath } from '../electron/ffmpeg-paths.js'
import { probeMedia, buildArgs } from '../electron/converter.js'

const FFMPEG = getFfmpegPath()
const FFPROBE = getFfprobePath()
const tmp = join(os.tmpdir(), 'af-covertest')
mkdirSync(tmp, { recursive: true })

const cover = join(process.cwd(), 'build', 'icon.png')
const src = join(tmp, 'with-cover.mp3')
// Crear MP3 con carátula embebida
spawnSync(FFMPEG, ['-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', '-i', cover,
  '-map', '0:a', '-map', '1:v', '-c:v', 'mjpeg', '-disposition:v', 'attached_pic',
  '-metadata', 'title=ConCaratula', '-id3v2_version', '3', src])

function hasCover(file) {
  const r = spawnSync(FFPROBE, ['-v', 'quiet', '-print_format', 'json', '-show_streams', file], { encoding: 'utf-8', maxBuffer: 1 << 24 })
  try {
    const d = JSON.parse(r.stdout)
    return (d.streams || []).some((s) => s.codec_type === 'video')
  } catch { return false }
}

console.log('Origen con carátula:', existsSync(src), '-> video stream:', hasCover(src))
const info = await probeMedia(FFPROBE, src)
console.log('probe hasCover:', info.hasCover)

const cases = ['mp3', 'flac', 'm4a', 'ogg', 'aac', 'wav']
for (const format of cases) {
  const out = join(tmp, `out.${format}`)
  const args = buildArgs({ input: src, output: out, options: { format, bitrateMode: 'cbr', bitrate: 192, keepCover: true }, probe: { hasCover: info.hasCover } })
  const r = spawnSync(FFMPEG, args, { encoding: 'utf-8' })
  const ok = existsSync(out)
  const cov = ok && hasCover(out)
  console.log(`${format.padEnd(5)} convertido:${ok ? 'sí' : 'NO'} carátula:${cov ? 'SÍ' : 'no'}  ${r.status !== 0 ? '(err ' + (r.stderr || '').split('\n').filter(Boolean).slice(-1)[0] + ')' : ''}`)
}
