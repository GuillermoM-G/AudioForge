import React, { useState, useCallback } from 'react'
import { motion } from 'framer-motion'
import { UploadCloud } from 'lucide-react'

export default function DropZone({ t, onPaths, compact }) {
  const [hover, setHover] = useState(false)

  const handleDrop = useCallback(
    (e) => {
      e.preventDefault()
      setHover(false)
      const paths = []
      for (const f of e.dataTransfer.files) {
        const p = window.api.getPathForFile(f)
        if (p) paths.push(p)
      }
      if (paths.length) onPaths(paths)
    },
    [onPaths]
  )

  const handleBrowse = useCallback(async () => {
    const files = await window.api.selectFiles()
    if (files?.length) onPaths(files)
  }, [onPaths])

  return (
    <motion.div
      onDragOver={(e) => {
        e.preventDefault()
        setHover(true)
      }}
      onDragLeave={() => setHover(false)}
      onDrop={handleDrop}
      onClick={handleBrowse}
      animate={{ scale: hover ? 1.01 : 1 }}
      transition={{ type: 'spring', stiffness: 300, damping: 22 }}
      className={`no-drag cursor-pointer rounded-2xl border-2 border-dashed transition-colors ${
        hover
          ? 'border-brand-400 bg-brand-500/10'
          : 'border-slate-300/40 dark:border-white/10 hover:border-brand-400/60 bg-black/[0.015] dark:bg-white/[0.02]'
      } ${compact ? 'py-5' : 'py-14'} px-6 grid place-items-center text-center`}
    >
      <motion.div
        animate={{ y: hover ? -4 : 0 }}
        className="grid place-items-center"
      >
        <div
          className={`grid place-items-center rounded-2xl mb-3 ${
            compact ? 'w-10 h-10' : 'w-16 h-16'
          } bg-gradient-to-br from-brand-500/20 to-indigo-500/10 text-brand-400`}
        >
          <UploadCloud size={compact ? 22 : 32} />
        </div>
        <p className={`font-semibold text-slate-700 dark:text-slate-200 ${compact ? 'text-sm' : 'text-lg'}`}>
          {t.dropTitle}
        </p>
        {!compact && <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">{t.dropSubtitle}</p>}
      </motion.div>
    </motion.div>
  )
}
