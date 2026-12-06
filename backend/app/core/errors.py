from __future__ import annotations

from http import HTTPStatus
from typing import Any

from fastapi import FastAPI, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.core.config import settings

PROBLEM_MEDIA_TYPE = "application/problem+json"


def _status_title(status_code: int) -> str:
    try:
        return HTTPStatus(status_code).phrase
    except ValueError:
        return "Error"


def _problem_type(status_code: int) -> str:
    slug = _status_title(status_code).lower().replace(" ", "-")
    return f"https://shopmate.dev/problems/{slug}"


def problem_response(
    *,
    status_code: int,
    detail: Any,
    instance: str,
    title: str | None = None,
    type_uri: str | None = None,
    headers: dict[str, str] | None = None,
    errors: list[Any] | None = None,
) -> JSONResponse:
    body: dict[str, Any] = {
        "type": type_uri or _problem_type(status_code),
        "title": title or _status_title(status_code),
        "status": status_code,
        "detail": jsonable_encoder(detail),
        "instance": instance,
    }
    if errors is not None:
        body["errors"] = jsonable_encoder(errors)
    return JSONResponse(
        status_code=status_code,
        content=body,
        media_type=PROBLEM_MEDIA_TYPE,
        headers=headers,
    )


def register_exception_handlers(app: FastAPI) -> None:
    @app.exception_handler(StarletteHTTPException)
    async def http_exception_handler(
        request: Request, exc: StarletteHTTPException
    ) -> JSONResponse:
        return problem_response(
            status_code=exc.status_code,
            detail=exc.detail,
            instance=str(request.url.path),
            headers=getattr(exc, "headers", None),
        )

    @app.exception_handler(RequestValidationError)
    async def validation_exception_handler(
        request: Request, exc: RequestValidationError
    ) -> JSONResponse:
        return problem_response(
            status_code=422,
            title="Unprocessable Entity",
            detail="Request validation failed.",
            instance=str(request.url.path),
            errors=list(exc.errors()),
        )

    @app.exception_handler(Exception)
    async def unhandled_exception_handler(
        request: Request, exc: Exception
    ) -> JSONResponse:
        detail = (
            "An internal server error occurred."
            if settings.APP_ENV.lower() == "production"
            else f"Internal server error: {exc}"
        )
        return problem_response(
            status_code=500,
            title="Internal Server Error",
            detail=detail,
            instance=str(request.url.path),
        )
