import axios from 'axios'
import type { AxiosRequestConfig } from 'axios'

// In-memory token — not accessible to JS running in other origins (no XSS via localStorage)
let _token: string | null = null

export const setToken = (t: string) => { _token = t }
export const getToken = () => _token
export const clearToken = () => { _token = null }

let _refreshPromise: Promise<string> | null = null

export const refreshAccessToken = (): Promise<string> => {
  if (_refreshPromise) return _refreshPromise

  _refreshPromise = api.post('/auth/refresh', {})
    .then(res => res.data.access_token as string)
    .finally(() => { _refreshPromise = null })
  return _refreshPromise
}

const api = axios.create({
  baseURL: '/api',
  timeout: 30000,
  withCredentials: true,
})

api.interceptors.request.use(cfg => {
  if (_token) cfg.headers.Authorization = `Bearer ${_token}`
  cfg.headers['X-CSRF-Protection'] = '1'
  return cfg
})

api.interceptors.response.use(
  response => response,
  async error => {
    const responseConfig = error.config as (AxiosRequestConfig & { _retry?: boolean }) | undefined
    if (
      axios.isAxiosError(error)
      && error.response?.status === 401
      && responseConfig
      && !responseConfig._retry
      && responseConfig.url !== '/auth/login'
      && responseConfig.url !== '/auth/refresh'
    ) {
      responseConfig._retry = true
      try {
        const accessToken = await refreshAccessToken()
        setToken(accessToken)
        responseConfig.headers = {
          ...responseConfig.headers,
          Authorization: `Bearer ${accessToken}`,
        }
        return api.request(responseConfig)
      } catch {
        clearToken()
        window.dispatchEvent(new Event('avianshield:auth-expired'))
      }
    }
    return Promise.reject(error)
  },
)


const _cache = new Map<string, { data: unknown; ts: number }>()
const _inFlight = new Map<string, Promise<unknown>>()
const TTL = 60_000

function cached<T>(key: string, fetcher: () => Promise<T>): Promise<T> {
  const hit = _cache.get(key)
  if (hit && Date.now() - hit.ts < TTL) return Promise.resolve(hit.data as T)
  const pending = _inFlight.get(key) as Promise<T> | undefined
  if (pending) return pending

  const request = fetcher()
    .then(data => { _cache.set(key, { data, ts: Date.now() }); return data })
    .finally(() => { _inFlight.delete(key) })
  _inFlight.set(key, request)
  return request
}

export function invalidateCache(prefix?: string) {
  if (!prefix) { _cache.clear(); return }
  _cache.forEach((_, k) => { if (k.startsWith(prefix)) _cache.delete(k) })
}



export interface Airport {
  airport_id:      number
  airport_code:    string
  airport_name:    string
  latitude:        number
  longitude:       number
  habitat_profile: string
  elevation:       number | null
}

export interface WeatherSnapshot {
  weather_id:       number
  airport_id:       number
  observation_time: string
  temperature:      number | null
  visibility:       number | null
  wind_speed:       number | null
  precipitation:    number | null
  cloud_cover:      number | null
}

export interface TopFactor {
  feature:    string
  shap_value: number
}

export interface Prediction {
  window_id:             number | null
  airport_id:            number
  window_start:          string
  window_end:            string
  predicted_probability: number
  risk_level:            'Low' | 'Medium' | 'High'
  model_version:         string
  top_factors:           TopFactor[]
}

export interface PredictRequest {
  airport_id:    number
  temperature:   number
  visibility:    number
  wind_speed:    number
  precipitation: number
  cloud_cover:   number
  hour:          number
  month:         number
}

export interface DispatchAlert {
  alert_id:           number
  airport_id:         number
  window_id:          number
  alert_message:      string
  alert_level:        'Low' | 'Medium' | 'High'
  recommended_action: string
  status:             string
  created_at:         string
}

export interface ModelMetrics {
  model_name:       string
  version:          string
  threshold:        number
  precision:        number
  recall:           number
  f1_score:         number
  pr_auc:           number
  confusion_matrix: number[][]
}



export const getAirports = () =>
  cached('airports', () => api.get<Airport[]>('/airports').then(r => r.data))

export const getAirport = (id: number) =>
  cached(`airport:${id}`, () => api.get<Airport>(`/airports/${id}`).then(r => r.data))



export const getWeather = (id: number, limit = 24) =>
  cached(`weather:${id}:${limit}`, () => api.get<WeatherSnapshot[]>(`/airports/${id}/weather`, { params: { limit } }).then(r => r.data))

export const getLiveWeather = (id: number) =>
  api.get(`/airports/${id}/weather/live`).then(r => r.data)


export const getRisk = (id: number) =>
  cached(`risk:${id}`, () => api.get<Prediction>(`/airports/${id}/risk`).then(r => r.data))

export const postPredict = (body: PredictRequest) =>
  api.post<Prediction>('/predict', body).then(r => r.data)

export const getPredictionHistory = (id: number, limit = 48) =>
  cached(`history:${id}:${limit}`, () => api.get<Prediction[]>(`/airports/${id}/predictions`, { params: { limit } }).then(r => r.data))


export const getAlerts = (limit = 100) =>
  cached(`alerts:${limit}`, () => api.get<DispatchAlert[]>('/alerts', { params: { limit } }).then(r => r.data))

export const getAirportAlerts = (id: number) =>
  cached(`alerts:airport:${id}`, () => api.get<DispatchAlert[]>(`/airports/${id}/alerts`).then(r => r.data))

export const patchAlertStatus = (alertId: number, status: string) => {
  invalidateCache('alerts')
  return api.patch<DispatchAlert>(`/alerts/${alertId}`, { status }).then(r => r.data)
}



export const uploadCSV = (file: File) => {
  const form = new FormData()
  form.append('file', file)
  return api.post('/upload', form).then(r => r.data)
}



export const getMetrics = () =>
  cached('metrics', () => api.get<ModelMetrics>('/model/metrics').then(r => r.data))

export default api
