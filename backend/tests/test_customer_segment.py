import os
import unittest
from datetime import date, timedelta

os.environ["DATABASE_URL"] = "sqlite://"

from app.main import customer_segment


class CustomerSegmentTests(unittest.TestCase):
    def test_one_order_customer_becomes_dormant_after_thirty_days(self):
        today = date(2026, 12, 2)

        self.assertEqual(
            customer_segment([today - timedelta(days=30)], today),
            "Dormant",
        )

    def test_recent_one_order_customer_remains_one_time(self):
        today = date(2026, 12, 2)

        self.assertEqual(
            customer_segment([today - timedelta(days=29)], today),
            "One-time",
        )

    def test_recent_repeat_customer_is_regular(self):
        today = date(2026, 12, 2)

        self.assertEqual(
            customer_segment(
                [today - timedelta(days=10), today - timedelta(days=1)],
                today,
            ),
            "Regular",
        )


if __name__ == "__main__":
    unittest.main()
