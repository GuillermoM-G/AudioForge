// Resuelve las rutas a ffmpeg.exe y ffprobe.exe tanto en desarrollo
// (node_modules) como en la app empaquetada (resources/bin).
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import process from 'node:process'

const require = createRequire(import.meta.url)

function fromResources(name) {
  // En producción, electron-builder coloca los binarios en resources/bin
  return join(process.resourcesPath || '', 'bin', name)
}

function devFfmpeg() {
  try {
    const p = require('ffmpeg-static')
    return typeof p === 'string' ? p : p?.default
  } catch {
    return null
  }
}

function devFfprobe() {
  try {
    const mod = require('ffprobe-static')
    return mod?.path || mod?.default?.path
  } catch {
    return null
  }
}

export function getFfmpegPath() {
  const packaged = fromResources('ffmpeg.exe')
  if (existsSync(packaged)) return packaged
  return devFfmpeg()
}

export function getFfprobePath() {
  const packaged = fromResources('ffprobe.exe')
  if (existsSync(packaged)) return packaged
  return devFfprobe()
}
