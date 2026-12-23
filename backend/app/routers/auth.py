from datetime import timedelta
import secrets
import uuid

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy.orm import Session

from app.config import settings
from app.database import get_db
from app.models.user import AuthSession, User
from app.schemas.auth_schema import LoginRequest, PasswordChange, TokenResponse, UserOut
from app.security import (
    COOKIE_NAME, DUMMY_HASH, aware, browser_request, clear_refresh_cookie,
    create_access_token, digest, get_current_user, now_utc, password_hash,
    revoke_user_sessions, set_refresh_cookie, unauthorized, verify_password,
)

router = APIRouter(prefix="/auth", tags=["authentication"])


def token_response(user, session):
    return TokenResponse(
        access_token=create_access_token(user, session),
        expires_in=min(settings.ACCESS_TOKEN_MINUTES * 60, max(0, int((aware(session.expires_at) - now_utc()).total_seconds()))),
        user=UserOut.model_validate(user),
    )


def _handle_failed_login(db: Session, user, now):
    if user and user.is_active and not (user.locked_until and aware(user.locked_until) > now):
        if user.locked_until is not None:
            user.failed_login_attempts = 0
            user.locked_until = None
        user.failed_login_attempts += 1
        if user.failed_login_attempts >= 5:
            user.locked_until = now + timedelta(minutes=15)
        db.commit()


@router.post("/login", response_model=TokenResponse, dependencies=[Depends(browser_request)])
def login(body: LoginRequest, response: Response, db: Session = Depends(get_db)):
    if db is None:
        raise HTTPException(503, "Database unavailable")
    user = db.query(User).filter(User.email == str(body.email)).with_for_update().first()
    valid = verify_password(body.password, user.hashed_password if user else DUMMY_HASH)
    now = now_utc()
    locked = user and user.locked_until and aware(user.locked_until) > now
    if not user or not user.is_active or locked or not valid:
        _handle_failed_login(db, user, now)
        raise HTTPException(401, "Invalid email or password, or account temporarily unavailable", headers={"WWW-Authenticate": "Bearer"})
    user.failed_login_attempts = 0
    user.locked_until = None
    refresh = secrets.token_urlsafe(48)
    session = AuthSession(
        id=str(uuid.uuid4()), user_id=user.id, refresh_hash=digest(refresh),
        expires_at=now + timedelta(days=settings.REFRESH_TOKEN_DAYS),
    )
    db.add(session)
    db.commit()
    set_refresh_cookie(response, refresh, session.expires_at)
    return token_response(user, session)
    user.failed_login_attempts = 0
    user.locked_until = None
    refresh = secrets.token_urlsafe(48)
    session = AuthSession(
        id=str(uuid.uuid4()), user_id=user.id, refresh_hash=digest(refresh),
        expires_at=now + timedelta(days=settings.REFRESH_TOKEN_DAYS),
    )
    db.add(session)
    db.commit()
    set_refresh_cookie(response, refresh, session.expires_at)
    return token_response(user, session)


@router.post("/refresh", response_model=TokenResponse, dependencies=[Depends(browser_request)])
def refresh(request: Request, response: Response, db: Session = Depends(get_db)):
    raw = request.cookies.get(COOKIE_NAME)
    if not raw or len(raw) > 256:
        raise unauthorized()
    # Lock user before session, matching login/user-management/password-change order.
    found = db.query(AuthSession).filter(AuthSession.refresh_hash == digest(raw)).first()
    if not found:
        raise unauthorized()
    user = db.query(User).filter(User.id == found.user_id).with_for_update().first()
    session = db.query(AuthSession).filter(AuthSession.id == found.id).populate_existing().with_for_update().first()
    if (not user or not user.is_active or not session or session.refresh_hash != digest(raw)
            or session.revoked_at is not None or aware(session.expires_at) <= now_utc()):
        raise unauthorized()
    # Rotate the opaque refresh secret; the absolute session expiration is unchanged.
    replacement = secrets.token_urlsafe(48)
    session.refresh_hash = digest(replacement)
    db.commit()
    set_refresh_cookie(response, replacement, session.expires_at)
    return token_response(user, session)


@router.get("/me", response_model=UserOut)
def me(user: User = Depends(get_current_user)):
    return user


@router.post("/logout", status_code=204, dependencies=[Depends(browser_request)])
def logout(request: Request, response: Response, db: Session = Depends(get_db)):
    raw = request.cookies.get(COOKIE_NAME)
    if raw:
        db.query(AuthSession).filter(AuthSession.refresh_hash == digest(raw)).update(
            {AuthSession.revoked_at: now_utc()}, synchronize_session=False,
        )
        db.commit()
    clear_refresh_cookie(response)


@router.post("/password", status_code=204)
def change_password(
    body: PasswordChange, response: Response,
    current: User = Depends(get_current_user), db: Session = Depends(get_db),
):
    user = db.query(User).filter(User.id == current.id).populate_existing().with_for_update().one()
    if not verify_password(body.current_password, user.hashed_password):
        raise HTTPException(400, "Current password is incorrect")
    user.hashed_password = password_hash.hash(body.new_password)
    user.failed_login_attempts = 0
    user.locked_until = None
    revoke_user_sessions(db, user.id)
    db.commit()
    clear_refresh_cookie(response)
