from collections import defaultdict
from datetime import date, datetime, timedelta
from statistics import median
from zoneinfo import ZoneInfo

from fastapi import Depends, FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import select
from sqlalchemy.orm import Session

from . import models, schemas
from .catalog import CATALOG_ORDER, CATALOG_PRODUCTS, CYLINDER_SIZES, sync_catalog
from .chat_history import extract_order_signals, normalize_phone
from .database import SessionLocal, get_db, initialize_database, settings

initialize_database()
app = FastAPI(title="Flame Gas Agency Sales API", version="1.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=[settings.frontend_origin],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def agency_today() -> date:
    return datetime.now(ZoneInfo("Asia/Kolkata")).date()


def customer_segment(order_dates: list[date], today: date) -> str:
    last_order = max(order_dates, default=None)
    if not last_order:
        return "New"
    if last_order and (today - last_order).days >= 30:
        return "Dormant"
    if len(order_dates) == 1:
        return "One-time"
    return "Regular"


@app.on_event("startup")
def ensure_catalog():
    with SessionLocal() as db:
        sync_catalog(db)
        db.commit()


def order_out(order: models.Order, products: dict[int, models.Product] | None = None) -> dict:
    items = [
        {
            "product_id": item.product_id,
            "gas_type": item.product.gas_type,
            "size_kg": item.product.size_kg,
            "quantity": item.quantity,
            "label": f"{item.product.gas_type} · {item.product.size_kg} kg",
        }
        for item in order.items
    ]
    if not items and products:
        items = [
            {
                "product_id": product_id,
                "gas_type": products[product_id].gas_type,
                "size_kg": products[product_id].size_kg,
                "quantity": quantity,
                "label": f"{products[product_id].gas_type} · {products[product_id].size_kg} kg",
            }
            for product_id, quantity in order_line_values(order, products)
        ]
    return {
        "id": order.id,
        "customer_id": order.customer_id,
        "customer_name": order.customer.name,
        "order_date": order.order_date,
        "note": order.note,
        "items": items,
    }


def order_line_values(order: models.Order, products: dict[int, models.Product]):
    if order.items:
        return [
            (item.product_id, item.quantity)
            for item in order.items
            if products[item.product_id].size_kg in CYLINDER_SIZES
        ]
    fallback = {
        product.size_kg: product.id
        for product in products.values()
        if product.gas_type == "LPG"
    }
    return [
        (fallback[size], quantity)
        for size, quantity in (
            (12, order.qty_12kg),
            (17, order.qty_17kg),
        )
        if quantity and size in fallback
    ]


def chat_activity_by_customer(
    customers: list[models.Customer],
    messages: list[models.WhatsAppMessage],
) -> dict[int, dict[date, set[int]]]:
    customer_ids = {
        phone: customer.id
        for customer in customers
        if (phone := normalize_phone(customer.phone or "")) is not None
    }
    activity: dict[int, dict[date, set[int]]] = defaultdict(lambda: defaultdict(set))
    for message in messages:
        for phone, sizes in extract_order_signals(message.body).items():
            customer_id = customer_ids.get(phone)
            if customer_id is not None:
                activity[customer_id][message.sent_at.date()].update(sizes)
    return activity


@app.get("/api/health")
def health():
    return {"status": "ok"}


@app.get("/api/products", response_model=list[schemas.ProductOut])
def list_products(db: Session = Depends(get_db)):
    products = [
        product
        for product in db.scalars(
            select(models.Product)
        ).all()
        if (product.gas_type, product.size_kg) in CATALOG_PRODUCTS
    ]
    by_key = {(product.gas_type, product.size_kg): product for product in products}
    return [by_key[key] for key in CATALOG_ORDER if key in by_key]


@app.post("/api/products", response_model=schemas.ProductOut, status_code=201)
def create_product(payload: schemas.ProductCreate, db: Session = Depends(get_db)):
    gas_type = payload.gas_type.strip()
    if not gas_type:
        raise HTTPException(422, "Gas type cannot be blank")
    if (gas_type, payload.size_kg) not in CATALOG_PRODUCTS:
        raise HTTPException(422, "That gas product is not in the active catalog")
    existing = db.scalar(select(models.Product).where(
        models.Product.gas_type == gas_type,
        models.Product.size_kg == payload.size_kg,
    ))
    if existing:
        raise HTTPException(409, "That gas type and cylinder size already exist")
    product = models.Product(gas_type=gas_type, size_kg=payload.size_kg)
    db.add(product)
    db.commit()
    db.refresh(product)
    return product


@app.get("/api/customers", response_model=list[schemas.CustomerSummary])
def list_customers(db: Session = Depends(get_db)):
    customers = db.scalars(select(models.Customer).order_by(models.Customer.name)).all()
    messages = db.scalars(select(models.WhatsAppMessage)).all()
    chat_activity = chat_activity_by_customer(customers, messages)
    today = agency_today()
    result = []
    for customer in customers:
        dates = sorted(o.order_date for o in customer.orders)
        last = dates[-1] if dates else None
        chat_dates = chat_activity.get(customer.id, {})
        activity_dates = sorted(set(dates) | set(chat_dates))
        segment = customer_segment(activity_dates, today)
        result.append({
            "id": customer.id,
            "name": customer.name,
            "phone": customer.phone,
            "last_order_date": last,
            "last_chat_activity": max(chat_dates, default=None),
            "order_count": len(dates),
            "chat_signals": len(chat_dates),
            "segment": segment,
        })
    return result


@app.post("/api/customers", response_model=schemas.CustomerOut, status_code=201)
def create_customer(payload: schemas.CustomerCreate, db: Session = Depends(get_db)):
    customer = models.Customer(**payload.model_dump())
    db.add(customer)
    db.commit()
    db.refresh(customer)
    return customer


@app.get("/api/orders", response_model=list[schemas.OrderOut])
def list_orders(
    from_date: date | None = Query(default=None),
    to_date: date | None = Query(default=None),
    db: Session = Depends(get_db),
):
    query = select(models.Order).order_by(models.Order.order_date.desc(), models.Order.id.desc())
    if from_date:
        query = query.where(models.Order.order_date >= from_date)
    if to_date:
        query = query.where(models.Order.order_date <= to_date)
    products = {
        product.id: product
        for product in db.scalars(select(models.Product)).all()
    }
    return [order_out(order, products) for order in db.scalars(query).all()]


@app.post("/api/orders", response_model=schemas.OrderOut, status_code=201)
def create_order(payload: schemas.OrderCreate, db: Session = Depends(get_db)):
    requested_items = [(item.product_id, item.quantity) for item in payload.items]
    if not requested_items:
        raise HTTPException(422, "Add at least one cylinder to the order")
    customer = db.get(models.Customer, payload.customer_id)
    if customer is None:
        raise HTTPException(404, "Customer not found")
    product_ids = [product_id for product_id, _ in requested_items]
    if len(product_ids) != len(set(product_ids)):
        raise HTTPException(422, "Each gas product can only appear once per order")
    products = {
        product.id: product
        for product in db.scalars(
            select(models.Product).where(models.Product.id.in_(product_ids))
        ).all()
    }
    if len(products) != len(product_ids):
        raise HTTPException(404, "A gas product was not found")
    if any((product.gas_type, product.size_kg) not in CATALOG_PRODUCTS for product in products.values()):
        raise HTTPException(422, "Only products in the active catalog can be ordered")
    order = models.Order(
        customer_id=payload.customer_id,
        order_date=payload.order_date,
        note=payload.note,
        total_amount=0,
        total_cost=0,
    )
    order.items = [
        models.OrderItem(
            product_id=product_id,
            quantity=quantity,
            unit_selling_price=0,
            unit_cost_price=0,
        )
        for product_id, quantity in requested_items
    ]
    db.add(order)
    db.commit()
    db.refresh(order)
    return order_out(order, products)


@app.get("/api/dashboard", response_model=schemas.DashboardOut)
def dashboard(db: Session = Depends(get_db)):
    today = agency_today()
    week_start = today - timedelta(days=today.weekday())
    next_week_start = week_start + timedelta(days=7)
    all_orders = db.scalars(select(models.Order).order_by(models.Order.order_date)).all()
    customers = db.scalars(select(models.Customer)).all()
    messages = db.scalars(select(models.WhatsAppMessage)).all()
    chat_activity = chat_activity_by_customer(customers, messages)
    products = {
        product.id: product
        for product in db.scalars(select(models.Product)).all()
    }

    history: dict[int, dict[date, dict[int, int]]] = defaultdict(
        lambda: defaultdict(lambda: defaultdict(int))
    )
    actual_order_dates: dict[int, set[date]] = defaultdict(set)
    actual_orders_by_date: dict[date, int] = defaultdict(int)
    for order in all_orders:
        actual_order_dates[order.customer_id].add(order.order_date)
        actual_orders_by_date[order.order_date] += 1
        for product_id, quantity in order_line_values(order, products):
            size = products[product_id].size_kg
            history[order.customer_id][order.order_date][size] += quantity

    chat_signals_by_date: dict[date, set[int]] = defaultdict(set)
    total_chat_signals = 0
    for customer_id, dates in chat_activity.items():
        total_chat_signals += len(dates)
        for signal_date, sizes in dates.items():
            if signal_date in actual_order_dates[customer_id]:
                continue
            chat_signals_by_date[signal_date].add(customer_id)
            for size in sizes:
                history[customer_id][signal_date][size] = max(
                    1, history[customer_id][signal_date][size]
                )

    forecast = {
        key: {
            "orders": 0,
            "cylinders": 0,
            "sizes": {str(size): 0 for size in CYLINDER_SIZES},
            "customers": [],
        }
        for key in ("today", "tomorrow", "this_week", "next_week")
    }
    customers_by_id = {customer.id: customer for customer in customers}
    for customer_id, customer_history in history.items():
        dates = sorted(customer_history)
        if len(dates) < 2:
            continue
        gaps = [(later - earlier).days for earlier, later in zip(dates, dates[1:])]
        gaps = [gap for gap in gaps if gap > 0]
        if not gaps:
            continue
        interval = max(1, round(median(gaps)))
        due = dates[-1] + timedelta(days=interval)
        while due < today:
            due += timedelta(days=interval)
        if due > next_week_start + timedelta(days=6):
            continue
        basket = customer_history[dates[-1]]
        prediction_keys = []
        if due == today:
            prediction_keys.append("today")
        elif due == today + timedelta(days=1):
            prediction_keys.append("tomorrow")
        if week_start <= due <= week_start + timedelta(days=6):
            prediction_keys.append("this_week")
        if next_week_start <= due <= next_week_start + timedelta(days=6):
            prediction_keys.append("next_week")
        for key in prediction_keys:
            forecast[key]["orders"] += 1
            cylinders = sum(basket.values())
            forecast[key]["cylinders"] += cylinders
            for size, quantity in basket.items():
                forecast[key]["sizes"][str(size)] += quantity
            customer = customers_by_id[customer_id]
            forecast[key]["customers"].append({
                "customer_id": customer.id,
                "name": customer.name,
                "phone": customer.phone,
                "expected_date": due,
                "last_activity": dates[-1],
                "interval_days": interval,
                "activity_count": len(dates),
                "activity_source": (
                    "Recorded order"
                    if dates[-1] in actual_order_dates[customer_id]
                    else "Chat activity"
                ),
                "cylinders": cylinders,
                "sizes": {str(size): quantity for size, quantity in basket.items()},
            })

    dormant = 0
    one_time = 0
    repeat_customers = 0
    for customer in customers:
        dates = sorted(history.get(customer.id, {}))
        if len(dates) >= 2:
            repeat_customers += 1
        if len(dates) == 1:
            one_time += 1
        if dates and (today - max(dates)).days >= 30:
            dormant += 1

    start = today - timedelta(days=13)
    daily_activity = []
    for offset in range(14):
        day = start + timedelta(days=offset)
        daily_activity.append({
            "date": day,
            "chat_signals": len(chat_signals_by_date.get(day, set())),
            "orders": actual_orders_by_date.get(day, 0),
        })

    return {
        "orders_today": actual_orders_by_date.get(today, 0),
        "customers": len(customers),
        "repeat_customers": repeat_customers,
        "chat_signals": total_chat_signals,
        "dormant_customers": dormant,
        "one_time_customers": one_time,
        "forecast": forecast,
        "daily_activity": daily_activity,
    }
