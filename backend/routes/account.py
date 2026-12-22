from typing import Annotated, Literal, get_args

from fastapi import APIRouter, Depends, HTTPException
from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    StrictBool,
    StringConstraints
)

from services.auth import current_user
from services.turso import (
    TursoError,
    execute,
    pipeline,
    transaction
)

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

class AccountUpdate(AccountInput):
    display_name: DisplayName | None = None

    memberships: dict[Chain, StrictBool] = Field(
        default_factory=dict,
        min_length=1
    )


async def account_query(
    user_id: str,
    *writes: dict,
    atomic: bool = False
) -> dict:

    statements = [
        *writes,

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
    ]

    try:
        if atomic:
            results = await transaction(statements)

        else:
            results = await pipeline([
                execute("PRAGMA foreign_keys = ON"),
                *statements
            ])

        rows = results[-1]["rows"]

    except (TursoError, KeyError, TypeError, IndexError):
        raise HTTPException(
            status_code=503,
            detail="Account storage is temporarily unavailable."
        ) from None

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


@router.post("/bootstrap")
async def bootstrap(
    user_id: UserID,
    profile: FirstLogin | None = None
):
    name = profile.display_name if profile else None

    return await account_query(
        user_id,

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
        )
    )


@router.patch("")
async def update_account(
    user_id: UserID,
    changes: AccountUpdate
):
    writes = []

    if "display_name" in changes.model_fields_set:

        if changes.display_name is None:
            raise HTTPException(
                status_code=422,
                detail="A display name is required."
            )

        writes.append(
            execute(
                """
                UPDATE users
                SET display_name = ?

                WHERE id = ?
                AND display_name IS NOT ?
                """,
                changes.display_name,
                user_id,
                changes.display_name
            )
        )

    for chain, enabled in changes.memberships.items():

        writes.append(
            execute(
                """
                INSERT INTO user_memberships (
                    user_id,
                    chain,
                    enabled
                )
                VALUES (?, ?, ?)

                ON CONFLICT(user_id, chain) DO UPDATE
                SET enabled = excluded.enabled

                WHERE user_memberships.enabled
                    != excluded.enabled
                """,
                user_id,
                chain,
                int(enabled)
            )
        )

    if not writes:
        raise HTTPException(
            status_code=422,
            detail="No changes supplied."
        )

    return await account_query(
        user_id,
        *writes,
        atomic=True
    )