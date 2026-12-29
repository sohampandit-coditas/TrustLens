"""What any sign-in provider must hand back, whoever it is."""

from dataclasses import dataclass


@dataclass(frozen=True)
class Identity:
    provider: str
    subject: str
    email: str
    email_verified: bool
    name: str


class SignInFailed(Exception):
    """The provider's answer could not be trusted. The message is for logs only."""
