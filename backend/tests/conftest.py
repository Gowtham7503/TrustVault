import tempfile
import shutil
import pytest
from app import create_app
from app.config import TestConfig
from app.extensions import db


@pytest.fixture
def app():
    upload_dir = tempfile.mkdtemp(prefix="trustvault_test_uploads_")

    class LocalTestConfig(TestConfig):
        UPLOAD_DIR = upload_dir
        SEED_ADMIN_EMAIL = "admin@trustvault.test"
        SEED_ADMIN_PASSWORD = "AdminPassword123!"
        SEED_ADMIN_NAME = "Test Admin"

    application = create_app(LocalTestConfig)
    yield application

    with application.app_context():
        db.session.remove()
        db.drop_all()
    shutil.rmtree(upload_dir, ignore_errors=True)


@pytest.fixture
def client(app):
    return app.test_client()


def register_user(app, email: str, password: str = "StrongPass123!", full_name: str = "Test User"):
    c = app.test_client()
    res = c.post(
        "/api/auth/register",
        json={"email": email, "password": password, "full_name": full_name},
    )
    assert res.status_code == 201, res.get_json()
    return c, res.get_json()["user"]


def login_user(app, email: str, password: str):
    c = app.test_client()
    res = c.post("/api/auth/login", json={"email": email, "password": password})
    return c, res
