from typing import Annotated, Literal, get_args

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, StringConstraints

from services.auth import current_user
from services.turso import TursoError, execute, pipeline


router = APIRouter(
    prefix="/me",
    tags=["Account"]
)


UserID = Annotated[str, Depends(current_user)]

Chain = Literal[
    "new_world",
    "woolworths",
    "paknsave"
]

DisplayName = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True,
        min_length=1,
        max_length=80,
        pattern=r"^[^\p{Cc}]+$"
    )
]


class AccountInput(BaseModel):
    model_config = ConfigDict(extra="forbid")


class FirstLogin(AccountInput):
    display_name: DisplayName | None = None


async def account_query(*requests: dict) -> list:
    try:
        results = await pipeline([
            execute("PRAGMA foreign_keys = ON"),
            *requests
        ])

        return results[-1]["rows"]

    except (TursoError, KeyError, TypeError):
        raise HTTPException(
            status_code=503,
            detail="Account storage is temporarily unavailable."
        ) from None


@router.post("/bootstrap")
async def bootstrap(
    user_id: UserID,
    profile: FirstLogin | None = None
):
    name = profile.display_name if profile else None

    rows = await account_query(
        execute(
            """
            INSERT INTO users (id, display_name)
            VALUES (?, ?)

            ON CONFLICT(id) DO UPDATE
            SET display_name = excluded.display_name

            WHERE users.display_name IS NULL
            AND excluded.display_name IS NOT NULL
            """,
            user_id,
            name
        ),

        execute(
            """
            SELECT
                u.display_name,
                u.created_at,
                m.chain,
                m.enabled

            FROM users AS u

            LEFT JOIN user_memberships AS m
                ON m.user_id = u.id

            WHERE u.id = ?
            """,
            user_id
        )
    )

    if not rows:
        raise HTTPException(
            status_code=503,
            detail="Could not load the account."
        )

    memberships = dict.fromkeys(get_args(Chain), False)

    for _, _, chain, enabled in rows:
        key = chain.get("value")

        if key in memberships:
            memberships[key] = enabled.get("value") == "1"

    return {
        "id": user_id,
        "display_name": rows[0][0].get("value"),
        "created_at": rows[0][1]["value"],
        "memberships": memberships
    }