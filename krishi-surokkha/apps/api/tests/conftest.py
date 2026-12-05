import os

os.environ["KS_DATABASE_URL"] = "postgresql+psycopg:///krishi_test"
os.environ["KS_ENV"] = "test"
os.environ["KS_DB_SCHEMA"] = "public"
os.environ["KS_MEDIA_DIR"] = "/tmp/ks-test-media"

import pytest  # noqa: E402
from alembic import command  # noqa: E402
from alembic.config import Config  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.core import ratelimit  # noqa: E402
from app.core.db import SessionLocal  # noqa: E402
from app.main import app  # noqa: E402
from scripts.seed import DEV_PASSWORD, FARMER_PIN, seed  # noqa: E402


@pytest.fixture(scope="session", autouse=True)
def database():
    cfg = Config("alembic.ini")
    command.downgrade(cfg, "base")  # also proves migrations reverse cleanly
    command.upgrade(cfg, "head")
    with SessionLocal() as db:
        seed(db)
    yield


@pytest.fixture(autouse=True)
def _reset_limits():
    ratelimit.reset()


@pytest.fixture
def client():
    return TestClient(app)


def login(client: TestClient, username: str) -> TestClient:
    pw = FARMER_PIN if username.startswith("01") else DEV_PASSWORD
    r = client.post("/api/auth/login", json={"identifier": username, "password": pw})
    assert r.status_code == 200, r.text
    return client


@pytest.fixture
def as_user(client):
    return lambda username: login(client, username)
