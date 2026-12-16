"""Single-administrator credentials and signed, expiring access tokens."""
from datetime import datetime, timedelta, timezone
from threading import Lock
from time import monotonic, time

from jose import jwt
from jose.exceptions import JWTError
from passlib.hash import pbkdf2_sha256

from settings import required

ADMIN_USERNAME = required("ADMIN_USERNAME")
_PASSWORD_HASH = required("ADMIN_PASSWORD_HASH")
SECRET_KEY = required("JWT_SECRET_KEY")
if not ADMIN_USERNAME.strip() or len(SECRET_KEY.encode()) < 32:
    raise ValueError("Set ADMIN_USERNAME and a JWT_SECRET_KEY of at least 32 bytes")
if not pbkdf2_sha256.from_string(_PASSWORD_HASH).checksum:
    raise ValueError("Set ADMIN_PASSWORD_HASH to a complete PBKDF2-SHA256 hash")

ALGORITHM = "HS256"
SESSION_SECONDS = 2 * 60 * 60


def valid_credentials(username: str, password: str) -> bool:
    password_matches = pbkdf2_sha256.verify(password, _PASSWORD_HASH)
    return password_matches and username == ADMIN_USERNAME


def create_token(username: str) -> str:
    if username != ADMIN_USERNAME:
        raise ValueError("Invalid administrator subject")
    expiry = datetime.now(timezone.utc) + timedelta(seconds=SESSION_SECONDS)
    return jwt.encode({"sub": username, "exp": expiry}, SECRET_KEY, algorithm=ALGORITHM)


def decode_token(token: str) -> dict:
    claims = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM],
                        options={"require_exp": True, "require_sub": True})
    if claims.get("sub") != ADMIN_USERNAME or type(claims.get("exp")) is not int or claims["exp"] <= time():
        raise JWTError("Invalid token claims")
    return claims


class LoginThrottle:
    """Bound failed attempts globally in one application process, including concurrent calls."""
    def __init__(self, limit=5, window=60, clock=monotonic):
        self.limit = limit
        self.window = window
        self.clock = clock
        self.lock = Lock()
        self.failures = 0
        self.until = 0

    def attempt(self, check):
        # Serialize verification so parallel requests cannot bypass the limit.
        with self.lock:
            now = self.clock()
            if now >= self.until:
                self.failures = 0
                self.until = now + self.window
            if self.failures >= self.limit:
                return None, max(1, int(self.until - now + 0.999))
            if check():
                self.failures = 0
                self.until = 0
                return True, 0
            self.failures += 1
            return False, 0


login_throttle = LoginThrottle()
