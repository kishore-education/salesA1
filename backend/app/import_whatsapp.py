import argparse
import hashlib
import re
from datetime import datetime
from pathlib import Path

from sqlalchemy import select

from . import models
from .catalog import sync_catalog
from .chat_history import extract_customer_contacts, normalize_phone
from .database import SessionLocal, initialize_database


MESSAGE_HEADER = re.compile(
    r"^(\d{1,2}/\d{1,2}/\d{4}),\s*(.*?)\s+-\s+(.*)$"
)


def parse_export(path: Path) -> list[models.WhatsAppMessage]:
    messages = []
    for line in path.read_text(encoding="utf-8-sig").splitlines():
        match = MESSAGE_HEADER.match(line)
        if match:
            if messages:
                messages[-1].body = messages[-1].body.rstrip()
            date_text, time_text, message_text = match.groups()
            normalized_time = time_text.replace("\u202f", " ").replace("\xa0", " ")
            sent_at = datetime.strptime(
                f"{date_text}, {normalized_time}", "%d/%m/%Y, %I:%M %p"
            )
            if ": " in message_text:
                sender, body = message_text.split(": ", 1)
            else:
                sender, body = None, message_text
            messages.append(
                models.WhatsAppMessage(
                    sent_at=sent_at,
                    sender=sender,
                    body=body,
                    source_key="",
                )
            )
        elif messages:
            messages[-1].body += "\n" + line

    for index, message in enumerate(messages):
        source = "\0".join((
            str(index),
            message.sent_at.isoformat(),
            message.sender or "",
            message.body,
        ))
        message.source_key = hashlib.sha256(source.encode("utf-8")).hexdigest()
    return messages


def import_export(path: Path) -> tuple[int, int, int]:
    messages = parse_export(path)
    initialize_database()
    contacts = extract_customer_contacts(messages)
    with SessionLocal() as db:
        sync_catalog(db)

        known_keys = set()
        keys = [message.source_key for message in messages]
        for start in range(0, len(keys), 500):
            known_keys.update(db.scalars(
                select(models.WhatsAppMessage.source_key).where(
                    models.WhatsAppMessage.source_key.in_(keys[start:start + 500])
                )
            ).all())
        new_messages = [message for message in messages if message.source_key not in known_keys]
        db.add_all(new_messages)
        customers_by_phone = {
            phone: customer
            for customer in db.scalars(select(models.Customer)).all()
            if (phone := normalize_phone(customer.phone or "")) is not None
        }
        added_customers = 0
        for phone, name in contacts.items():
            customer = customers_by_phone.get(phone)
            if customer is None:
                customer = models.Customer(name=name, phone=phone)
                db.add(customer)
                customers_by_phone[phone] = customer
                added_customers += 1
            elif customer.name == customer.phone and name != phone:
                customer.name = name
        db.commit()
    return len(new_messages), len(messages), added_customers


def sql_value(value: str | None) -> str:
    if value is None:
        return "NULL"
    return "'" + value.replace("'", "''") + "'"


def export_d1(path: Path, destination: Path) -> tuple[int, int]:
    messages = parse_export(path)
    contacts = extract_customer_contacts(messages)
    statements = []
    for phone, name in contacts.items():
        statements.append(
            "UPDATE customers "
            f"SET name = {sql_value(name)} "
            f"WHERE phone = {sql_value(phone)} AND name = phone;"
        )
        statements.append(
            "INSERT INTO customers (name, phone) "
            f"SELECT {sql_value(name)}, {sql_value(phone)} "
            f"WHERE NOT EXISTS (SELECT 1 FROM customers WHERE phone = {sql_value(phone)});"
        )
    for message in messages:
        statements.append(
            "INSERT OR IGNORE INTO whatsapp_messages "
            "(source_key, sent_at, sender, body) VALUES "
            f"({sql_value(message.source_key)}, {sql_value(message.sent_at.isoformat())}, "
            f"{sql_value(message.sender)}, {sql_value(message.body)});"
        )
    destination.write_text("\n".join(statements) + "\n", encoding="utf-8")
    return len(messages), len(contacts)


def main():
    parser = argparse.ArgumentParser(description="Import a WhatsApp text export.")
    parser.add_argument("export", type=Path)
    parser.add_argument(
        "--d1-output",
        type=Path,
        help="write idempotent D1 SQL instead of importing into the local database",
    )
    args = parser.parse_args()
    if not args.export.is_file():
        parser.error(f"WhatsApp export not found: {args.export}")
    if args.d1_output:
        messages, contacts = export_d1(args.export, args.d1_output)
        print(
            f"Exported {messages} messages and {contacts} contacts to {args.d1_output}. "
            "This file contains private customer data."
        )
        return
    inserted, total, customers = import_export(args.export)
    print(
        f"Imported {inserted} new messages ({total} parsed) and "
        f"{customers} customer contacts; import is safe to rerun."
    )


if __name__ == "__main__":
    main()
