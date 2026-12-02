from sqlalchemy import select


CYLINDER_SIZES = (5, 12, 17, 19)
GAS_CATALOG = {
    "Total": (12, 17),
    "Indian": (5, 19),
    "Bharath": (5, 19),
    "HP": (5, 19),
}
CATALOG_ORDER = (
    ("Total", 12),
    ("Total", 17),
    ("Indian", 5),
    ("Bharath", 5),
    ("HP", 5),
    ("Indian", 19),
    ("Bharath", 19),
    ("HP", 19),
)
CATALOG_PRODUCTS = set(CATALOG_ORDER)


def sync_catalog(db):
    from . import models

    products = db.scalars(select(models.Product)).all()
    referenced_ids = set(db.scalars(select(models.OrderItem.product_id)).all())
    legacy_sizes = set()
    for order in db.scalars(select(models.Order)).all():
        if order.qty_4kg:
            legacy_sizes.add(4)
        if order.qty_12kg:
            legacy_sizes.add(12)
        if order.qty_17kg:
            legacy_sizes.add(17)

    valid_products = {}
    for product in products:
        key = (product.gas_type, product.size_kg)
        if key in CATALOG_PRODUCTS:
            valid_products[(product.gas_type, product.size_kg)] = product
        elif (
            product.id in referenced_ids
            or (product.gas_type == "LPG" and product.size_kg in legacy_sizes)
        ):
            # Keep products referenced by historical orders so their records
            # remain readable, but they are excluded from the active catalog.
            continue
        else:
            db.delete(product)

    for gas_type, sizes in GAS_CATALOG.items():
        for size in sizes:
            if (gas_type, size) not in valid_products:
                db.add(models.Product(gas_type=gas_type, size_kg=size))
