import tempfile
import unittest
from datetime import datetime
from pathlib import Path

from app.import_whatsapp import export_d1, parse_export


class WhatsAppImportTests(unittest.TestCase):
    def test_parses_sender_and_multiline_message(self):
        export = (
            "03/04/2024, 9:20\u202fpm - Sender: first line\n"
            "continued line\n"
            "04/04/2024, 8:05 am - second message\n"
        )
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "chat.txt"
            path.write_text(export, encoding="utf-8")

            messages = parse_export(path)

        self.assertEqual(len(messages), 2)
        self.assertEqual(messages[0].sent_at, datetime(2024, 4, 3, 21, 20))
        self.assertEqual(messages[0].sender, "Sender")
        self.assertEqual(messages[0].body, "first line\ncontinued line")
        self.assertIsNone(messages[1].sender)
        self.assertEqual(messages[1].body, "second message")
        self.assertNotEqual(messages[0].source_key, messages[1].source_key)

    def test_exports_idempotent_d1_import_for_chat_and_contact(self):
        export = (
            "03/04/2024, 9:20 pm - Sender: +918294254374 MSk hostel 5 kg\n"
        )
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "chat.txt"
            output = Path(directory) / "d1.sql"
            path.write_text(export, encoding="utf-8")

            message_count, contact_count = export_d1(path, output)
            sql = output.read_text(encoding="utf-8")

        self.assertEqual((message_count, contact_count), (1, 1))
        self.assertIn("INSERT OR IGNORE INTO whatsapp_messages", sql)
        self.assertIn("WHERE NOT EXISTS (SELECT 1 FROM customers", sql)
        self.assertIn("'MSk hostel'", sql)


if __name__ == "__main__":
    unittest.main()
