// Copia los binarios de ffmpeg/ffprobe desde node_modules a resources/bin
// para que electron-builder los empaquete como extraResources.
import { mkdirSync, copyFileSync, existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const __dirname = dirname(fileURLToPath(import.meta.url))
const root = resolve(__dirname, '..')
const outDir = join(root, 'resources', 'bin')

mkdirSync(outDir, { recursive: true })

function resolveFfmpeg() {
  // ffmpeg-static exporta la ruta directa al ejecutable
  const p = require('ffmpeg-static')
  return typeof p === 'string' ? p : p?.default
}

function resolveFfprobe() {
  const mod = require('ffprobe-static')
  return mod?.path || mod?.default?.path
}

const targets = [
  { src: resolveFfmpeg(), dest: join(outDir, 'ffmpeg.exe') },
  { src: resolveFfprobe(), dest: join(outDir, 'ffprobe.exe') },
]

for (const { src, dest } of targets) {
  if (!src || !existsSync(src)) {
    console.error(`[prepare-ffmpeg] No se encontró el binario: ${src}`)
    process.exit(1)
  }
  copyFileSync(src, dest)
  console.log(`[prepare-ffmpeg] Copiado -> ${dest}`)
}

console.log('[prepare-ffmpeg] FFmpeg listo para empaquetar.')
