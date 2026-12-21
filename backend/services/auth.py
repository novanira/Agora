import os
from functools import lru_cache

import httpx

from descope import AuthException, DescopeClient
from descope.exceptions import RateLimitException
from fastapi import Depends, HTTPException
from fastapi.security import (
    HTTPAuthorizationCredentials,
    HTTPBearer,
)
from jwt.exceptions import PyJWTError


bearer = HTTPBearer(auto_error=False)


@lru_cache(maxsize=1)
def descope_client(project_id: str) -> DescopeClient:
    return DescopeClient(
        project_id=project_id,
        timeout_seconds=8,
    )


def current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer),
) -> str:

    if not credentials:
        raise HTTPException(
            status_code=401,
            detail="Authentication required",
            headers={"WWW-Authenticate": "Bearer"},
        )

    project_id = os.getenv("DESCOPE_PROJECT_ID")

    if not project_id:
        raise HTTPException(
            status_code=503,
            detail="Authentication is not configured",
        )

    try:
        claims = descope_client(project_id).validate_session(
            session_token=credentials.credentials,
        )

    except (httpx.HTTPError, RateLimitException):
        raise HTTPException(
            status_code=503,
            detail="Authentication service unavailable",
        ) from None

    except (AuthException, PyJWTError, TypeError, ValueError):
        raise HTTPException(
            status_code=401,
            detail="Invalid or expired session",
            headers={"WWW-Authenticate": "Bearer"},
        ) from None

    user_id = claims.get("sub")

    if (
        claims.get("projectId") != project_id
        or claims.get("drn") != "DS"
        or not claims.get("exp")
        or not isinstance(user_id, str)
        or not user_id.strip()
    ):
        raise HTTPException(
            status_code=401,
            detail="Invalid session",
            headers={"WWW-Authenticate": "Bearer"},
        )

    return user_id