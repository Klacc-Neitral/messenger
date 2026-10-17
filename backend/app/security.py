from datetime import datetime, timezone
from uuid import UUID, uuid4

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError

from app.config import Settings


password_hasher = PasswordHasher()
dummy_hash = password_hasher.hash("несуществующий-пользователь")


def hash_password(password: str) -> str:
    return password_hasher.hash(password)


def verify_password(password: str, hashed: str) -> bool:
    try:
        return password_hasher.verify(hashed, password)
    except (VerificationError, InvalidHashError):
        return False


def create_token(user_id: UUID, token_type: str, settings: Settings) -> str:
    now = int(datetime.now(timezone.utc).timestamp())
    lifetime = settings.access_seconds if token_type == "access" else settings.refresh_seconds
    return jwt.encode({
        "sub": str(user_id), "type": token_type, "iat": now, "exp": now + lifetime,
        "iss": settings.jwt_issuer, "aud": settings.jwt_audience, "jti": str(uuid4()),
    }, settings.jwt_secret, algorithm="HS256")


def decode_token(token: str, token_type: str, settings: Settings) -> dict:
    claims = jwt.decode(
        token, settings.jwt_secret, algorithms=["HS256"],
        issuer=settings.jwt_issuer, audience=settings.jwt_audience,
        options={"require": ["sub", "type", "iat", "exp", "iss", "aud"], "verify_iat": False},
    )
    # Небольшая коррекция часов допустима для iat, но срок exp проверяется строго.
    if type(claims["iat"]) is not int:
        raise jwt.InvalidIssuedAtError("iat должен быть целым числом")
    if claims["iat"] > datetime.now(timezone.utc).timestamp() + 5:
        raise jwt.ImmatureSignatureError("iat слишком далеко в будущем")
    if claims["type"] != token_type:
        raise jwt.InvalidTokenError("Неверный тип токена")
    try:
        UUID(claims["sub"])
    except (ValueError, TypeError, AttributeError) as error:
        raise jwt.InvalidTokenError("Некорректный пользователь токена") from error
    return claims
