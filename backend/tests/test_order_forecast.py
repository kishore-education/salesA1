import unittest
from datetime import date, datetime

from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from fastapi import HTTPException

from app import models
from app.database import Base
from app.main import create_order, dashboard
from app.schemas import DashboardOut, OrderCreate, OrderItemCreate


class OrderForecastTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite://")
        Base.metadata.create_all(self.engine)
        self.db = Session(self.engine)
        self.customer = models.Customer(name="Test customer", phone="+919525271048")
        self.db.add(self.customer)
        self.db.flush()
        self.product = models.Product(gas_type="LPG", size_kg=5)
        self.db.add(self.product)
        self.db.commit()

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    def test_orders_accept_only_supported_sizes_and_return_no_financial_fields(self):
        result = create_order(
            OrderCreate(
                customer_id=self.customer.id,
                order_date=date(2026, 12, 1),
                items=[OrderItemCreate(product_id=self.product.id, quantity=1)],
            ),
            self.db,
        )

        self.assertEqual(result["items"][0]["size_kg"], 5)
        self.assertFalse({"profit", "revenue", "total_amount"} & result.keys())

        unsupported = models.Product(gas_type="LPG", size_kg=8)
        self.db.add(unsupported)
        self.db.commit()
        with self.assertRaises(HTTPException):
            create_order(
                OrderCreate(
                    customer_id=self.customer.id,
                    order_date=date(2026, 12, 1),
                    items=[OrderItemCreate(product_id=unsupported.id, quantity=1)],
                ),
                self.db,
            )

    def test_dashboard_predicts_repeat_chat_activity_without_financial_metrics(self):
        self.db.add_all([
            models.WhatsAppMessage(
                source_key="older-signal",
                sent_at=datetime(2026, 11, 25, 12),
                sender="Dad",
                body="+919525271048 5kg",
            ),
            models.WhatsAppMessage(
                source_key="recent-signal",
                sent_at=datetime(2026, 12, 1, 12),
                sender="Dad",
                body="+919525271048 5kg",
            ),
        ])
        self.db.commit()

        from unittest.mock import patch

        with patch("app.main.agency_today", return_value=date(2026, 12, 2)):
            result = dashboard(self.db)

        response = DashboardOut.model_validate(result)
        predicted_customer = response.forecast["next_week"].customers[0]
        self.assertEqual(result["repeat_customers"], 1)
        self.assertEqual(result["forecast"]["next_week"]["orders"], 1)
        self.assertEqual(result["forecast"]["next_week"]["sizes"]["5"], 1)
        self.assertEqual(predicted_customer.name, "Test customer")
        self.assertEqual(predicted_customer.phone, "+919525271048")
        self.assertEqual(predicted_customer.expected_date, date(2026, 12, 7))
        self.assertEqual(predicted_customer.last_activity, date(2026, 12, 1))
        self.assertEqual(predicted_customer.interval_days, 6)
        self.assertEqual(predicted_customer.activity_count, 2)
        self.assertEqual(predicted_customer.activity_source, "Chat activity")
        self.assertEqual(predicted_customer.sizes, {"5": 1})
        self.assertFalse(any("revenue" in key or "profit" in key for key in result))


if __name__ == "__main__":
    unittest.main()
