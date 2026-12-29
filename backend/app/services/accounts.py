"""Turning a verified identity into a user, and invites into members."""

import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.core.security import digest, new_token
from app.db.models import Invite, User, UserSession
from app.domain.access import Role, UserStatus, can_add_codebase, is_company_email, normalise_email
from app.services import audit
from app.services.identity.provider import Identity

INVITE_DAYS = 7


class AccessRefused(Exception):
    """`code` is safe to show in the address bar; it never carries personal data."""

    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


def sign_in(
    session: Session,
    identity: Identity,
    owner_emails: list[str],
    ip_hash: str,
    invite_token: str | None = None,
) -> User:
    """Apply the access rules and return the user. Commits nothing when it refuses."""
    email = normalise_email(identity.email)
    if not is_company_email(email):
        raise AccessRefused("domain")
    if not identity.email_verified:
        raise AccessRefused("unverified")

    user = session.scalar(select(User).where(User.email == email))
    if user is None:
        user = User(
            id=uuid.uuid4(),
            email=email,
            display_name=identity.name[:200],
            role=Role.VIEWER,
            identity_provider=identity.provider,
            identity_subject=identity.subject,
        )
        session.add(user)
        session.flush()
    elif (user.identity_provider, user.identity_subject) != (identity.provider, identity.subject):
        # A reissued address must not inherit the previous holder's projects.
        raise AccessRefused("account")
    if user.status == UserStatus.DISABLED:
        raise AccessRefused("disabled")

    if email in owner_emails:
        user.role = Role.OWNER
    if invite_token:
        accept_invite(session, user, invite_token, ip_hash)
    audit.record(session, "sign_in", identity.provider, ip_hash, user.id)
    return user


def create_invite(session: Session, email: str, inviter: User, ip_hash: str) -> tuple[Invite, str]:
    """Replace any unused invite for the address. The token is returned once and not stored."""
    email = normalise_email(email)
    if not is_company_email(email):
        raise AccessRefused("domain")
    existing = session.scalar(select(User).where(User.email == email))
    if existing and can_add_codebase(Role(existing.role)):
        raise AccessRefused("already_member")

    session.execute(delete(Invite).where(Invite.email == email, Invite.accepted_at.is_(None)))
    token = new_token()
    invite = Invite(
        email=email,
        token_hash=digest(token),
        expires_at=datetime.now(UTC) + timedelta(days=INVITE_DAYS),
    )
    session.add(invite)
    audit.record(session, "invite_created", email, ip_hash, inviter.id)
    return invite, token


def accept_invite(session: Session, user: User, token: str, ip_hash: str) -> None:
    invite = session.scalar(
        select(Invite).where(Invite.token_hash == digest(token)).with_for_update()
    )
    usable = (
        invite is not None
        and invite.accepted_at is None
        and invite.expires_at > datetime.now(UTC)
        and invite.email == user.email
    )
    if not usable:
        raise AccessRefused("invite")
    invite.accepted_at = datetime.now(UTC)
    if user.role == Role.VIEWER:
        user.role = Role.MEMBER
    audit.record(session, "invite_accepted", user.email, ip_hash, user.id)


def start_session(session: Session, user: User, hours: int) -> tuple[str, str]:
    """Return the session token and CSRF token. Only their hashes are stored."""
    token, csrf = new_token(), new_token()
    now = datetime.now(UTC)
    session.execute(delete(UserSession).where(UserSession.expires_at < now))
    session.add(
        UserSession(
            user_id=user.id,
            token_hash=digest(token),
            csrf_hash=digest(csrf),
            expires_at=now + timedelta(hours=hours),
        )
    )
    return token, csrf


def find_session(session: Session, token: str) -> UserSession | None:
    found = session.scalar(select(UserSession).where(UserSession.token_hash == digest(token)))
    if (
        found is None
        or found.expires_at <= datetime.now(UTC)
        or found.user.status == UserStatus.DISABLED
    ):
        return None
    return found
