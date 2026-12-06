import secrets

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import get_db
from app.core.errors import problem_response, register_exception_handlers
from app.core.security import (
    CSRF_COOKIE_NAME,
    CUSTOMER_COOKIE_NAME,
    STAFF_COOKIE_NAME,
)
from app.models import (
    Order,
    Product,
    ProductVariant,
    ReturnRequest,
    SupportTicket,
    User,
    Warehouse,
)
from app.routers import (
    account,
    admin_catalog,
    admin_cms,
    admin_customers,
    admin_inventory,
    admin_orders,
    admin_reports,
    admin_returns,
    admin_support,
    admin_system,
    ai,
    auth_admin,
    auth_customer,
    storefront_cart,
    storefront_catalog,
    storefront_checkout,
)

CSRF_EXEMPT_PATHS: set[str] = {
    "/v1/auth/customer/login",
    "/v1/auth/customer/register",
    "/v1/auth/customer/forgot-password",
    "/v1/auth/customer/reset-password",
    "/v1/auth/customer/verify-email",
    "/v1/auth/admin/login",
    "/v1/auth/admin/mfa/verify",
    "/v1/store/track",
}

_is_production = settings.APP_ENV.lower() == "production"

app = FastAPI(
    title=settings.APP_NAME,
    version=settings.APP_VERSION,
    docs_url=None if _is_production else "/docs",
    redoc_url=None if _is_production else "/redoc",
    openapi_url=None if _is_production else "/openapi.json",
)

register_exception_handlers(app)


@app.middleware("http")
async def double_submit_csrf_middleware(request: Request, call_next):
    if (
        settings.CSRF_ENABLED
        and request.method.upper() in {"POST", "PUT", "PATCH", "DELETE"}
        and request.url.path not in CSRF_EXEMPT_PATHS
    ):
        has_session_cookie = bool(
            request.cookies.get(CUSTOMER_COOKIE_NAME)
            or request.cookies.get(STAFF_COOKIE_NAME)
        )
        if has_session_cookie:
            csrf_cookie = request.cookies.get(CSRF_COOKIE_NAME)
            csrf_header = request.headers.get("X-CSRF-Token")
            if (
                not csrf_cookie
                or not csrf_header
                or not secrets.compare_digest(csrf_cookie, csrf_header)
            ):
                return problem_response(
                    status_code=403,
                    detail="Missing or invalid X-CSRF-Token header.",
                    instance=str(request.url.path),
                )
    return await call_next(request)


app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth_customer.csrf_router)
app.include_router(auth_customer.router)
app.include_router(auth_admin.router)
app.include_router(storefront_catalog.router)
app.include_router(storefront_cart.router)
app.include_router(storefront_checkout.router)
app.include_router(account.router)
app.include_router(admin_catalog.router)
app.include_router(admin_inventory.router)
app.include_router(admin_orders.router)
app.include_router(admin_returns.router)
app.include_router(admin_customers.router)
app.include_router(admin_support.router)
app.include_router(admin_cms.router)
app.include_router(admin_reports.router)
app.include_router(admin_system.router)
app.include_router(ai.router)


@app.get("/health")
def health_check() -> dict[str, str]:
    return {"status": "ok", "service": "shopmate-api"}


@app.get("/healthz")
def healthz_probe() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/readyz")
def readyz_probe(db: Session = Depends(get_db)) -> dict[str, str]:
    try:
        db.execute(text("SELECT 1"))
    except Exception as exc:
        raise HTTPException(
            status_code=503,
            detail="Database readiness check failed.",
        ) from exc
    return {"status": "ready", "database": "ok"}


@app.get("/version")
def version_info() -> dict[str, str]:
    return {
        "service": "shopmate-api",
        "version": settings.APP_VERSION,
        "env": settings.APP_ENV,
    }


@app.get("/v1/health/db")
def database_health_check(db: Session = Depends(get_db)) -> dict[str, object]:
    try:
        db.execute(text("SELECT 1"))
        counts = {
            "users": db.scalar(select(func.count()).select_from(User)) or 0,
            "products": db.scalar(select(func.count()).select_from(Product)) or 0,
            "product_variants": db.scalar(
                select(func.count()).select_from(ProductVariant)
            )
            or 0,
            "warehouses": db.scalar(select(func.count()).select_from(Warehouse)) or 0,
            "orders": db.scalar(select(func.count()).select_from(Order)) or 0,
            "returns": db.scalar(select(func.count()).select_from(ReturnRequest)) or 0,
            "support_tickets": db.scalar(
                select(func.count()).select_from(SupportTicket)
            )
            or 0,
        }
    except Exception as exc:
        raise HTTPException(
            status_code=503,
            detail="Database connectivity check failed.",
        ) from exc

    return {
        "status": "ok",
        "database": "postgresql",
        "counts": counts,
    }
