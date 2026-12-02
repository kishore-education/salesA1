from datetime import date, datetime

from pydantic import BaseModel, ConfigDict, Field


class ProductOut(BaseModel):
    id: int
    gas_type: str
    size_kg: int
    model_config = ConfigDict(from_attributes=True)


class ProductCreate(BaseModel):
    gas_type: str = Field(min_length=1, max_length=80)
    size_kg: int


class OrderItemCreate(BaseModel):
    product_id: int
    quantity: int = Field(gt=0)


class CustomerCreate(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    phone: str | None = Field(default=None, max_length=32)
    address: str | None = Field(default=None, max_length=255)


class CustomerOut(CustomerCreate):
    id: int
    created_at: datetime
    model_config = ConfigDict(from_attributes=True)


class OrderCreate(BaseModel):
    customer_id: int
    order_date: date
    items: list[OrderItemCreate] = Field(default_factory=list)
    note: str | None = Field(default=None, max_length=500)


class OrderItemOut(BaseModel):
    product_id: int
    gas_type: str
    size_kg: int
    quantity: int
    label: str


class OrderOut(BaseModel):
    id: int
    customer_id: int
    customer_name: str
    order_date: date
    note: str | None
    items: list[OrderItemOut]


class CustomerSummary(BaseModel):
    id: int
    name: str
    phone: str | None
    last_order_date: date | None
    last_chat_activity: date | None
    order_count: int
    chat_signals: int
    segment: str


class PredictedCustomer(BaseModel):
    customer_id: int
    name: str
    phone: str | None
    expected_date: date
    last_activity: date
    interval_days: int
    activity_count: int
    activity_source: str
    cylinders: int
    sizes: dict[str, int]


class ForecastPeriod(BaseModel):
    orders: int
    cylinders: int
    sizes: dict[str, int]
    customers: list[PredictedCustomer]


class DailyActivity(BaseModel):
    date: date
    chat_signals: int
    orders: int


class DashboardOut(BaseModel):
    orders_today: int
    customers: int
    repeat_customers: int
    chat_signals: int
    dormant_customers: int
    one_time_customers: int
    forecast: dict[str, ForecastPeriod]
    daily_activity: list[DailyActivity]
