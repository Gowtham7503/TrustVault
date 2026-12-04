import threading
from flask_sqlalchemy import SQLAlchemy

db = SQLAlchemy()
audit_write_lock = threading.Lock()
