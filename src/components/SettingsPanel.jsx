import React, { useState } from 'react'
import { motion } from 'framer-motion'
import { Folder, FolderOpen, Save, Trash2, Sparkles, Sliders, Info } from 'lucide-react'
import { BITRATES, SAMPLE_RATES, FORMAT_LIST, LOSSLESS_FORMATS } from '../lib/i18n.js'
import { FORMATS_VBR } from '../lib/constants.js'

// Presets de normalización (cadena profesional). La lógica vive en resolveNormSpec.
const PRESETS = [
  { id: 'transparent', label: 'presetTransparent', info: 'presetTransparentInfo' },
  { id: 'balanced', label: 'presetBalanced', info: 'presetBalancedInfo' },
  { id: 'dj', label: 'presetDj', info: 'presetDjInfo' },
  { id: 'safe', label: 'presetSafe', info: 'presetSafeInfo' },
  { id: 'advanced', label: 'presetAdvanced', info: 'presetAdvancedInfo' },
]

function Label({ children }) {
  return <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1.5">{children}</p>
}

function NumberField({ label, value, onChange, step = 1, unit, min, max, info }) {
  return (
    <div>
      <Label>{label}</Label>
      <div className="flex items-center gap-2">
        <input
          type="number" step={step} min={min} max={max} value={value ?? ''}
          onChange={(e) => {
            if (e.target.value === '') return onChange('')
            let n = Number(e.target.value)
            if (max != null && n > max) n = max
            if (min != null && n < min) n = min
            onChange(n)
          }}
          className="w-20 px-2 py-1 rounded-md text-xs bg-black/20 border border-black/10 dark:border-white/10 text-slate-700 dark:text-slate-200 focus:outline-none focus:border-brand-400/60"
        />
        {unit && <span className="text-[11px] text-slate-500">{unit}</span>}
      </div>
      {info && <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug mt-0.5">{info}</p>}
    </div>
  )
}

function Segmented({ value, onChange, options }) {
  return (
    <div className="flex p-0.5 rounded-lg bg-black/[0.06] dark:bg-white/5 border border-black/5 dark:border-white/5">
      {options.map((o) => (
        <button
          key={o.value}
          onClick={() => onChange(o.value)}
          className={`relative flex-1 px-2 py-1.5 text-xs font-medium rounded-md transition-colors duration-150 ${
            value === o.value
              ? 'text-white bg-gradient-to-br from-brand-500 to-indigo-600 shadow-sm'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

function Chips({ value, onChange, options }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => (
        <button
          key={o.value}
          onClick={() => onChange(o.value)}
          className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors ${
            value === o.value
              ? 'border-brand-400 bg-brand-500/15 text-brand-300'
              : 'border-black/10 dark:border-white/8 bg-black/[0.03] dark:bg-white/[0.02] text-slate-600 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 hover:border-black/20 dark:hover:border-white/15'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export default function SettingsPanel({
  t, settings, setSettings, outputDir, onChooseFolder, onClearFolder,
  presets, onSavePreset, onApplyPreset, onDeletePreset,
}) {
  const [presetName, setPresetName] = useState('')
  const isKeep = settings.format === 'keep'
  const isLossless = LOSSLESS_FORMATS.has(settings.format)
  const supportsVbr = FORMATS_VBR.has(settings.format)

  const set = (patch) => setSettings((s) => ({ ...s, ...patch }))

  return (
    <div className="flex flex-col gap-5 text-slate-800 dark:text-slate-200">
      <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
        <Sliders size={16} className="text-brand-400" />
        <h2 className="text-sm font-semibold">{t.settings}</h2>
      </div>

      {/* Formato */}
      <div>
        <Label>{t.format}</Label>
        <div className="grid grid-cols-4 gap-1.5">
          {FORMAT_LIST.map((f) => (
            <button
              key={f}
              onClick={() => set({ format: f })}
              className={`py-1.5 rounded-lg text-xs font-bold uppercase border transition-colors ${
                settings.format === f
                  ? 'border-brand-400 bg-brand-500/15 text-brand-300'
                  : 'border-black/10 dark:border-white/8 bg-black/[0.03] dark:bg-white/[0.02] text-slate-600 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 hover:border-black/20 dark:hover:border-white/15'
              }`}
            >
              {f}
            </button>
          ))}
        </div>
        {/* Mantener formato (solo normalizar / sin cambiar de formato) */}
        <button
          onClick={() => set({ format: isKeep ? 'mp3' : 'keep' })}
          className={`mt-1.5 w-full py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
            isKeep
              ? 'border-brand-400 bg-brand-500/15 text-brand-300'
              : 'border-black/10 dark:border-white/8 bg-black/[0.03] dark:bg-white/[0.02] text-slate-600 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 hover:border-black/20 dark:hover:border-white/15'
          }`}
        >
          {t.keepFormat}
        </button>
        {isKeep && (
          <div className="mt-2 flex items-start gap-2 rounded-lg border border-brand-400/25 bg-brand-500/[0.06] px-2.5 py-2 text-[10.5px] leading-snug text-slate-600 dark:text-slate-300">
            <Info size={13} className="mt-0.5 shrink-0 text-brand-500 dark:text-brand-400" />
            <span><span className="font-semibold text-slate-700 dark:text-slate-200">{t.keepFormatTitle}</span> {t.keepFormatInfo}</span>
          </div>
        )}
      </div>

      {/* Lossy: modo + bitrate / calidad */}
      {!isLossless && !isKeep && (
        <>
          <div>
            <Label>{t.bitrateMode}</Label>
            <Segmented
              value={settings.bitrateMode}
              onChange={(v) => set({ bitrateMode: v })}
              options={[
                { value: 'cbr', label: t.cbr, group: 'mode' },
                { value: 'vbr', label: t.vbr, group: 'mode', disabled: !supportsVbr },
              ].filter((o) => o.value === 'cbr' || supportsVbr)}
            />
          </div>

          {settings.bitrateMode === 'vbr' && supportsVbr ? (
            <div>
              <Label>{t.quality}</Label>
              <Segmented
                value={settings.quality}
                onChange={(v) => set({ quality: v })}
                options={[
                  { value: 'high', label: t.qHigh, group: 'q' },
                  { value: 'medium', label: t.qMedium, group: 'q' },
                  { value: 'low', label: t.qLow, group: 'q' },
                ]}
              />
            </div>
          ) : (
            <div>
              <Label>{t.bitrate} (kbps)</Label>
              <Chips
                value={settings.bitrate}
                onChange={(v) => set({ bitrate: v })}
                options={BITRATES.map((b) => ({ value: b, label: String(b) }))}
              />
            </div>
          )}
        </>
      )}

      {/* Lossless: profundidad de bits + dithering */}
      {isLossless && (
        <div>
          <Label>{t.bitDepth} · {t.lossless}</Label>
          <Chips
            value={settings.bitDepth}
            onChange={(v) => set({ bitDepth: v })}
            options={[
              { value: '16', label: '16-bit' },
              { value: '24', label: '24-bit' },
              ...(settings.format === 'wav' ? [{ value: '32', label: '32-bit' }] : []),
            ]}
          />
          <div className="mt-2">
            <Toggle label={t.dither} checked={settings.dither !== false} onChange={(v) => set({ dither: v })} />
            <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug mt-0.5">{t.ditherInfo}</p>
          </div>
        </div>
      )}

      {/* Frecuencia de muestreo */}
      <div>
        <Label>{t.sampleRate}</Label>
        <Chips
          value={settings.sampleRate}
          onChange={(v) => set({ sampleRate: v })}
          options={SAMPLE_RATES.map((r) => ({
            value: r,
            label: r === 'original' ? t.original : `${(r / 1000).toFixed(r % 1000 ? 3 : 0)}k`,
          }))}
        />
      </div>

      {/* Canales */}
      <div>
        <Label>{t.channels}</Label>
        <Segmented
          value={settings.channels}
          onChange={(v) => set({ channels: v })}
          options={[
            { value: 'original', label: t.original, group: 'ch' },
            { value: 'mono', label: t.mono, group: 'ch' },
            { value: 'stereo', label: t.stereo, group: 'ch' },
          ]}
        />
      </div>

      {/* Toggles */}
      <div className="flex flex-col gap-2">
        <Toggle label={t.normalize} checked={settings.normalize} onChange={(v) => set({ normalize: v })} />
        {/* Opciones de normalización (se aplican al archivo CONVERTIDO) */}
        {settings.normalize && (
          <div className="flex flex-col gap-3 ml-1 pl-3 border-l-2 border-brand-400/30">
            {/* Preset de procesamiento */}
            <div>
              <Label>{t.normPreset}</Label>
              <div className="grid grid-cols-2 gap-1.5">
                {PRESETS.map((p) => (
                  <button
                    key={p.id}
                    onClick={() => set({ normMode: p.id })}
                    className={`px-2 py-1.5 rounded-md text-[11px] font-medium border transition-colors text-left ${
                      (settings.normMode || 'balanced') === p.id
                        ? 'border-brand-400 bg-brand-500/15 text-brand-300'
                        : 'border-black/10 dark:border-white/8 bg-black/[0.03] dark:bg-white/[0.02] text-slate-600 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 hover:border-black/20 dark:hover:border-white/15'
                    }`}
                  >
                    {t[p.label]}
                  </button>
                ))}
              </div>
              <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug mt-1.5">
                {t[PRESETS.find((p) => p.id === (settings.normMode || 'balanced'))?.info]}
              </p>
            </div>

            {/* Intensidad + compresión configurables para Equilibrado y DJ */}
            {(settings.normMode === 'balanced' || settings.normMode === 'dj') && (
              <>
                <div>
                  <Label>{t.intensityLabel}</Label>
                  <Segmented
                    value={settings.normIntensity || 'medio'}
                    onChange={(v) => set({ normIntensity: v })}
                    options={[
                      { value: 'suave', label: t.intSoft, group: 'int' },
                      { value: 'medio', label: t.intMedium, group: 'int' },
                      { value: 'fuerte', label: t.intStrong, group: 'int' },
                    ]}
                  />
                  <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug mt-1">
                    {settings.normMode === 'dj' ? t.intensityInfoDj : t.intensityInfo}
                  </p>
                </div>
                <div>
                  <Toggle label={t.normCompress} checked={!!settings.normCompress} onChange={(v) => set({ normCompress: v })} />
                  <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug mt-0.5">{t.normCompressInfo}</p>
                </div>
              </>
            )}

            {/* Controles avanzados (solo en manual avanzado) */}
            {settings.normMode === 'advanced' && (
              <div className="flex flex-col gap-3 rounded-lg border border-black/5 dark:border-white/8 bg-black/[0.02] dark:bg-white/[0.02] p-2.5">
                <div>
                  <Label>{t.advTargetLabel}</Label>
                  <Segmented
                    value={settings.advTarget || 'peak'}
                    onChange={(v) => set({ advTarget: v })}
                    options={[
                      { value: 'peak', label: t.advTargetPeak, group: 'at' },
                      { value: 'lufs', label: t.advTargetLufs, group: 'at' },
                    ]}
                  />
                </div>
                <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug -mt-1">{t.advTargetInfo}</p>
                {(settings.advTarget || 'peak') === 'peak' ? (
                  <NumberField label={t.targetPeakLabel} value={settings.normPeak} step={0.5} unit="dBFS" min={-30} max={0} onChange={(v) => set({ normPeak: v })} info={t.targetPeakInfo} />
                ) : (
                  <div>
                    <Label>{t.normTargetLufs}</Label>
                    <Chips
                      value={settings.normLufs}
                      onChange={(v) => set({ normLufs: v })}
                      options={[{ value: -9, label: '−9' }, { value: -12, label: '−12' }, { value: -14, label: '−14' }, { value: -16, label: '−16' }, { value: -18, label: '−18' }]}
                    />
                    <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug mt-1">{t.targetLufsInfo}</p>
                  </div>
                )}
                <NumberField label={t.ceilingLabel} value={settings.normCeiling} step={0.5} unit="dBTP" min={-6} max={0} onChange={(v) => set({ normCeiling: v })} info={t.ceilingInfo} />
                <div className="grid grid-cols-2 gap-2">
                  <NumberField label={t.attackLabel} value={settings.normAttack} step={1} unit="ms" onChange={(v) => set({ normAttack: v })} info={t.attackInfo} />
                  <NumberField label={t.releaseLabel} value={settings.normRelease} step={5} unit="ms" onChange={(v) => set({ normRelease: v })} info={t.releaseInfo} />
                </div>
                <div>
                  <Toggle label={t.normCompress} checked={!!settings.normCompress} onChange={(v) => set({ normCompress: v })} />
                  <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug mt-0.5">{t.normCompressInfo}</p>
                </div>
              </div>
            )}

            <div>
              <Toggle label={t.clipProtect} checked={settings.clipProtect !== false} onChange={(v) => set({ clipProtect: v })} />
              <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug mt-0.5">{t.clipProtectInfo}</p>
            </div>
            <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug">{t.normConvNote}</p>
          </div>
        )}
        <Toggle label={t.keepCover} checked={settings.keepCover} onChange={(v) => set({ keepCover: v })} />
      </div>

      {/* Carpeta de salida */}
      <div>
        <Label>{t.outputFolder}</Label>
        <div className="flex items-center gap-2">
          <button
            onClick={onChooseFolder}
            className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium bg-black/5 dark:bg-white/5 border border-black/10 dark:border-white/8 hover:border-brand-400/50 text-slate-700 dark:text-slate-300 transition-colors"
          >
            <FolderOpen size={14} /> {t.chooseFolder}
          </button>
          {outputDir && (
            <button onClick={onClearFolder} title={t.sameAsSource} className="grid place-items-center w-8 h-8 rounded-lg hover:bg-black/10 dark:hover:bg-white/10 text-slate-600 dark:text-slate-400">
              <Trash2 size={14} />
            </button>
          )}
        </div>
        <p className="mt-1.5 text-[11px] text-slate-500 truncate flex items-center gap-1">
          <Folder size={12} /> {outputDir || t.sameAsSource}
        </p>
      </div>

      {/* Presets */}
      <div>
        <Label className="flex items-center gap-1">{t.presets}</Label>
        <div className="flex flex-wrap gap-1.5 mb-2">
          {presets.map((p) => (
            <div key={p.name} className="group flex items-center gap-1 pl-2.5 pr-1 py-1 rounded-md text-xs border border-black/10 dark:border-white/8 bg-black/[0.03] dark:bg-white/[0.02] hover:border-brand-400/50">
              <button onClick={() => onApplyPreset(p)} className="flex items-center gap-1 text-slate-700 dark:text-slate-300">
                <Sparkles size={12} className="text-brand-400" /> {p.name}
              </button>
              <button onClick={() => onDeletePreset(p.name)} className="text-slate-500 hover:text-red-400">
                <Trash2 size={11} />
              </button>
            </div>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <input
            value={presetName}
            onChange={(e) => setPresetName(e.target.value)}
            placeholder={t.presetName}
            className="flex-1 px-2.5 py-1.5 rounded-lg text-xs bg-black/20 border border-black/10 dark:border-white/8 text-slate-800 dark:text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-brand-400/60"
          />
          <button
            onClick={() => { if (presetName.trim()) { onSavePreset(presetName.trim()); setPresetName('') } }}
            className="grid place-items-center w-8 h-8 rounded-lg bg-brand-500/15 border border-brand-400/40 text-brand-300 hover:bg-brand-500/25"
            title={t.savePreset}
          >
            <Save size={14} />
          </button>
        </div>
      </div>
    </div>
  )
}

function Toggle({ label, checked, onChange }) {
  return (
    <button
      onClick={() => onChange(!checked)}
      className="flex items-center justify-between w-full px-1 py-1 group"
    >
      <span className="text-xs text-slate-700 dark:text-slate-300">{label}</span>
      <span className={`relative w-9 h-5 rounded-full transition-colors ${checked ? 'bg-brand-500' : 'bg-black/10 dark:bg-white/10'}`}>
        <span
          className="absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform duration-200 ease-out"
          style={{ transform: checked ? 'translateX(16px)' : 'translateX(0)' }}
        />
      </span>
    </button>
  )
}
