from datetime import datetime, timezone, timedelta
from zoneinfo import ZoneInfo
import requests
from fastapi import HTTPException
from sqlalchemy.orm import Session
from app.models.airport import Airport
from app.models.weather_snapshot import WeatherSnapshot

_BASE_URL = "https://api.open-meteo.com/v1/forecast"

# ── Server-side weather cache (30 min TTL) ────────────────────────────────────
_weather_cache: dict[int, tuple[dict, datetime]] = {}
_WEATHER_TTL = timedelta(minutes=30)
_FORECAST_ZONE = ZoneInfo("Asia/Kolkata")


def _nearest_hour_index(times: list[str], now: datetime) -> int:
    """Choose the forecast entry for the current Kolkata hour."""
    if not times:
        raise ValueError("Open-Meteo returned an empty hourly forecast")

    local_now = now.astimezone(_FORECAST_ZONE).replace(tzinfo=None)
    target = local_now.replace(minute=0, second=0, microsecond=0)
    parsed_times = [datetime.fromisoformat(value) for value in times]

    return min(
        range(len(parsed_times)),
        key=lambda idx: abs(parsed_times[idx] - target),
    )


def fetch_live(airport: Airport) -> dict:
    """Return cached weather if fresh, otherwise fetch from Open-Meteo."""
    now = datetime.now(timezone.utc)

    cached = _weather_cache.get(airport.airport_id)
    if cached and (now - cached[1]) < _WEATHER_TTL:
        return cached[0]

    params = {
        "latitude":      airport.latitude,
        "longitude":     airport.longitude,
        "hourly":        "temperature_2m,windspeed_10m,visibility,precipitation,cloudcover",
        "timezone":      "Asia/Kolkata",
        "forecast_days": 1,
    }
    try:
        r = requests.get(_BASE_URL, params=params, timeout=10)
        r.raise_for_status()
    except requests.exceptions.Timeout as exc:
        raise HTTPException(
            status_code=504,
            detail="Weather provider timed out. Please try again shortly.",
        ) from exc
    except requests.exceptions.ConnectionError as exc:
        raise HTTPException(
            status_code=502,
            detail="Could not connect to the weather provider. Please try again shortly.",
        ) from exc
    except requests.exceptions.HTTPError as exc:
        raise HTTPException(
            status_code=502,
            detail="Weather provider returned an unsuccessful response.",
        ) from exc
    except requests.exceptions.RequestException as exc:
        raise HTTPException(
            status_code=502,
            detail="Weather provider request failed. Please try again shortly.",
        ) from exc
    data = r.json()["hourly"]

    idx = _nearest_hour_index(data["time"], now)
    result = {
        "observation_time": datetime.fromisoformat(data["time"][idx]),
        "temperature":      data["temperature_2m"][idx],
        "visibility":       data["visibility"][idx],
        "wind_speed":       data["windspeed_10m"][idx],
        "precipitation":    data["precipitation"][idx],
        "cloud_cover":      data["cloudcover"][idx],
    }

    _weather_cache[airport.airport_id] = (result, now)
    return result


def get_latest_snapshot(db: Session, airport_id: int):
    return (
        db.query(WeatherSnapshot)
        .filter(WeatherSnapshot.airport_id == airport_id)
        .order_by(WeatherSnapshot.observation_time.desc())
        .first()
    )


def save_snapshot(db: Session, airport_id: int, weather: dict) -> WeatherSnapshot:
    snap = WeatherSnapshot(airport_id=airport_id, **weather)
    db.add(snap)
    db.commit()
    db.refresh(snap)
    return snap


def get_recent_snapshots(db: Session, airport_id: int, limit: int = 24):
    return (
        db.query(WeatherSnapshot)
        .filter(WeatherSnapshot.airport_id == airport_id)
        .order_by(WeatherSnapshot.observation_time.desc())
        .limit(limit)
        .all()
    )


def get_rolling_weather(
    db: Session,
    airport_id: int,
    visibility: float | None = None,
    wind_speed: float | None = None,
) -> tuple[float | None, float | None]:
    """Get 3-snapshot rolling visibility and wind averages for model inference."""
    snapshots = get_recent_snapshots(db, airport_id, 3)
    visibility_values = [snapshot.visibility for snapshot in snapshots if snapshot.visibility is not None]
    wind_values = [snapshot.wind_speed for snapshot in snapshots if snapshot.wind_speed is not None]

    if visibility is not None:
        visibility_values.insert(0, visibility)
    if wind_speed is not None:
        wind_values.insert(0, wind_speed)

    vis_roll3 = sum(visibility_values[:3]) / len(visibility_values[:3]) if visibility_values else None
    wind_roll3 = sum(wind_values[:3]) / len(wind_values[:3]) if wind_values else None
    return vis_roll3, wind_roll3
