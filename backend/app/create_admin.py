"""Create an administrator interactively: python -m app.create_admin."""
from getpass import getpass

from pydantic import ValidationError

from app.database import SessionLocal
from app.models.user import User
from app.schemas.auth_schema import UserCreate
from app.security import password_hash


def main():
    email = input("Administrator email: ").strip()
    password = getpass("Password (12-128 characters): ")
    if password != getpass("Confirm password: "):
        raise SystemExit("Passwords do not match")
    try:
        body = UserCreate(email=email, password=password, role="admin")
    except ValidationError:
        raise SystemExit("Enter a valid email and a password of 12-128 characters")
    with SessionLocal() as db:
        user = db.query(User).filter(User.email == str(body.email)).first()
        if user:
            confirm = input("Account exists. Reset this account's password? [y/N]: ").strip().lower()
            if confirm != "y":
                raise SystemExit("No changes made")
            user.hashed_password = password_hash.hash(body.password)
            user.role = "admin"
            user.is_active = True
            user.failed_login_attempts = 0
            user.locked_until = None
        else:
            db.add(User(email=str(body.email), hashed_password=password_hash.hash(body.password), role="admin"))
        db.commit()
    print("Administrator credentials are ready. Sign in with the credentials you supplied.")


if __name__ == "__main__":
    main()
