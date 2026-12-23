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
        if db.query(User).filter(User.email == str(body.email)).first():
            raise SystemExit("Account already exists; no changes made")
        db.add(User(email=str(body.email), hashed_password=password_hash.hash(body.password), role="admin"))
        db.commit()
    print("Administrator created. Sign in with the credentials you supplied.")


if __name__ == "__main__":
    main()
