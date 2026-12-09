import os
from contextlib import asynccontextmanager
import asyncpg
from fastapi import FastAPI, HTTPException, Response
from pydantic import BaseModel, Field
from prometheus_client import Counter, generate_latest, CONTENT_TYPE_LATEST

RESERVATION_COUNTER = Counter(
    "meridian_inventory_reservations_total",
    "Inventory reservation outcomes",
    ["outcome"],
)


def build_dsn() -> str:
    host = os.getenv("POSTGRES_HOST", "postgres")
    port = os.getenv("POSTGRES_PORT", "5432")
    db = os.getenv("POSTGRES_DB", "meridian")
    user = os.getenv("POSTGRES_USER", "meridian_app")
    password = os.getenv("POSTGRES_PASSWORD", "")
    sslmode = os.getenv("POSTGRES_SSLMODE", "prefer")
    return f"postgresql://{user}:{password}@{host}:{port}/{db}?sslmode={sslmode}"


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.pool = await asyncpg.create_pool(
        dsn=build_dsn(),
        min_size=2,
        max_size=15,
        command_timeout=5.0,
    )
    yield
    await app.state.pool.close()


app = FastAPI(title="Meridian Inventory Service", version="1.0.0", lifespan=lifespan)


class ReserveRequest(BaseModel):
    order_id: str = Field(..., min_length=4, max_length=64)
    sku: str = Field(..., pattern=r"^[A-Z0-9-]{4,40}$")
    quantity: int = Field(..., ge=1, le=10000)


class RestockRequest(BaseModel):
    sku: str = Field(..., pattern=r"^[A-Z0-9-]{4,40}$")
    delta: int = Field(..., ge=1, le=100000)


@app.get("/healthz")
async def healthz():
    return {"status": "ok", "service": "inventory-python"}


@app.get("/readyz")
async def readyz():
    async with app.state.pool.acquire() as conn:
        await conn.fetchval("SELECT 1")
    return {"status": "ready"}


@app.get("/metrics")
async def metrics():
    return Response(content=generate_latest(), media_type=CONTENT_TYPE_LATEST)


@app.get("/api/inventory")
async def list_stock():
    async with app.state.pool.acquire() as conn:
        rows = await conn.fetch(
            """
            SELECT sku, available_qty, reserved_qty, reorder_point, version, updated_at
            FROM inventory.stock
            ORDER BY sku ASC
            """
        )
        return [dict(row) for row in rows]


@app.post("/api/inventory/reserve")
async def reserve_stock(req: ReserveRequest):
    async with app.state.pool.acquire() as conn:
        async with conn.transaction():
            row = await conn.fetchrow(
                """
                SELECT available_qty, reserved_qty
                FROM inventory.stock
                WHERE sku = $1
                FOR UPDATE
                """,
                req.sku,
            )
            if not row:
                RESERVATION_COUNTER.labels(outcome="not_found").inc()
                raise HTTPException(status_code=404, detail="SKU not found in inventory")
            if row["available_qty"] < req.quantity:
                RESERVATION_COUNTER.labels(outcome="insufficient").inc()
                raise HTTPException(status_code=409, detail="Insufficient stock available")

            updated = await conn.fetchrow(
                """
                UPDATE inventory.stock
                SET available_qty = available_qty - $1,
                    reserved_qty = reserved_qty + $1,
                    version = version + 1,
                    updated_at = NOW()
                WHERE sku = $2
                RETURNING sku, available_qty, reserved_qty, version
                """,
                req.quantity,
                req.sku,
            )
            res_id = await conn.fetchval(
                """
                INSERT INTO inventory.reservations (order_id, sku, quantity, status)
                VALUES ($1, $2, $3, 'RESERVED')
                RETURNING reservation_id::text
                """,
                req.order_id,
                req.sku,
                req.quantity,
            )
            RESERVATION_COUNTER.labels(outcome="reserved").inc()
            return {"reservation_id": res_id, **dict(updated)}


@app.post("/api/inventory/release")
async def release_stock(req: ReserveRequest):
    async with app.state.pool.acquire() as conn:
        async with conn.transaction():
            updated = await conn.fetchrow(
                """
                UPDATE inventory.stock
                SET available_qty = available_qty + $1,
                    reserved_qty = GREATEST(0, reserved_qty - $1),
                    version = version + 1,
                    updated_at = NOW()
                WHERE sku = $2
                RETURNING sku, available_qty, reserved_qty, version
                """,
                req.quantity,
                req.sku,
            )
            if not updated:
                raise HTTPException(status_code=404, detail="SKU not found")
            await conn.execute(
                """
                UPDATE inventory.reservations
                SET status = 'RELEASED'
                WHERE order_id = $1 AND sku = $2
                """,
                req.order_id,
                req.sku,
            )
            return dict(updated)


@app.post("/api/inventory/restock")
async def restock(req: RestockRequest):
    async with app.state.pool.acquire() as conn:
        updated = await conn.fetchrow(
            """
            INSERT INTO inventory.stock (sku, available_qty, reserved_qty, reorder_point)
            VALUES ($1, $2, 0, 15)
            ON CONFLICT (sku) DO UPDATE
            SET available_qty = inventory.stock.available_qty + EXCLUDED.available_qty,
                version = inventory.stock.version + 1,
                updated_at = NOW()
            RETURNING sku, available_qty, reserved_qty, reorder_point, version
            """,
            req.sku,
            req.delta,
        )
        return dict(updated)
