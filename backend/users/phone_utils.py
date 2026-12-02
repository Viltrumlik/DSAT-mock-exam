"""Normalize and lightly validate phone numbers (international-friendly)."""

from __future__ import annotations

import re
from typing import Optional


def normalize_phone(value: Optional[str]) -> Optional[str]:
    """Strip spaces/dashes; return None if empty. Does not enforce uniqueness."""
    if value is None:
        return None
    s = str(value).strip()
    if not s:
        return None
    compact = re.sub(r"[\s\-.]", "", s)
    if len(compact) < 7 or len(compact) > 16:
        raise ValueError("Telefon raqami 7 tadan 16 tagacha belgi bo'lsin (raqamlar va boshida ixtiyoriy +).")
    if not re.match(r"^\+?[0-9]+$", compact):
        raise ValueError("Telefon raqamida faqat raqamlar va boshida ixtiyoriy + bo'ladi.")
    return compact


def clean_parent_phone(value: Optional[str]) -> str:
    """A parent's number: "" for none, 998… when Uzbek, as typed when not, since parents work abroad. An admin calls
    it and nothing logs in with it, so unlike a student's it need not be Uzbek. ValueError when it is no number."""
    from lcup.phones import normalize_phone as uzbek

    compact = normalize_phone(value)
    if compact is None:
        return ""
    return uzbek(compact) or compact
