import re


PHONE_NUMBER = re.compile(
    r"(?<!\d)(?:\+?91[\s.-]?)?([6-9](?:[\s.-]?\d){9})(?!\d)"
)
CYLINDER_SIZE = re.compile(r"(?<!\d)(5|12|17|19)\s*kg\b", re.IGNORECASE)
GENERIC_NAME_WORDS = {
    "cylinder",
    "cylinders",
    "gas",
    "kg",
    "kgs",
    "kids",
    "kidz",
    "phone",
    "total",
}


def normalize_phone(value: str) -> str | None:
    digits = re.sub(r"\D", "", value)
    if len(digits) == 12 and digits.startswith("91"):
        digits = digits[2:]
    if len(digits) != 10 or digits[0] not in "6789":
        return None
    return f"+91{digits}"


def extract_order_signals(body: str) -> dict[str, set[int]]:
    phones = list(PHONE_NUMBER.finditer(body))
    sizes = list(CYLINDER_SIZE.finditer(body))
    if not phones or not sizes:
        return {}

    signals: dict[str, set[int]] = {}
    for size in sizes:
        phone = min(
            phones,
            key=lambda match: abs(
                (match.start() + match.end()) - (size.start() + size.end())
            ),
        )
        normalized = normalize_phone(phone.group())
        if normalized:
            signals.setdefault(normalized, set()).add(int(size.group(1)))
    return signals


def _customer_name(body: str, phone: str) -> str | None:
    lines = body.splitlines()
    for line_index, line in enumerate(lines):
        for match in PHONE_NUMBER.finditer(line):
            if normalize_phone(match.group()) != phone:
                continue
            context = PHONE_NUMBER.sub(" ", line)
            if not re.search(r"[A-Za-z]", context):
                previous = next(
                    (lines[index].strip() for index in range(line_index - 1, -1, -1)
                     if lines[index].strip()),
                    "",
                )
                context = previous
            context = CYLINDER_SIZE.sub(" ", context)
            context = re.sub(r"https?://\S+", " ", context, flags=re.IGNORECASE)
            context = re.sub(r"\b\d+(?:[.,]\d+)?\b", " ", context)
            words = [
                word for word in re.findall(r"[A-Za-z][A-Za-z.'-]*", context)
                if word.lower().strip(".-'") not in GENERIC_NAME_WORDS
            ]
            if not words or len(words) > 5:
                return None
            return " ".join(words)[:160]
    return None


def extract_customer_contacts(messages) -> dict[str, str]:
    contacts: dict[str, str] = {}
    for message in messages:
        for phone in extract_order_signals(message.body):
            name = _customer_name(message.body, phone)
            existing = contacts.get(phone)
            if name and (existing is None or existing == phone or len(name) > len(existing)):
                contacts[phone] = name
            else:
                contacts.setdefault(phone, phone)
    return contacts
