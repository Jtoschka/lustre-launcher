import { useEffect, useState } from 'react'
import api from '../../../api'
import { Stars } from './Stars'

// Превью-панель справа на страницах входа: панель TL с уголками, пиксельные подписи
// и живой график — сколько игроков заходили в Lustre каждый день за последние 30 дней.

type ActiveStats = { days: { day: string; count: number }[]; month: number }

const W = 300
const H = 80
const PAD = 6

function useActiveStats() {
  const [stats, setStats] = useState<ActiveStats | null>(null)
  useEffect(() => {
    let alive = true
    api.get<ActiveStats>('/stats/active').then(
      (r) => alive && Array.isArray(r.data?.days) && setStats(r.data),
      () => { /* нет связи — оставляем заглушку */ },
    )
    return () => { alive = false }
  }, [])
  return stats
}

const fmtDay = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })

function StatCard() {
  const stats = useActiveStats()
  const days = stats?.days || []
  const max = Math.max(1, ...days.map((d) => d.count))
  const step = days.length > 1 ? W / (days.length - 1) : W
  const pts = days.map((d, i) => [i * step, H - PAD - (d.count / max) * (H - PAD * 2)] as const)
  const line = pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')
  const today = days[days.length - 1]?.count ?? 0
  const peak = days.reduce((a, b) => (b.count > a.count ? b : a), days[0] || { day: '', count: 0 })
  const [hover, setHover] = useState<number | null>(null)
  const shown = hover !== null ? days[hover] : null

  return (
    <div className="tl-panel w-[320px] p-6">
      <p className="tl-head text-[10px] font-bold uppercase tracking-[0.18em] tl-muted">
        Активных игроков
      </p>
      <div className="mt-2 flex items-baseline gap-3">
        <p className="tl-num text-[30px] leading-none" style={{ color: 'var(--pink)' }}>
          {stats ? (shown ? shown.count : stats.month).toLocaleString('ru-RU') : '—'}
        </p>
        <p className="tl-term text-[14px] tl-muted">
          {shown ? fmtDay(shown.day) : 'за последние 30 дней'}
        </p>
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="mt-6 w-full"
        role="img"
        aria-label={stats ? `Активных игроков по дням за 30 дней, сегодня ${today}` : 'График загружается'}
        onMouseLeave={() => setHover(null)}
        onMouseMove={(e) => {
          if (!days.length) return
          const r = e.currentTarget.getBoundingClientRect()
          const i = Math.round(((e.clientX - r.left) / r.width) * (days.length - 1))
          setHover(Math.max(0, Math.min(days.length - 1, i)))
        }}
      >
        <g stroke="rgba(255,45,143,.18)" strokeWidth="1">
          <line x1="0" y1="20" x2={W} y2="20" />
          <line x1="0" y1="40" x2={W} y2="40" />
          <line x1="0" y1="60" x2={W} y2="60" />
        </g>
        {pts.length > 1 && (
          <>
            <polygon points={`0,${H} ${line} ${W},${H}`} fill="rgb(var(--accent-rgb) / .10)" />
            <polyline points={line} fill="none" stroke="var(--pink)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </>
        )}
        {hover !== null && pts[hover] && (
          <>
            <line x1={pts[hover][0]} y1="0" x2={pts[hover][0]} y2={H} stroke="rgb(var(--accent-rgb) / .35)" strokeWidth="1" />
            <circle cx={pts[hover][0]} cy={pts[hover][1]} r="3.5" fill="var(--pink)" />
          </>
        )}
      </svg>
      <div className="mt-5 space-y-2">
        {stats ? (
          <>
            <p className="tl-term flex justify-between text-[14px] tl-muted"><span>Сегодня</span><span className="text-white">{today.toLocaleString('ru-RU')}</span></p>
            {peak?.day && (
              <p className="tl-term flex justify-between text-[14px] tl-muted"><span>Пик — {fmtDay(peak.day)}</span><span className="text-white">{peak.count.toLocaleString('ru-RU')}</span></p>
            )}
          </>
        ) : (
          <>
            <div className="h-2.5 w-3/4" style={{ background: 'rgb(var(--accent-rgb) / .12)' }} />
            <div className="h-2.5 w-1/2" style={{ background: 'rgb(var(--accent-rgb) / .12)' }} />
          </>
        )}
      </div>
    </div>
  )
}

export function PreviewPanel() {
  return (
    <div className="relative m-4 hidden flex-1 overflow-hidden tl-panel lg:block">
      <Stars count={80} />
      <div
        className="absolute -bottom-32 -left-24 h-[420px] w-[420px] rounded-full blur-[120px]"
        style={{ background: 'rgb(var(--accent-rgb) / .22)' }}
        aria-hidden="true"
      />
      <div
        className="absolute -right-20 -bottom-20 h-[360px] w-[360px] rounded-full blur-[120px]"
        style={{ background: 'rgb(var(--violet-rgb) / .18)' }}
        aria-hidden="true"
      />
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2">
        <StatCard />
      </div>
    </div>
  )
}
