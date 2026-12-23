from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.user import User
from app.schemas.auth_schema import UserCreate, UserOut, UserUpdate
from app.security import password_hash, require_roles, revoke_user_sessions

admin_only = require_roles("admin")
router = APIRouter(prefix="/users", tags=["users"], dependencies=[Depends(admin_only)])


@router.get("", response_model=list[UserOut])
def list_users(offset: int = Query(0, ge=0), limit: int = Query(100, ge=1, le=200), db: Session = Depends(get_db)):
    return db.query(User).order_by(User.id).offset(offset).limit(limit).all()


@router.post("", response_model=UserOut, status_code=201)
def create_user(body: UserCreate, db: Session = Depends(get_db)):
    user = User(email=str(body.email), hashed_password=password_hash.hash(body.password), role=body.role)
    db.add(user)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "An account with this email already exists")
    db.refresh(user)
    return user


@router.patch("/{user_id}", response_model=UserOut)
def update_user(
    user_id: int, body: UserUpdate, current: User = Depends(admin_only), db: Session = Depends(get_db),
):
    user = db.query(User).filter(User.id == user_id).with_for_update().first()
    if not user:
        raise HTTPException(404, "User not found")
    if user.id == current.id and (body.is_active is False or (body.role is not None and body.role != "admin")):
        raise HTTPException(409, "You cannot disable or demote your own administrator account")
    changed = False
    for field in ("role", "is_active"):
        value = getattr(body, field)
        if value is not None and value != getattr(user, field):
            setattr(user, field, value)
            changed = True
    if body.password is not None:
        user.hashed_password = password_hash.hash(body.password)
        user.failed_login_attempts = 0
        user.locked_until = None
        changed = True
    if changed:
        revoke_user_sessions(db, user.id)
    db.commit()
    db.refresh(user)
    return user
