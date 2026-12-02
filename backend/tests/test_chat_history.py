import unittest
from datetime import datetime
from types import SimpleNamespace

from app.chat_history import extract_customer_contacts, extract_order_signals


class ChatHistoryTests(unittest.TestCase):
    def test_extracts_supported_cylinder_signals_for_nearest_phone(self):
        body = "+919525271048 5kg\n+918015265975 Meenakshi 19 kg"

        self.assertEqual(
            extract_order_signals(body),
            {
                "+919525271048": {5},
                "+918015265975": {19},
            },
        )

    def test_ignores_unsupported_sizes_and_uses_phone_when_name_is_missing(self):
        messages = [
            SimpleNamespace(
                body="+919525271048 5kg",
                sent_at=datetime(2026, 12, 1),
            ),
            SimpleNamespace(
                body="+919525271048 14kg",
                sent_at=datetime(2026, 12, 1),
            ),
        ]

        self.assertEqual(
            extract_customer_contacts(messages),
            {"+919525271048": "+919525271048"},
        )

    def test_extracts_available_name_from_customer_entry(self):
        messages = [
            SimpleNamespace(
                body="+918294254374 MSk hostel 5 kg",
                sent_at=datetime(2026, 12, 1),
            ),
        ]

        self.assertEqual(
            extract_customer_contacts(messages),
            {"+918294254374": "MSk hostel"},
        )


if __name__ == "__main__":
    unittest.main()
