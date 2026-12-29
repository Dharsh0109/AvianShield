import { useEffect, useState } from 'react'
import axios from 'axios'
import TopNavbar from '../components/TopNavbar'
import AirportCard from '../components/AirportCard'
import MapPanel from '../components/MapPanel'
import { getAirports, getRisk, type Airport, type Prediction } from '../services/api'

interface RiskMap { [airportId: number]: Prediction }

const StatCard = ({ label, count, level }: { label: string; count: number; level: 'High' | 'Medium' | 'Low' }) => {
  const styles = {
    High:   { bg: 'rgba(239,68,68,0.08)',   border: 'rgba(239,68,68,0.18)',   text: '#dc2626', dot: '#ef4444'  },
    Medium: { bg: 'rgba(245,158,11,0.08)',  border: 'rgba(245,158,11,0.18)',  text: '#d97706', dot: '#f59e0b'  },
    Low:    { bg: 'rgba(16,185,129,0.08)',  border: 'rgba(16,185,129,0.18)',  text: '#059669', dot: '#10b981'  },
  }
  const s = styles[level]
  return (
    <div className="glass rounded-2xl p-5 animate-slide-up interactive" style={{ background: s.bg, border: `1px solid ${s.border}` }}>
      <div className="flex items-center justify-between mb-3">
        <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">{label} Risk</p>
        <span className="w-2 h-2 rounded-full" style={{ background: s.dot }} />
      </div>
      <p className="text-3xl font-bold" style={{ color: s.text }}>{count}</p>
      <p className="text-[11px] text-slate-400 mt-1">airports</p>
    </div>
  )
}

export default function Dashboard() {
  const [airports, setAirports] = useState<Airport[]>([])
  const [risks,    setRisks]    = useState<RiskMap>({})
  const [loading,  setLoading]  = useState(true)
  const [error,    setError]    = useState<string | null>(null)
  const [riskFailures, setRiskFailures] = useState(0)

  useEffect(() => {
    let cancelled = false
    getAirports()
      .then(list => {
        if (cancelled) return
        setAirports(list)
        setLoading(false)

        let nextIndex = 0
        let failedCount = 0
        const loadRisk = async (airport: Airport) => {
          for (let attempt = 0; attempt < 3; attempt += 1) {
            try {
              const prediction = await getRisk(airport.airport_id)
              if (!cancelled) {
                setRisks(current => ({
                  ...current,
                  [airport.airport_id]: prediction,
                }))
              }
              return
            } catch (requestError) {
              const retryable = axios.isAxiosError(requestError) && (
                !requestError.response
                || requestError.response.status === 408
                || requestError.response.status === 429
                || requestError.response.status >= 500
              )
              if (!retryable || attempt === 2) {
                failedCount += 1
                return
              }
              await new Promise(resolve => setTimeout(resolve, 400 * (2 ** attempt)))
            }
          }
        }
        const worker = async () => {
          while (!cancelled) {
            const index = nextIndex
            nextIndex += 1
            if (index >= list.length) return
            await loadRisk(list[index])
          }
        }
        const workers = Array.from({ length: Math.min(3, list.length) }, () => worker())
        Promise.all(workers).then(() => {
          if (!cancelled) setRiskFailures(failedCount)
        })
      })
      .catch(() => {
        if (!cancelled) {
          setLoading(false)
          setError('Could not reach the AvianShield API. Is the backend running?')
        }
      })
    return () => { cancelled = true }
  }, [])

  const mapData = airports.map(a => ({
    airport:   a,
    riskLevel: risks[a.airport_id]?.risk_level ?? null,
    prob:      risks[a.airport_id]?.predicted_probability ?? null,
  }))

  const counts: Record<'High' | 'Medium' | 'Low', number> = { High: 0, Medium: 0, Low: 0 }
  Object.values(risks).forEach(r => { counts[r.risk_level as 'High' | 'Medium' | 'Low'] = (counts[r.risk_level as 'High' | 'Medium' | 'Low'] ?? 0) + 1 })

  return (
    <div className="flex-1 flex flex-col overflow-auto">
      <TopNavbar title="Dashboard" subtitle="Live bird-strike risk across all monitored airports" />
      <main className="flex-1 p-6 space-y-5">
        {error && (
          <div className="flex items-center gap-2.5 bg-red-500/10 border border-red-500/20 text-red-400 rounded-xl px-4 py-3 text-sm">
            <svg className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            {error}
          </div>
        )}
        {riskFailures > 0 && (
          <div className="rounded-xl border border-amber-500/20 bg-amber-500/10 px-4 py-3 text-sm text-amber-700">
            Risk predictions could not be loaded for {riskFailures} airport{riskFailures === 1 ? '' : 's'} after retrying.
          </div>
        )}

        {/* Summary strip */}
        <div className="grid grid-cols-3 gap-4">
          <StatCard label="High"   count={counts.High}   level="High"   />
          <StatCard label="Medium" count={counts.Medium} level="Medium" />
          <StatCard label="Low"    count={counts.Low}    level="Low"    />
        </div>

        {/* Map */}
        <MapPanel airports={mapData} />

        {/* Section header */}
        <div className="flex items-center justify-between pt-1">
          <h2 className="text-sm font-semibold text-slate-700">All Airports</h2>
          <span className="text-[11px] text-slate-400">{airports.length} monitored</span>
        </div>

        {/* Airport cards grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {loading
            ? Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="skeleton rounded-2xl h-36" />
              ))
            : airports.map(a => (
                <AirportCard
                  key={a.airport_id}
                  airport={a}
                  probability={risks[a.airport_id]?.predicted_probability ?? null}
                  riskLevel={risks[a.airport_id]?.risk_level ?? null}
                />
              ))
          }
        </div>
      </main>
    </div>
  )
}
