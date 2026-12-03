"""Create the first super admin in any environment. Prompts for the password."""
import getpass
import sys

from sqlalchemy import select

from app import models  # noqa: F401
from app.core.db import SessionLocal
from app.core.security import hash_password
from app.modules.auth.models import Role, User
from scripts.reference_data import sync_crops, sync_rules
from scripts.seed import sync_roles

if __name__ == "__main__":
    username = sys.argv[1] if len(sys.argv) > 1 else input("Username: ").strip().lower()
    pw = getpass.getpass("Password (min 12 chars): ")
    if len(pw) < 12 or pw != getpass.getpass("Repeat: "):
        raise SystemExit("Passwords must match and be at least 12 characters.")
    with SessionLocal() as db:
        sync_roles(db)
        sync_crops(db)
        sync_rules(db)
        if db.scalar(select(User.id).where(User.username == username)):
            raise SystemExit("User exists.")
        role = db.scalar(select(Role).where(Role.code == "super_admin"))
        db.add(User(username=username, role_id=role.id, full_name=username, password_hash=hash_password(pw)))
        db.commit()
    print("Super admin created.")
