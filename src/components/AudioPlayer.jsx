import React, { useState, useEffect, useRef, useCallback } from 'react'
import { Play, Pause, Volume2, VolumeX, RotateCcw, Loader2, Music2, Disc3, Repeat, SkipBack, SkipForward } from 'lucide-react'

function fmt(s) {
  if (!isFinite(s) || s < 0) s = 0
  const m = Math.floor(s / 60)
  const sec = Math.floor(s % 60)
  return `${m}:${String(sec).padStart(2, '0')}`
}

// Reproductor de audio integrado. Reproduce archivos LOCALES vía el protocolo
// afmedia:// (con Range/seek real). Soporta varias fuentes (original / convertido) con
// conmutación A/B SINCRONIZADA: al cambiar de pista conserva la posición y el estado
// de reproducción → permite comparar el mismo instante al vuelo.
//   - dock=true  → barra horizontal con carátula (parte inferior de cola/historial).
//   - dock=false → tarjeta vertical (modal de comparación A/B).
export default function AudioPlayer({ t, sources = [], dock = false, cover = null, onNext = null, onPrev = null, autoPlay = false }) {
  const valid = sources.filter((s) => s && s.path)
  const audioRef = useRef(null)
  const [idx, setIdx] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [cur, setCur] = useState(0)
  const [dur, setDur] = useState(0)
  const [vol, setVol] = useState(1)
  const [muted, setMuted] = useState(false)
  const [loading, setLoading] = useState(false)
  const [err, setErr] = useState(false)
  const [loop, setLoop] = useState(false)
  const seekingRef = useRef(false)
  const resumeRef = useRef(false)     // ¿estaba sonando al cambiar de fuente?
  const seekToRef = useRef(0)         // posición a restaurar tras cambiar de fuente
  const firstLoadRef = useRef(true)   // para auto-reproducir al avanzar de pista
  const onNextRef = useRef(onNext); onNextRef.current = onNext
  const loopRef = useRef(loop); loopRef.current = loop

  // Si cambia el nº de fuentes (otra selección), volver a la primera.
  useEffect(() => { setIdx(0) }, [valid.length])
  const active = valid[idx] || valid[0]
  const srcUrl = active ? window.api.mediaUrl(active.path) : null

  // Cargar/recargar el <audio> cuando cambia la fuente activa.
  useEffect(() => {
    const a = audioRef.current
    if (!a || !srcUrl) return
    setLoading(true); setErr(false)
    a.src = srcUrl
    a.load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [srcUrl])

  // Listeners del elemento <audio>.
  useEffect(() => {
    const a = audioRef.current
    if (!a) return
    const onTime = () => { if (!seekingRef.current) setCur(a.currentTime) }
    const onMeta = () => {
      setDur(a.duration || 0); setLoading(false)
      // Restaurar posición/estado tras cambiar de fuente (A/B sincronizado).
      if (seekToRef.current > 0 && a.duration) { try { a.currentTime = Math.min(seekToRef.current, a.duration - 0.05) } catch { /* ignore */ } seekToRef.current = 0 }
      if (resumeRef.current) { resumeRef.current = false; a.play().catch(() => {}) }
      // Auto-reproducir al cargar si se pidió (al pasar de pista con siguiente/anterior).
      else if (firstLoadRef.current && autoPlay) { a.play().catch(() => {}) }
      firstLoadRef.current = false
    }
    const onPlay = () => setPlaying(true)
    const onPause = () => setPlaying(false)
    // Fin de pista: con bucle, el propio elemento (loop=true) repite y NO dispara 'ended'.
    // Sin bucle, si hay lista, pasamos a la siguiente (reproducción continua).
    const onEnd = () => {
      if (onNextRef.current) { onNextRef.current(); return }
      setPlaying(false); setCur(0)
    }
    const onErr = () => { setErr(true); setLoading(false); setPlaying(false) }
    const onWaiting = () => setLoading(true)
    const onCanPlay = () => setLoading(false)
    a.addEventListener('timeupdate', onTime)
    a.addEventListener('loadedmetadata', onMeta)
    a.addEventListener('play', onPlay)
    a.addEventListener('pause', onPause)
    a.addEventListener('ended', onEnd)
    a.addEventListener('error', onErr)
    a.addEventListener('waiting', onWaiting)
    a.addEventListener('canplay', onCanPlay)
    return () => {
      a.removeEventListener('timeupdate', onTime)
      a.removeEventListener('loadedmetadata', onMeta)
      a.removeEventListener('play', onPlay)
      a.removeEventListener('pause', onPause)
      a.removeEventListener('ended', onEnd)
      a.removeEventListener('error', onErr)
      a.removeEventListener('waiting', onWaiting)
      a.removeEventListener('canplay', onCanPlay)
    }
  }, [])

  // Aplicar volumen/mute.
  useEffect(() => { const a = audioRef.current; if (a) { a.volume = vol; a.muted = muted } }, [vol, muted])
  // Bucle: el elemento repite la pista al terminar.
  useEffect(() => { const a = audioRef.current; if (a) a.loop = loop }, [loop])

  const toggle = useCallback(() => {
    const a = audioRef.current
    if (!a) return
    if (a.paused) a.play().catch(() => setErr(true))
    else a.pause()
  }, [])

  // Seek SIN recargar la fuente (sólo mueve currentTime).
  const seek = (v) => {
    const a = audioRef.current
    if (!a || !dur) return
    setCur(v)
    try { a.currentTime = v } catch { /* ignore */ }
  }

  const switchSource = (i) => {
    if (i === idx) return
    const a = audioRef.current
    // Conservar posición y estado → comparación A/B en el mismo instante.
    seekToRef.current = a ? a.currentTime : 0
    resumeRef.current = a ? !a.paused : false
    setIdx(i)
  }

  const restart = () => { const a = audioRef.current; if (a) { a.currentTime = 0; setCur(0) } }

  if (!valid.length) return null

  const ABSwitch = valid.length > 1 ? (
    <div className="flex p-0.5 rounded-lg bg-black/[0.06] dark:bg-white/5 border border-black/5 dark:border-white/5">
      {valid.map((s, i) => (
        <button
          key={s.id || i}
          onClick={() => switchSource(i)}
          className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors ${
            i === idx ? 'text-white bg-gradient-to-br from-brand-500 to-indigo-600 shadow-sm' : 'text-slate-600 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
          }`}
        >
          {s.label}
        </button>
      ))}
    </div>
  ) : null

  const PlayBtn = (
    <button
      onClick={toggle}
      disabled={err}
      className={`shrink-0 grid place-items-center w-10 h-10 rounded-full text-white shadow transition-all ${
        err ? 'bg-slate-400 cursor-not-allowed' : 'bg-gradient-to-br from-brand-500 to-indigo-600 hover:shadow-brand-500/40 active:scale-95'
      }`}
      title={playing ? t.pause : t.play}
    >
      {loading ? <Loader2 size={17} className="animate-spin" /> : playing ? <Pause size={17} /> : <Play size={17} className="ml-0.5" />}
    </button>
  )
  const RestartBtn = (
    <button onClick={restart} title={t.restart} className="shrink-0 grid place-items-center w-8 h-8 rounded-md text-slate-500 dark:text-slate-400 hover:text-brand-500 dark:hover:text-brand-300 hover:bg-black/5 dark:hover:bg-white/5">
      <RotateCcw size={15} />
    </button>
  )
  const PrevBtn = onPrev ? (
    <button onClick={onPrev} title={t.prevTrack} className="shrink-0 grid place-items-center w-8 h-8 rounded-md text-slate-500 dark:text-slate-400 hover:text-brand-500 dark:hover:text-brand-300 hover:bg-black/5 dark:hover:bg-white/5">
      <SkipBack size={16} />
    </button>
  ) : null
  const NextBtn = onNext ? (
    <button onClick={onNext} title={t.nextTrack} className="shrink-0 grid place-items-center w-8 h-8 rounded-md text-slate-500 dark:text-slate-400 hover:text-brand-500 dark:hover:text-brand-300 hover:bg-black/5 dark:hover:bg-white/5">
      <SkipForward size={16} />
    </button>
  ) : null
  const LoopBtn = (
    <button onClick={() => setLoop((l) => !l)} title={t.loop} className={`shrink-0 grid place-items-center w-8 h-8 rounded-md transition-colors ${loop ? 'text-brand-500 dark:text-brand-300 bg-brand-500/15' : 'text-slate-500 dark:text-slate-400 hover:text-brand-500 dark:hover:text-brand-300 hover:bg-black/5 dark:hover:bg-white/5'}`}>
      <Repeat size={15} />
    </button>
  )
  const Progress = (
    <>
      <span className="shrink-0 text-[11px] tabular-nums text-slate-500 w-10 text-right">{fmt(cur)}</span>
      <input
        type="range" min={0} max={dur || 0} step={0.01} value={Math.min(cur, dur || 0)}
        onMouseDown={() => { seekingRef.current = true }}
        onMouseUp={() => { seekingRef.current = false }}
        onChange={(e) => seek(Number(e.target.value))}
        className="af-range flex-1 min-w-0"
        style={{ '--af-pct': `${dur ? (cur / dur) * 100 : 0}%` }}
      />
      <span className="shrink-0 text-[11px] tabular-nums text-slate-500 w-10">{fmt(dur)}</span>
    </>
  )
  const VolCtrl = (
    <div className="flex items-center gap-1.5 shrink-0">
      <button onClick={() => setMuted((m) => !m)} title={muted ? t.unmute : t.mute} className="grid place-items-center w-7 h-7 rounded-md text-slate-500 dark:text-slate-400 hover:text-brand-500 dark:hover:text-brand-300">
        {muted || vol === 0 ? <VolumeX size={16} /> : <Volume2 size={16} />}
      </button>
      <input
        type="range" min={0} max={1} step={0.01} value={muted ? 0 : vol}
        onChange={(e) => { setVol(Number(e.target.value)); setMuted(false) }}
        className="af-range w-16"
        style={{ '--af-pct': `${(muted ? 0 : vol) * 100}%` }}
      />
    </div>
  )

  // === Layout DOCK (horizontal con carátula) ===
  if (dock) {
    return (
      <div className="flex items-center gap-3 px-3 py-2.5 rounded-xl border border-black/10 dark:border-white/10 bg-white/60 dark:bg-white/[0.03] backdrop-blur">
        <audio ref={audioRef} preload="metadata" />
        {/* Carátula */}
        <div className="shrink-0 w-14 h-14 rounded-lg overflow-hidden bg-slate-200 dark:bg-slate-700/40 grid place-items-center shadow">
          {cover ? <img src={cover} alt="" className="w-full h-full object-cover" /> : <Disc3 size={24} className="text-slate-400 dark:text-slate-500" />}
        </div>
        {/* Cuerpo en dos filas */}
        <div className="flex-1 min-w-0 flex flex-col gap-1.5">
          <div className="flex items-center gap-2 min-w-0">
            {ABSwitch}
            <span className="truncate text-xs font-medium text-slate-700 dark:text-slate-200" title={active?.name}>{active?.name || '—'}</span>
            <div className="flex-1" />
            {VolCtrl}
          </div>
          <div className="flex items-center gap-2">
            {PrevBtn}
            {PlayBtn}
            {NextBtn}
            {RestartBtn}
            {LoopBtn}
            {Progress}
          </div>
        </div>
        {err && <span className="shrink-0 text-[10px] text-red-400">{t.playerError}</span>}
      </div>
    )
  }

  // === Layout VERTICAL (tarjeta, p.ej. modal A/B) ===
  return (
    <div className="rounded-xl border border-black/10 dark:border-white/10 bg-black/[0.03] dark:bg-white/[0.03] p-3 flex flex-col gap-2.5">
      <audio ref={audioRef} preload="metadata" />
      {ABSwitch}
      <div className="flex items-center gap-2 min-w-0">
        <Music2 size={13} className="shrink-0 text-brand-500 dark:text-brand-400" />
        <span className="truncate text-[11px] text-slate-600 dark:text-slate-300" title={active?.name}>{active?.name || '—'}</span>
      </div>
      <div className="flex items-center gap-2.5">
        {PlayBtn}
        {RestartBtn}
        {Progress}
        {VolCtrl}
      </div>
      {err && <p className="text-[10px] text-red-400">{t.playerError}</p>}
    </div>
  )
}
