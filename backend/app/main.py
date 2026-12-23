from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.routers import airports, weather, predictions, alerts, upload, metrics
from app.routers import auth, users
from app.config import settings
from app.security import get_current_user

app = FastAPI(
    title="AvianShield API",
    description="Bird-strike risk prediction platform for Indian airports",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH"],
    allow_headers=["Authorization", "Content-Type", "X-CSRF-Protection"],
)

app.include_router(auth.router)
app.include_router(users.router)
for router in (airports.router, weather.router, predictions.router, alerts.router, upload.router, metrics.router):
    app.include_router(router, dependencies=[Depends(get_current_user)])


@app.middleware("http")
async def private_responses(request, call_next):
    response = await call_next(request)
    if request.url.path not in ("/health", "/docs", "/openapi.json", "/redoc"):
        response.headers["Cache-Control"] = "no-store"
    response.headers["X-Content-Type-Options"] = "nosniff"
    return response


@app.get("/health", tags=["health"])
def health():
    return {"status": "ok", "service": "AvianShield API"}
