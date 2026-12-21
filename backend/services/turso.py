import os
import httpx


class TursoError(Exception):
    pass


def execute(sql: str, *params: str | int | None) -> dict:
    args = []

    for value in params:
        if value is None:
            args.append({
                "type": "null"
            })

        elif isinstance(value, int):
            args.append({
                "type": "integer",
                "value": str(int(value))
            })

        else:
            args.append({
                "type": "text",
                "value": value
            })

    return {
        "type": "execute",
        "stmt": {
            "sql": sql,
            "args": args
        }
    }


async def pipeline(requests: list[dict]) -> list[dict]:
    url = os.getenv("TURSO_DATABASE_URL", "").strip()
    token = os.getenv("TURSO_AUTH_TOKEN", "").strip()

    url = url.replace("libsql://", "https://", 1).rstrip("/")

    if not token or not url.startswith("https://"):
        raise TursoError("Missing database settings")

    try:
        async with httpx.AsyncClient(timeout=12.0) as client:
            response = await client.post(
                f"{url}/v2/pipeline",
                headers={
                    "Authorization": f"Bearer {token}"
                },
                json={
                    "requests": requests + [{"type": "close"}]
                }
            )

            response.raise_for_status()
            results = response.json()["results"]

        if len(results) != len(requests) + 1 or any(
            result.get("type") != "ok"
            for result in results
        ):
            raise TursoError("Database statement failed")

        return [
            result["response"]["result"]
            for result in results[:-1]
        ]

    except (httpx.HTTPError, ValueError, KeyError, TypeError) as exc:
        raise TursoError("Database request failed") from exc