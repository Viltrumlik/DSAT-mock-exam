"""Normalize and lightly validate phone numbers (international-friendly)."""

from __future__ import annotations

import re
from typing import Optional


#: The refusals stay English: the student app and the public sign-up show them. The admin console shows them in
#: Uzbek through ``phone_error_uz``.
PHONE_LENGTH = "Phone number must be between 7 and 16 characters (digits and optional leading +)."
PHONE_CHARS = "Phone number may only contain digits and an optional leading +."
_PHONE_ERRORS_UZ = {
    PHONE_LENGTH: "Telefon raqami 7 tadan 16 tagacha belgi bo'lsin (raqamlar va boshida ixtiyoriy +).",
    PHONE_CHARS: "Telefon raqamida faqat raqamlar va boshida ixtiyoriy + bo'ladi.",
}


def phone_error_uz(error: Exception | str) -> str:
    """A phone refusal as the admin console says it."""
    text = str(error)
    return _PHONE_ERRORS_UZ.get(text, text)


def normalize_phone(value: Optional[str]) -> Optional[str]:
    """Strip spaces/dashes; return None if empty. Does not enforce uniqueness."""
    if value is None:
        return None
    s = str(value).strip()
    if not s:
        return None
    compact = re.sub(r"[\s\-.]", "", s)
    if len(compact) < 7 or len(compact) > 16:
        raise ValueError(PHONE_LENGTH)
    if not re.match(r"^\+?[0-9]+$", compact):
        raise ValueError(PHONE_CHARS)
    return compact


def clean_parent_phone(value: Optional[str]) -> str:
    """A parent's number: "" for none, 998… when Uzbek, as typed when not, since parents work abroad. An admin calls
    it and nothing logs in with it, so unlike a student's it need not be Uzbek. ValueError when it is no number."""
    from lcup.phones import normalize_phone as uzbek

    compact = normalize_phone(value)
    if compact is None:
        return ""
    return uzbek(compact) or compact
