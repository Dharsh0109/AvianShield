"""Password hashing, strict JWT verification, and database-backed authorization."""
from datetime import datetime, timedelta, timezone
import hmac
import secrets
import uuid

import jwt
from fastapi import Depends, HTTPException, Request, Response
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pwdlib import PasswordHash
from sqlalchemy.orm import Session

from app.config import settings
from app.database import get_db
from app.models.user import AuthSession, User

password_hash = PasswordHash.recommended()
DUMMY_HASH = password_hash.hash(secrets.token_urlsafe(32))
bearer = HTTPBearer(auto_error=False)
COOKIE_NAME = "avianshield_refresh"


def now_utc():
    return datetime.now(timezone.utc)


def aware(value):
    return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value


def unauthorized():
    return HTTPException(401, "Invalid or expired session", headers={"WWW-Authenticate": "Bearer"})


def verify_password(password: str, hashed: str) -> bool:
    try:
        return password_hash.verify(password, hashed)
    except (ValueError, TypeError):
        return False


def digest(token: str) -> str:
    return hmac.new(settings.SECRET_KEY.get_secret_value().encode(), token.encode(), "sha256").hexdigest()


def create_access_token(user: User, session: AuthSession) -> str:
    now = now_utc()
    return jwt.encode({
        "sub": str(user.id), "role": user.role, "sid": session.id,
        "jti": str(uuid.uuid4()), "type": "access",
        "iat": now, "nbf": now,
        "exp": min(now + timedelta(minutes=settings.ACCESS_TOKEN_MINUTES), aware(session.expires_at)),
        "iss": settings.JWT_ISSUER, "aud": settings.JWT_AUDIENCE,
    }, settings.SECRET_KEY.get_secret_value(), algorithm="HS256")


def get_current_user(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer),
    db: Session = Depends(get_db),
) -> User:
    if credentials is None:
        raise unauthorized()
    try:
        payload = jwt.decode(
            credentials.credentials, settings.SECRET_KEY.get_secret_value(), algorithms=["HS256"],
            issuer=settings.JWT_ISSUER, audience=settings.JWT_AUDIENCE,
            options={"require": ["sub", "role", "sid", "jti", "type", "iat", "nbf", "exp", "iss", "aud"]},
        )
        if payload["type"] != "access" or not isinstance(payload["sid"], str):
            raise unauthorized()
        user_id = int(payload["sub"])
    except (jwt.InvalidTokenError, ValueError, TypeError):
        raise unauthorized()
    user = db.get(User, user_id)
    session = db.get(AuthSession, payload["sid"])
    if (not user or not user.is_active or not session or session.user_id != user.id
            or session.revoked_at is not None or aware(session.expires_at) <= now_utc()
            or payload["role"] != user.role):
        raise unauthorized()
    request.state.auth_session = session
    return user


def require_roles(*roles: str):
    def check(user: User = Depends(get_current_user)):
        if user.role not in roles:
            raise HTTPException(403, "You do not have permission for this action")
        return user
    return check


def browser_request(request: Request):
    """Cookie-auth endpoints require a non-simple header and a trusted browser origin."""
    origin = request.headers.get("origin")
    if request.headers.get("X-CSRF-Protection") != "1" or (origin and origin not in settings.CORS_ORIGINS):
        raise HTTPException(403, "Untrusted authentication request")


def set_refresh_cookie(response: Response, token: str, expires_at: datetime):
    response.set_cookie(
        COOKIE_NAME, token, httponly=True, secure=settings.COOKIE_SECURE,
        samesite=settings.COOKIE_SAMESITE, path="/",
        max_age=max(0, int((aware(expires_at) - now_utc()).total_seconds())),
    )
    response.headers["Cache-Control"] = "no-store"


def clear_refresh_cookie(response: Response):
    response.delete_cookie(
        COOKIE_NAME, path="/", secure=settings.COOKIE_SECURE,
        httponly=True, samesite=settings.COOKIE_SAMESITE,
    )
    response.headers["Cache-Control"] = "no-store"


def revoke_user_sessions(db: Session, user_id: int):
    db.query(AuthSession).filter(AuthSession.user_id == user_id, AuthSession.revoked_at.is_(None)).update(
        {AuthSession.revoked_at: now_utc()}, synchronize_session="fetch",
    )
