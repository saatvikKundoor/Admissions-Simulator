import { useEffect, useRef } from 'react'
import { playClick, playToggleClick } from '../lib/uiSfx'

const FOCUSABLE = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'

export default function DailyConfirmModal({ unguessedCount, onConfirm, onCancel }) {
  const modalRef = useRef(null)
  const cancelRef = useRef(onCancel)
  useEffect(() => { cancelRef.current = onCancel })

  useEffect(() => {
    const modalEl = modalRef.current
    if (!modalEl) return
    const getFocusable = () => Array.from(modalEl.querySelectorAll(FOCUSABLE))
    getFocusable()[0]?.focus() // "Keep editing", the safe default

    function handleKeyDown(e) {
      if (e.key === 'Escape') { cancelRef.current(); return }
      if (e.key !== 'Tab') return
      const focusable = getFocusable()
      if (focusable.length === 0) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault(); last.focus()
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault(); first.focus()
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [])

  const plural = unguessedCount !== 1

  return (
    <div onClick={onCancel}
         className="fixed inset-0 z-50 flex items-center justify-center px-4 bg-slate-900/50 backdrop-blur-sm">
      <div ref={modalRef} onClick={(e) => e.stopPropagation()}
           role="dialog" aria-modal="true" aria-label="Confirm submission"
           className="bg-[#F2F0EB] rounded-2xl p-8 max-w-md w-full shadow-2xl">
        <p style={{ fontFamily: "'JetBrains Mono', monospace" }}
           className="text-slate-400 text-xs uppercase tracking-widest mb-2">
          One attempt per day
        </p>
        <h2 style={{ fontFamily: "'Playfair Display', serif" }}
            className="text-2xl font-semibold text-slate-900 mb-3">
          Submit with {unguessedCount} school{plural ? 's' : ''} unpredicted?
        </h2>
        <p className="text-sm text-slate-600 mb-8">
          {plural ? 'Those schools' : 'That school'} will count as incorrect, and you can't change
          your answers after submitting.
        </p>
        <div className="flex flex-wrap justify-end gap-3">
          <button onClick={() => { playToggleClick(); onCancel() }}
                  style={{ fontFamily: "'Inter', sans-serif" }}
                  className="px-6 py-3 rounded-xl font-semibold text-sm tracking-wide transition-colors
                             border border-slate-300 bg-white text-slate-600 hover:bg-slate-50">
            Keep editing
          </button>
          <button onClick={() => { playClick(); onConfirm() }}
                  style={{ fontFamily: "'Inter', sans-serif" }}
                  className="px-8 py-3 rounded-xl font-semibold text-sm tracking-wide
                             bg-slate-900 text-white hover:bg-slate-700 transition-colors">
            Submit anyway
          </button>
        </div>
      </div>
    </div>
  )
}