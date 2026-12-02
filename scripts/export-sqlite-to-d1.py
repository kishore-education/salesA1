import argparse
import sqlite3
from pathlib import Path


TABLE_COLUMNS = {
    "products": ("id", "gas_type", "size_kg", "selling_price", "cost_price"),
    "customers": ("id", "name", "phone", "address", "created_at"),
    "orders": (
        "id", "customer_id", "order_date", "qty_4kg", "qty_12kg",
        "qty_17kg", "total_amount", "total_cost", "note", "created_at",
    ),
    "order_items": (
        "id", "order_id", "product_id", "quantity",
        "unit_selling_price", "unit_cost_price",
    ),
    "whatsapp_messages": ("id", "source_key", "sent_at", "sender", "body"),
}
TABLES = tuple(TABLE_COLUMNS)


def quote(value):
    if value is None:
        return "NULL"
    if isinstance(value, (int, float)):
        return str(value)
    return "'" + str(value).replace("'", "''") + "'"


def export(source: Path, destination: Path):
    connection = sqlite3.connect(source)
    try:
        existing = {
            row[0]
            for row in connection.execute(
                "SELECT name FROM sqlite_master WHERE type = 'table'"
            )
        }
        missing_tables = set(TABLES) - existing
        if missing_tables:
            raise ValueError(
                f"SQLite database is missing required tables: {', '.join(sorted(missing_tables))}"
            )
        statements = [
            "PRAGMA defer_foreign_keys = ON;",
            "DELETE FROM order_items;",
            "DELETE FROM orders;",
            "DELETE FROM customers;",
            "DELETE FROM products;",
            "DELETE FROM whatsapp_messages;",
        ]
        for table in TABLES:
            if table not in existing:
                continue
            columns = TABLE_COLUMNS[table]
            column_list = ", ".join(f'"{column}"' for column in columns)
            for row in connection.execute(f'SELECT {column_list} FROM "{table}"'):
                values = ", ".join(quote(value) for value in row)
                statements.append(f'INSERT INTO "{table}" ({column_list}) VALUES ({values});')
        destination.write_text("\n".join(statements) + "\n", encoding="utf-8")
    finally:
        connection.close()


def main():
    parser = argparse.ArgumentParser(
        description="Export the local SQLite sales database as Cloudflare D1 SQL."
    )
    parser.add_argument("source", type=Path, help="SQLite database to export")
    parser.add_argument(
        "--output",
        type=Path,
        default=Path("backend/d1-import.sql"),
        help="SQL output path (default: backend/d1-import.sql)",
    )
    args = parser.parse_args()
    if not args.source.is_file():
        parser.error(f"SQLite database not found: {args.source}")
    export(args.source, args.output)
    print(f"Exported local records to {args.output}. This file contains private customer data.")


if __name__ == "__main__":
    main()
