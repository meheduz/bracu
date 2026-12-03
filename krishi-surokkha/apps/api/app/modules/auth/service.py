import re
from datetime import UTC, datetime

from sqlalchemy import update
from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.modules.auth.models import RefreshToken, User

PIN = re.compile(r"^\d{4,6}$")


def revoke_tokens(db: Session, user_id: int, keep_hash: str | None = None) -> None:
    q = update(RefreshToken).where(RefreshToken.user_id == user_id, RefreshToken.revoked_at.is_(None))
    if keep_hash:
        q = q.where(RefreshToken.token_hash != keep_hash)
    db.execute(q.values(revoked_at=datetime.now(UTC)))


# Frequently breached passwords of 12+ characters (ASVS 2.1.7). Kept short and offline; a full breached-password
# list (e.g. a local copy of the HIBP k-anonymity set) can replace it without changing callers.
COMMON = {
    "password1234", "password12345", "123456789012", "1234567890123", "qwertyuiop12", "qwerty123456", "iloveyou1234",
    "administrator", "admin1234567", "krishi123456", "krishisurokkha", "bangladesh123", "bangladesh1971", "abcdefghijkl",
    "111111111111", "000000000000", "passwordpassword", "welcome12345", "letmein12345", "1q2w3e4r5t6y",
}


def check_password_policy(user_role: str, password: str, field: str = "password") -> None:
    """Farmers use a 4–6 digit PIN (keypad-friendly); everyone else needs 10+ characters."""
    if user_role == "farmer":
        if not PIN.match(password):
            raise AppError(422, "weak_password", "পিন ৪ থেকে ৬ অঙ্কের হতে হবে।", "PIN must be 4 to 6 digits.", {field: "PIN must be 4 to 6 digits."}, {field: "পিন ৪ থেকে ৬ অঙ্কের হতে হবে।"})
    elif len(password) < 12:
        raise AppError(422, "weak_password", "পাসওয়ার্ড কমপক্ষে ১২ অক্ষরের হতে হবে।", "Password must be at least 12 characters.", {field: "Password must be at least 12 characters."}, {field: "পাসওয়ার্ড কমপক্ষে ১২ অক্ষরের হতে হবে।"})
    elif password.lower() in COMMON or len(set(password)) < 4:
        raise AppError(422, "weak_password", "এই পাসওয়ার্ডটি খুব সহজে অনুমান করা যায়।", "This password is too easy to guess.", {field: "This password is too easy to guess."}, {field: "এই পাসওয়ার্ডটি খুব সহজে অনুমান করা যায়।"})


def set_password(db: Session, user: User, hashed: str, must_change: bool) -> None:
    user.password_hash = hashed
    user.must_change_password = must_change
