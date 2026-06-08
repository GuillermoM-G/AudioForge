// Explora qué argumentos FFmpeg conservan la carátula en wav/aiff/ogg/aac.
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import os from 'node:os'
import { existsSync, mkdirSync } from 'node:fs'
import { getFfmpegPath, getFfprobePath } from '../electron/ffmpeg-paths.js'

const FFMPEG = getFfmpegPath()
const FFPROBE = getFfprobePath()
const tmp = join(os.tmpdir(), 'af-covertest2')
mkdirSync(tmp, { recursive: true })
const cover = join(process.cwd(), 'build', 'icon.png')
const src = join(tmp, 'src.mp3')
spawnSync(FFMPEG, ['-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', '-i', cover,
  '-map', '0:a', '-map', '1:v', '-c:v', 'mjpeg', '-disposition:v', 'attached_pic', '-id3v2_version', '3', src])

function hasCover(file) {
  const r = spawnSync(FFPROBE, ['-v', 'quiet', '-print_format', 'json', '-show_streams', file], { encoding: 'utf-8', maxBuffer: 1 << 24 })
  try { const d = JSON.parse(r.stdout); return (d.streams || []).some((s) => s.codec_type === 'video') } catch { return false }
}

function run(label, file, args) {
  const r = spawnSync(FFMPEG, ['-y', '-i', src, ...args, file], { encoding: 'utf-8' })
  const ok = r.status === 0 && existsSync(file)
  const cov = ok && hasCover(file)
  const err = r.status !== 0 ? (r.stderr || '').split('\n').filter(Boolean).slice(-1)[0] : ''
  console.log(`${label.padEnd(42)} ok:${ok ? 'sí' : 'NO'} carátula:${cov ? 'SÍ' : 'no'} ${err}`)
}

const mapCover = ['-map', '0:a', '-map', '0:v:0?', '-c:v', 'copy', '-disposition:v:0', 'attached_pic']

console.log('WAV:')
run('wav + map copy + write_id3v2', join(tmp, 'a.wav'), [...mapCover, '-c:a', 'pcm_s16le', '-write_id3v2', '1'])
run('wav + map mjpeg + write_id3v2', join(tmp, 'b.wav'), ['-map', '0:a', '-map', '0:v:0?', '-c:v', 'mjpeg', '-disposition:v:0', 'attached_pic', '-c:a', 'pcm_s16le', '-write_id3v2', '1'])
run('wav solo write_id3v2 (auto)', join(tmp, 'c.wav'), ['-map', '0', '-c:a', 'pcm_s16le', '-c:v', 'copy', '-write_id3v2', '1'])

console.log('AIFF:')
run('aiff + map copy + write_id3v2', join(tmp, 'a.aiff'), [...mapCover, '-c:a', 'pcm_s16be', '-write_id3v2', '1'])
run('aiff + map mjpeg', join(tmp, 'b.aiff'), ['-map', '0:a', '-map', '0:v:0?', '-c:v', 'mjpeg', '-disposition:v:0', 'attached_pic', '-c:a', 'pcm_s16be'])

console.log('OGG:')
run('ogg + map copy', join(tmp, 'a.ogg'), [...mapCover, '-c:a', 'libvorbis'])
run('ogg + map theora', join(tmp, 'b.ogg'), ['-map', '0:a', '-map', '0:v:0?', '-c:a', 'libvorbis', '-c:v', 'copy', '-disposition:v:0', 'attached_pic'])

console.log('AAC (adts):')
run('aac + map copy', join(tmp, 'a.aac'), [...mapCover, '-c:a', 'aac'])
