"""Who may do what. Plain rules with no web, database or model imports."""

from enum import StrEnum

COMPANY_DOMAIN = "coditas.com"


class Role(StrEnum):
    OWNER = "owner"
    MEMBER = "member"
    VIEWER = "viewer"  # a signed-in employee who has not been invited


class UserStatus(StrEnum):
    ACTIVE = "active"
    DISABLED = "disabled"


def normalise_email(email: str) -> str:
    return email.strip().lower()


def is_company_email(email: str) -> bool:
    """True only for exactly one "@" followed by the company domain, with no subdomain."""
    local, separator, domain = normalise_email(email).partition("@")
    printable = local.isascii() and local.isprintable() and " " not in local
    return bool(local) and bool(separator) and printable and domain == COMPANY_DOMAIN


def can_add_codebase(role: Role) -> bool:
    return role in (Role.OWNER, Role.MEMBER)
