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
import api, { clearToken, getToken, setToken } from './services/api'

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
  const [authReady, setAuthReady] = useState(false)

  useEffect(() => {
    if (getToken()) {
      setAuthReady(true)
      return
    }

    api.post('/auth/refresh', {})
      .then((res) => setToken(res.data.access_token))
      .catch(() => clearToken())
      .finally(() => setAuthReady(true))
  }, [])

  if (!authReady) {
    return null
  }

  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route
          path="/*"
          element={getToken() ? <AppLayout /> : <Navigate to="/login" replace />}
        />
      </Routes>
    </BrowserRouter>
  )
}
