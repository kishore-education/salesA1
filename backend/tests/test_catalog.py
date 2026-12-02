import unittest
from datetime import date

from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session

from app import models
from app.catalog import CYLINDER_SIZES, GAS_CATALOG, sync_catalog
from app.database import Base


class CatalogTests(unittest.TestCase):
    def test_catalog_keeps_only_requested_sizes_and_preserves_order_history(self):
        engine = create_engine("sqlite://")
        Base.metadata.create_all(engine)
        with Session(engine) as db:
            old_product = models.Product(gas_type="LPG", size_kg=2)
            db.add(old_product)
            db.commit()
            customer = models.Customer(name="Test customer")
            db.add(customer)
            db.flush()
            order = models.Order(
                customer_id=customer.id,
                order_date=date(2026, 12, 1),
                total_amount=0,
                total_cost=0,
            )
            order.items = [
                models.OrderItem(
                    product_id=old_product.id,
                    quantity=1,
                    unit_selling_price=0,
                    unit_cost_price=0,
                )
            ]
            db.add(order)
            db.commit()

            sync_catalog(db)
            db.commit()

            products = db.scalars(select(models.Product)).all()
            catalog_products = [
                product for product in products if product.size_kg in CYLINDER_SIZES
            ]
            self.assertEqual(
                {(product.gas_type, product.size_kg) for product in catalog_products},
                {
                    (gas_type, size)
                    for gas_type, sizes in GAS_CATALOG.items()
                    for size in sizes
                },
            )
            self.assertIsNotNone(db.get(models.Product, old_product.id))
        engine.dispose()


if __name__ == "__main__":
    unittest.main()
