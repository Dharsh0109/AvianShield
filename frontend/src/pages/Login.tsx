import { useEffect, useState } from 'react'
import axios from 'axios'
import { useNavigate } from 'react-router-dom'
import api, { setToken, invalidateCache } from '../services/api'

interface LoginProps {
  initialError?: string | null
  onAuthenticated: () => void
}

export default function Login({ initialError = null, onAuthenticated }: LoginProps) {
  const [email,    setEmail]    = useState('')
  const [password, setPassword] = useState('')
  const [error,    setError]    = useState<string | null>(initialError)
  const [loading,  setLoading]  = useState(false)
  const navigate = useNavigate()

  useEffect(() => {
    setError(initialError)
  }, [initialError])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setLoading(true)
    try {
      // api instance automatically adds the CSRF protection header
      const res = await api.post('/auth/login', { email, password })
      setToken(res.data.access_token)
      invalidateCache()
      onAuthenticated()
      navigate('/')
    } catch (err) {
      if (axios.isAxiosError(err)) {
        if (err.response?.status === 401) {
          setError('Invalid email or password.')
        } else if (err.response?.status === 403) {
          setError('Login request was blocked. Restart the frontend and retry.')
        } else if (err.response?.status === 422) {
          setError('Enter a valid email address and password.')
        } else if (err.code === 'ERR_NETWORK') {
          setError('Cannot reach the backend. Start it on port 8000.')
        } else {
          const detail = err.response?.data?.detail
          setError(typeof detail === 'string' ? detail : 'Login failed. Please try again.')
        }
      } else {
        setError('Login failed unexpectedly.')
      }
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen bg-page-gradient flex items-center justify-center p-4">
      {/* Background glow orbs */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        <div className="absolute top-1/3 left-1/2 -translate-x-1/2 -translate-y-1/2 w-96 h-96 rounded-full blur-3xl"
          style={{ background: 'rgba(59,110,246,0.12)' }} />
        <div className="absolute bottom-1/4 right-1/4 w-64 h-64 rounded-full blur-3xl"
          style={{ background: 'rgba(109,74,255,0.08)' }} />
      </div>

      <div className="relative w-full max-w-sm">
        {/* Card */}
        <div className="glass-strong rounded-3xl p-8 animate-scale-in">
          {/* Logo */}
          <div className="text-center mb-8">
            <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl mb-4 shadow-brand"
              style={{ background: 'linear-gradient(135deg, #3b6ef6 0%, #6d4aff 100%)' }}>
              <span className="text-2xl">🦅</span>
            </div>
            <h1 className="text-xl font-bold text-slate-800">AvianShield</h1>
            <p className="text-xs text-slate-400 mt-1">Bird Strike Intelligence Platform</p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1.5">Email address</label>
              <input
                type="email"
                value={email}
                onChange={e => setEmail(e.target.value)}
                className="w-full rounded-xl px-3.5 py-2.5 text-sm text-slate-800 placeholder-slate-300 focus:outline-none transition-all duration-250"
                style={{
                  background: 'rgba(255,255,255,0.7)',
                  border: '1px solid rgba(255,255,255,0.6)',
                  backdropFilter: 'blur(8px)',
                  boxShadow: 'inset 0 1px 2px rgba(0,0,0,0.04)',
                }}
                placeholder="admin@avianshield.in"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1.5">Password</label>
              <input
                type="password"
                value={password}
                onChange={e => setPassword(e.target.value)}
                className="w-full rounded-xl px-3.5 py-2.5 text-sm text-slate-800 placeholder-slate-300 focus:outline-none transition-all duration-250"
                style={{
                  background: 'rgba(255,255,255,0.7)',
                  border: '1px solid rgba(255,255,255,0.6)',
                  backdropFilter: 'blur(8px)',
                  boxShadow: 'inset 0 1px 2px rgba(0,0,0,0.04)',
                }}
                placeholder="••••••••"
                required
              />
            </div>

            {error && (
              <div className="flex items-start gap-2 rounded-xl px-3 py-2.5"
                style={{ background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.2)' }}>
                <svg className="w-4 h-4 text-red-500 mt-0.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
                <p className="text-xs text-red-500">{error}</p>
              </div>
            )}

            <button type="submit" disabled={loading} className="btn-brand w-full py-2.5 rounded-xl mt-2">
              {loading ? 'Signing in…' : 'Sign in to platform'}
            </button>
          </form>
        </div>

        <p className="text-center text-[11px] text-slate-400 mt-4">
          AvianShield v1.0.0 · India Airports · Restricted Access
        </p>
      </div>
    </div>
  )
}
