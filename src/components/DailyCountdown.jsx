import { useEffect, useState } from 'react'

function format(ms) {
  const total = Math.max(0, Math.floor(ms / 1000))
  const h = String(Math.floor(total / 3600)).padStart(2, '0')
  const m = String(Math.floor((total % 3600) / 60)).padStart(2, '0')
  const s = String(total % 60).padStart(2, '0')
  return `${h}:${m}:${s}`
}

export default function DailyCountdown({ resetAt, skewMs = 0, onExpire }) {
  const target = new Date(resetAt).getTime()
  const [remaining, setRemaining] = useState(() => target - (Date.now() + skewMs))

  useEffect(() => {
    const id = setInterval(() => {
      const next = target - (Date.now() + skewMs)
      setRemaining(next)
      if (next <= 0) {
        clearInterval(id)
        onExpire?.()
      }
    }, 1000)
    return () => clearInterval(id)
  }, [target, skewMs, onExpire])

  return <span role="timer" style={{ fontFamily: "'JetBrains Mono', monospace" }}>{format(remaining)}</span>
}