// Verifica el MOTOR DE NORMALIZACIÓN PROFESIONAL:
//  1) Detección de fake hi-res (AIFF 192k de un MP3 320).
//  2) LUFS de 2 pasadas LINEAL: alcanza el objetivo, true-peak seguro y PRESERVA la
//     dinámica (la cresta apenas cambia → normalización transparente, sin aplastar).
//  3) Peak: ganancia pura al true-peak objetivo, sin tocar dinámica.
//  4) Manual con ganancia agresiva: el limitador true-peak protege la salida.
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import os from 'node:os'
import { readFileSync, existsSync, mkdirSync } from 'node:fs'
import { getFfmpegPath, getFfprobePath } from '../electron/ffmpeg-paths.js'
import { probeMedia, buildNormalizeArgs, resolveNormSpec } from '../electron/converter.js'
import { computeSpectrum, buildVerdict } from '../electron/quality-core.js'

const FF = getFfmpegPath(), FP = getFfprobePath()
const tmp = join(os.tmpdir(), 'af-normtest'); mkdirSync(tmp, { recursive: true })
const W = 1024, H = 320
const ff = (...a) => spawnSync(FF, ['-y', ...a], { maxBuffer: 1 << 26 })

function spectrum(file, nyquist) {
  const raw = join(tmp, 'f.rgb')
  ff('-i', file, '-lavfi', `aformat=channel_layouts=mono,showspectrumpic=s=${W}x${H}:mode=combined:color=intensity:scale=log:fscale=lin:legend=0:gain=1.1`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-frames:v', '1', raw)
  const buf = readFileSync(raw)
  const rows = new Float32Array(H)
  for (let y = 0; y < H; y++) { let s = 0; for (let x = 0; x < W; x++) { const i = (y * W + x) * 3; s += 0.299 * buf[i] + 0.587 * buf[i + 1] + 0.114 * buf[i + 2] } rows[y] = s / W }
  return computeSpectrum(rows, H, nyquist)
}
// Medición loudnorm (igual que la 1ª pasada de measureLoudnormStats) — inline porque
// analyzer.js importa 'electron' y no se puede cargar en node puro.
function stats(file) {
  const r = spawnSync(FF, ['-i', file, '-af', 'loudnorm=I=-14:TP=-1:LRA=11:print_format=json', '-f', 'null', '-'], { encoding: 'utf-8', maxBuffer: 1 << 24 })
  const m = (r.stderr || '').match(/\{[\s\S]*?\}/)
  const j = m ? JSON.parse(m[0]) : {}
  return { input_i: parseFloat(j.input_i), input_tp: parseFloat(j.input_tp), input_lra: parseFloat(j.input_lra), input_thresh: parseFloat(j.input_thresh), target_offset: parseFloat(j.target_offset) }
}
function loud(file) {
  const r = spawnSync(FF, ['-i', file, '-af', 'loudnorm=print_format=json', '-f', 'null', '-'], { encoding: 'utf-8', maxBuffer: 1 << 24 })
  const m = (r.stderr || '').match(/\{[\s\S]*?\}/)
  const j = m ? JSON.parse(m[0]) : {}
  return { lufs: parseFloat(j.input_i), tp: parseFloat(j.input_tp) }
}
// Cresta (pico - RMS) vía astats → mide cuánta dinámica conserva la normalización.
function crest(file) {
  const r = spawnSync(FF, ['-i', file, '-af', 'astats=metadata=1:measure_perchannel=none', '-f', 'null', '-'], { encoding: 'utf-8', maxBuffer: 1 << 24 })
  const pk = parseFloat((r.stderr.match(/Peak level dB:\s*(-?[\d.]+)/) || [])[1])
  const rms = parseFloat((r.stderr.match(/RMS level dB:\s*(-?[\d.]+)/) || [])[1])
  return pk - rms
}

let pass = 0, total = 0
const ok = (name, cond, extra = '') => { total++; if (cond) pass++; console.log(`${cond ? 'PASS' : 'FAIL'} — ${name} ${extra}`) }

// === Test 1: AIFF 192k falso (de MP3 320) ===
ff('-f', 'lavfi', '-i', 'anoisesrc=color=white:r=44100:d=8', '-af', 'aresample=40000,aresample=44100', '-b:a', '320k', join(tmp, 's.mp3'))
ff('-i', join(tmp, 's.mp3'), '-ar', '192000', '-c:a', 'pcm_s24be', join(tmp, 'hi.aiff'))
const probe1 = await probeMedia(FP, join(tmp, 'hi.aiff'))
const v1 = buildVerdict({ ext: 'aiff', probe: probe1, astats: null, spectrum: spectrum(join(tmp, 'hi.aiff'), (probe1.sampleRate || 44100) / 2) })
ok('AIFF 192k hi-res falso', v1.isFakeUpscale === true && (v1.qualityCode === 'regular' || v1.qualityCode === 'mala'), `(quality=${v1.qualityCode} fake=${v1.isFakeUpscale} ceil=${v1.cutoffK.toFixed(1)}k SRk=${v1.sampleRateK})`)

// === Material de prueba: música sintética con dinámica (pink con envolvente) bajo de nivel ===
ff('-f', 'lavfi', '-i', 'anoisesrc=color=pink:r=44100:d=8', '-af', 'tremolo=f=2:d=0.7,volume=-20dB', join(tmp, 'quiet.wav'))
const before = loud(join(tmp, 'quiet.wav'))
const crestBefore = crest(join(tmp, 'quiet.wav'))

// === Test 2: balanced (push=false) sobre material peaky — tope al headroom, sin aplastar ===
// No empuja por encima del techo: preserva la dinámica (cresta intacta), nunca clippea
// y AVISA (targetMissed) si no llegó al loudness objetivo.
const out = join(tmp, 'q_lufs.wav')
const measured = stats(join(tmp, 'quiet.wav'))
const r2 = buildNormalizeArgs({ input: join(tmp, 'quiet.wav'), output: out, ext: 'wav', method: 'lufs', targetLufs: -14, ceilingDb: -1, measured, upwardOnly: true, push: false })
ff(...r2.args)
const after = loud(out)
const crestLufs = crest(out)
ok('balanced NUNCA clippea', existsSync(out) && after.tp <= -0.5, `(true peak ${after.tp?.toFixed(2)} dBTP, ganancia≈${r2.gainApplied})`)
ok('balanced NO aplasta (cresta intacta) y avisa si no llega', Math.abs(crestLufs - crestBefore) <= 1.5 && (r2.targetMissed === true || Math.abs(after.lufs - (-14)) < 1.5), `(cresta ${crestBefore.toFixed(1)}→${crestLufs.toFixed(1)}, ${after.lufs?.toFixed(1)} LUFS, targetMissed=${r2.targetMissed})`)

// === Test 2b: con HEADROOM (objetivo -20) alcanza el loudness y preserva la dinámica ===
const outT = join(tmp, 'q_lufs20.wav')
const rT = buildNormalizeArgs({ input: join(tmp, 'quiet.wav'), output: outT, ext: 'wav', method: 'lufs', targetLufs: -20, ceilingDb: -1, measured, upwardOnly: true, push: false })
ff(...rT.args)
const afterT = loud(outT)
const crestAfter = crest(outT)
ok('balanced alcanza -20 con headroom', existsSync(outT) && Math.abs(afterT.lufs - (-20)) < 1.5, `(→ ${afterT.lufs?.toFixed(1)} LUFS, tp ${afterT.tp?.toFixed(2)})`)
ok('balanced preserva dinámica (cresta ±1.5 dB)', Math.abs(crestAfter - crestBefore) <= 1.5, `(cresta ${crestBefore.toFixed(1)} → ${crestAfter.toFixed(1)} dB)`)

// === Test 2c: NO BAJAR temas que ya suenan fuerte (upwardOnly) ===
// Un tema fuerte (-8 LUFS) con balanced (objetivo -14) NO debe bajarse: ganancia ≈ 0.
ff('-f', 'lavfi', '-i', 'anoisesrc=color=pink:r=44100:d=6', '-af', 'tremolo=f=2:d=0.6,volume=-2dB,alimiter=limit=0.5', join(tmp, 'loudtrk.wav'))
const mLoud = stats(join(tmp, 'loudtrk.wav'))
const loudBefore = loud(join(tmp, 'loudtrk.wav'))
const rL = buildNormalizeArgs({ input: join(tmp, 'loudtrk.wav'), output: join(tmp, 'loudtrk_out.wav'), ext: 'wav', method: 'lufs', targetLufs: -14, ceilingDb: -1, measured: mLoud, upwardOnly: true, push: false })
ff(...rL.args)
const loudAfter = loud(join(tmp, 'loudtrk_out.wav'))
ok('NO baja un tema que ya suena fuerte', Math.abs(rL.gainApplied) < 0.6 && loudAfter.lufs >= loudBefore.lufs - 0.8, `(${loudBefore.lufs?.toFixed(1)} → ${loudAfter.lufs?.toFixed(1)} LUFS, ganancia=${rL.gainApplied})`)

// === Test 3: Peak — lleva el pico al objetivo (-1 dBFS) ===
const out3 = join(tmp, 'q_peak.wav')
const r3 = buildNormalizeArgs({ input: join(tmp, 'quiet.wav'), output: out3, ext: 'wav', method: 'peak', targetPeak: -1, peakDb: before.tp })
ff(...r3.args)
const after3 = loud(out3)
ok('Peak normaliza a ~ -1 dBTP', existsSync(out3) && Math.abs(after3.tp - (-1)) < 1.0, `(true peak ${after3.tp?.toFixed(2)} dBTP)`)

// === Test 4: MANUAL = OBJETIVO de pico (no ganancia relativa) ===
// Pedir -2 dBFS sobre un archivo bajo (~ -23 dBTP) debe SUBIR ~+21 dB y dejar el pico
// en ~ -2 (el valor manual es el objetivo final, no un incremento).
const out4 = join(tmp, 'q_target.wav')
const r4 = buildNormalizeArgs({ input: join(tmp, 'quiet.wav'), output: out4, ext: 'wav', method: 'peak', targetPeak: -2, peakDb: before.tp, ceilingDb: -1 })
ff(...r4.args)
const after4 = loud(out4)
ok('Manual = objetivo de pico (-2 dBFS)', existsSync(out4) && Math.abs(after4.tp - (-2)) < 1.2 && r4.gainApplied > 5, `(ganancia≈${r4.gainApplied} → pico ${after4.tp?.toFixed(2)} dBTP)`)

// === Test 6: resolveNormSpec mapea los presets correctamente ===
const sp = (mode, extra = {}) => resolveNormSpec({ normMode: mode, normCeiling: -1, ...extra })
const presetsOk =
  sp('transparent').method === 'peak' && sp('transparent').push === false && sp('transparent').upwardOnly === true &&
  sp('balanced').method === 'lufs' && sp('balanced').targetLufs === -14 && sp('balanced').push === false &&
  sp('dj').method === 'lufs' && sp('dj').compress === false && sp('dj').push === true &&
  sp('safe').method === 'peak' && sp('safe').ceilingDb === -2 &&
  sp('advanced', { advTarget: 'peak', normPeak: -3 }).targetPeak === -3 && sp('advanced').upwardOnly === false &&
  sp('advanced', { advTarget: 'lufs', normLufs: -12 }).method === 'lufs'
ok('resolveNormSpec mapea presets', presetsOk, `(dj.push=${sp('dj').push} dj.compress=${sp('dj').compress} balanced.push=${sp('balanced').push})`)

// === Test 5: DJ (push, sin compresor) — más fuerte que balanced, sin clip, con limitador ===
const out5 = join(tmp, 'q_dj.wav')
const r5 = buildNormalizeArgs({ input: join(tmp, 'quiet.wav'), output: out5, ext: 'wav', method: 'lufs', targetLufs: -10, ceilingDb: -1, measured, compress: false, push: true, upwardOnly: true, clipProtect: true })
ff(...r5.args)
const after5 = loud(out5)
ok('DJ más fuerte que balanced y sin clip', existsSync(out5) && after5.tp <= -0.3 && after5.lufs > after.lufs && r5.filter.includes('alimiter'), `(DJ ${after5.lufs?.toFixed(1)} vs balanced ${after.lufs?.toFixed(1)} LUFS, tp ${after5.tp?.toFixed(2)})`)

// === Test 7: headroom de códec en LOSSY (mp3) → la salida NO clippea ===
// Material casi a tope convertido a mp3 y normalizado a pico -1: con el headroom de
// 1 dB el true-peak final debe quedar por debajo de 0 (sin clipping del códec).
const loudSrc = join(tmp, 'loud.mp3')
ff('-f', 'lavfi', '-i', 'anoisesrc=color=pink:d=5', '-af', 'volume=-0.5dB', '-b:a', '320k', loudSrc)
const lb = loud(loudSrc)
const out7 = join(tmp, 'loud_norm.mp3')
const r7 = buildNormalizeArgs({ input: loudSrc, output: out7, ext: 'mp3', method: 'peak', targetPeak: -1, peakDb: lb.tp, ceilingDb: -1, bitrate: 320 })
ff(...r7.args)
const after7 = loud(out7)
ok('LOSSY (mp3) con headroom: salida sin clipping', existsSync(out7) && after7.tp < 0, `(true peak ${after7.tp?.toFixed(2)} dBTP, debe ser < 0)`)

// === Test 8: manual avanzado con ataque/release inválidos NO debe romper ===
// (campos vacíos del usuario → resolveNormSpec/peakLimiter los acotan a rango válido)
const specBad = resolveNormSpec({ normMode: 'advanced', advTarget: 'peak', normPeak: -1, normCeiling: -1, normCompress: true, normAttack: '', normRelease: 0 })
const out8 = join(tmp, 'q_adv.wav')
const r8 = buildNormalizeArgs({ input: join(tmp, 'quiet.wav'), output: out8, ext: 'wav', method: specBad.method, targetPeak: specBad.targetPeak, peakDb: before.tp, ceilingDb: specBad.ceilingDb, compress: specBad.compress, clipProtect: true, attack: specBad.attack, release: specBad.release })
const res8 = ff(...r8.args)
ok('Manual avanzado con ataque/release vacíos NO rompe', existsSync(out8) && res8.status === 0 && specBad.attack >= 0.1 && specBad.release >= 1, `(attack=${specBad.attack} release=${specBad.release} exit=${res8.status})`)

console.log(`\n=== ${pass}/${total} OK ===`)
process.exit(pass === total ? 0 : 1)
