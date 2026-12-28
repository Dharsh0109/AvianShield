import { useEffect, useState } from 'react'
import { BrowserRouter, Routes, Route, useLocation, Navigate } from 'react-router-dom'
import Sidebar from './components/Sidebar'
import Dashboard from './pages/Dashboard'
import AirportOverview from './pages/AirportOverview'
import RunwaySafetyPanel from './pages/RunwaySafetyPanel'
import PredictionHistory from './pages/PredictionHistory'
import AlertManagement from './pages/AlertManagement'
import SyntheticDataUpload from './pages/SyntheticDataUpload'
import SystemStatus from './pages/SystemStatus'
import Login from './pages/Login'
import { clearToken, getToken, refreshAccessToken, setToken } from './services/api'
import axios from 'axios'

function AppLayout() {
  const location = useLocation()
  return (
    <div className="flex min-h-screen bg-page-gradient">
      <Sidebar />
      <div key={location.pathname} className="flex-1 flex flex-col min-w-0 page-enter">
        <Routes>
          <Route path="/"              element={<Dashboard />} />
          <Route path="/airports"      element={<AirportOverview />} />
          <Route path="/airports/:id"  element={<AirportOverview />} />
          <Route path="/runway"        element={<RunwaySafetyPanel />} />
          <Route path="/history"       element={<PredictionHistory />} />
          <Route path="/alerts"        element={<AlertManagement />} />
          <Route path="/upload"        element={<SyntheticDataUpload />} />
          <Route path="/status"        element={<SystemStatus />} />
        </Routes>
      </div>
    </div>
  )
}

export default function App() {
  const [authStatus, setAuthStatus] = useState<'checking' | 'authenticated' | 'unauthenticated'>('checking')
  const [authMessage, setAuthMessage] = useState<string | null>(null)

  useEffect(() => {
    if (getToken()) {
      setAuthStatus('authenticated')
      return
    }

    refreshAccessToken()
      .then((accessToken) => {
        setToken(accessToken)
        setAuthMessage(null)
        setAuthStatus('authenticated')
      })
      .catch((err) => {
        clearToken()
        setAuthStatus('unauthenticated')
        if (axios.isAxiosError(err)) {
          if (err.code === 'ERR_NETWORK') {
            setAuthMessage('Cannot reach the backend. Start it on port 8000 and refresh the page.')
          } else if (err.response?.status === 401) {
            setAuthMessage('Your session has expired. Please sign in again.')
          } else if (err.response?.status === 503) {
            setAuthMessage('The authentication service is unavailable. Please try again.')
          } else {
            setAuthMessage('Session recovery failed. Please sign in again.')
          }
        } else {
          setAuthMessage('Session recovery failed. Please sign in again.')
        }
      })

    const handleAuthExpired = () => {
      clearToken()
      setAuthStatus('unauthenticated')
      setAuthMessage('Your session has expired. Please sign in again.')
    }
    window.addEventListener('avianshield:auth-expired', handleAuthExpired)
    return () => window.removeEventListener('avianshield:auth-expired', handleAuthExpired)
  }, [])

  if (authStatus === 'checking') {
    return null
  }

  return (
    <BrowserRouter>
      <Routes>
        <Route
          path="/login"
          element={authStatus === 'authenticated'
            ? <Navigate to="/" replace />
            : <Login
                initialError={authMessage}
                onAuthenticated={() => {
                  setAuthMessage(null)
                  setAuthStatus('authenticated')
                }}
              />}
        />
        <Route
          path="/*"
          element={authStatus === 'authenticated'
            ? <AppLayout />
            : <Navigate to="/login" replace />}
        />
      </Routes>
    </BrowserRouter>
  )
}
