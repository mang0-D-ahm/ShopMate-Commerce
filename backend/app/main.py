from fastapi import Depends, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import get_db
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
    auth_admin,
    auth_customer,
    storefront_cart,
    storefront_catalog,
    storefront_checkout,
)

app = FastAPI(
    title=settings.APP_NAME,
    version=settings.APP_VERSION,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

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


@app.get("/health")
def health_check() -> dict[str, str]:
    return {"status": "ok", "service": "shopmate-api"}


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
