"""One error envelope for the whole API: {"error": {code, message_bn, message_en, fields?}}."""
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException


class AppError(Exception):
    """fields: {name: English message}; fields_bn: {name: Bengali message}. If fields_bn is
    omitted, a field whose English text equals message_en reuses message_bn."""

    def __init__(self, status: int, code: str, message_bn: str, message_en: str, fields: dict[str, str] | None = None, fields_bn: dict[str, str] | None = None):
        self.status, self.code, self.message_bn, self.message_en, self.fields = status, code, message_bn, message_en, fields
        self.fields_bn = fields_bn or ({k: (message_bn if v == message_en else v) for k, v in fields.items()} if fields else None)


def _body(code: str, bn: str, en: str, fields: Any = None, fields_bn: Any = None) -> dict:
    err: dict[str, Any] = {"code": code, "message_bn": bn, "message_en": en}
    if fields:
        err["fields"] = fields
        err["fields_bn"] = fields_bn or fields
    return {"error": err}


_BN_DIGITS = str.maketrans("0123456789", "০১২৩৪৫৬৭৮৯")

# Pydantic error type -> Bengali message. English comes from Pydantic itself.
_BN_BY_TYPE = {
    "missing": "এই তথ্যটি দিতে হবে।",
    "string_too_short": "কমপক্ষে {min_length} অক্ষর দিন।",
    "string_too_long": "সর্বোচ্চ {max_length} অক্ষর দেওয়া যাবে।",
    "string_pattern_mismatch": "বিন্যাস সঠিক নয়।",
    "int_parsing": "একটি পূর্ণ সংখ্যা দিন।",
    "int_type": "একটি পূর্ণ সংখ্যা দিন।",
    "float_parsing": "একটি সংখ্যা দিন।",
    "greater_than_equal": "মান কমপক্ষে {ge} হতে হবে।",
    "less_than_equal": "মান সর্বোচ্চ {le} হতে পারে।",
    "literal_error": "তালিকা থেকে একটি মান নির্বাচন করুন।",
    "enum": "তালিকা থেকে একটি মান নির্বাচন করুন।",
    "bool_parsing": "হ্যাঁ বা না নির্বাচন করুন।",
    "date_from_datetime_parsing": "সঠিক তারিখ দিন।",
    "datetime_from_date_parsing": "সঠিক তারিখ ও সময় দিন।",
    "value_error.email": "সঠিক ইমেইল ঠিকানা দিন।",
}

# Messages raised by our own validators (ValueError text) -> Bengali.
BN_VALUE_ERRORS: dict[str, str] = {
    "Each sensor kind can appear only once per station": "একই ধরনের সেন্সর একটি স্টেশনে একবারই যোগ করা যায়।",
    "Choose the approved advisory to send": "পাঠানোর জন্য অনুমোদিত পরামর্শ বেছে নিন।",
    "Choose the prescription to send": "পাঠানোর জন্য প্রেসক্রিপশন বেছে নিন।",
    "End time must be after start time": "শেষের সময় শুরুর সময়ের পরে হতে হবে।",
    "Bangladeshi mobile number: 11 digits starting with 01": "১১ অঙ্কের মোবাইল নম্বর দিন, শুরু হবে 01 দিয়ে।",
}


def _bn(err: dict) -> str:
    if err["type"] == "value_error":
        text = str(err.get("ctx", {}).get("error", "")) or err["msg"].removeprefix("Value error, ")
        return BN_VALUE_ERRORS.get(text, "তথ্যটি সঠিক নয়।")
    template = _BN_BY_TYPE.get(err["type"], "তথ্যটি সঠিক নয়।")
    ctx = {k: str(v).translate(_BN_DIGITS) for k, v in err.get("ctx", {}).items()}
    try:
        return template.format(**ctx)
    except KeyError:
        return template


def unauthorized() -> AppError:
    return AppError(401, "unauthorized", "অনুগ্রহ করে লগইন করুন।", "Please sign in.")


def forbidden() -> AppError:
    return AppError(403, "forbidden", "এই কাজের অনুমতি আপনার নেই।", "You do not have permission to do this.")


def not_found(what: str = "record") -> AppError:
    return AppError(404, "not_found", "তথ্য পাওয়া যায়নি।", f"{what.capitalize()} not found.")


def conflict(message_bn: str, message_en: str, field: str | None = None) -> AppError:
    return AppError(409, "conflict", message_bn, message_en, {field: message_en} if field else None)


def install(app: FastAPI) -> None:
    @app.exception_handler(AppError)
    async def _app(_: Request, e: AppError):
        return JSONResponse(_body(e.code, e.message_bn, e.message_en, e.fields, e.fields_bn), status_code=e.status)

    @app.exception_handler(RequestValidationError)
    async def _validation(_: Request, e: RequestValidationError):
        fields: dict[str, str] = {}
        fields_bn: dict[str, str] = {}
        for err in e.errors():
            key = ".".join(str(p) for p in err["loc"][1:]) or "body"
            if key not in fields:
                fields[key] = err["msg"].removeprefix("Value error, ")
                fields_bn[key] = _bn(err)
        return JSONResponse(_body("validation_error", "কিছু তথ্য সঠিক নয়।", "Some fields are invalid.", fields, fields_bn), status_code=422)

    @app.exception_handler(StarletteHTTPException)
    async def _http(_: Request, e: StarletteHTTPException):
        return JSONResponse(_body("http_error", "অনুরোধটি সম্পন্ন হয়নি।", str(e.detail)), status_code=e.status_code)
