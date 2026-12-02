from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.orm import DeclarativeBase, sessionmaker


class Settings(BaseSettings):
    database_url: str = "mysql+pymysql://root:password@localhost:3306/gas_agency"
    frontend_origin: str = "http://localhost:5173"
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")


settings = Settings()
engine = create_engine(settings.database_url, pool_pre_ping=True)
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False)


class Base(DeclarativeBase):
    pass


def initialize_database():
    inspector = inspect(engine)
    if "products" in inspector.get_table_names():
        columns = {column["name"] for column in inspector.get_columns("products")}
        if "gas_type" not in columns:
            with engine.begin() as connection:
                connection.execute(text(
                    "ALTER TABLE products ADD COLUMN gas_type "
                    "VARCHAR(80) NOT NULL DEFAULT 'LPG'"
                ))

            inspector = inspect(engine)
            for index in inspector.get_indexes("products"):
                if index.get("unique") and index.get("column_names") == ["size_kg"]:
                    quoted_name = engine.dialect.identifier_preparer.quote(index["name"])
                    statement = (
                        f"ALTER TABLE products DROP INDEX {quoted_name}"
                        if engine.dialect.name in {"mysql", "mariadb"}
                        else f"DROP INDEX {quoted_name}"
                    )
                    with engine.begin() as connection:
                        connection.execute(text(statement))

    Base.metadata.create_all(bind=engine)
    from .models import Product

    for index in Product.__table__.indexes:
        index.create(bind=engine, checkfirst=True)


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
