"""Small shared input validators."""

from __future__ import annotations


def valid_email(address: str) -> bool:
    """A bounded, linear email check; never run an unbounded regex on user input."""
    if not isinstance(address, str) or not address or len(address) > 320:
        return False
    if any(character.isspace() for character in address) or address.count('@') != 1:
        return False
    local, domain = address.split('@', 1)
    if not local or '.' not in domain:
        return False
    before, _, after = domain.rpartition('.')
    return bool(before and after)
