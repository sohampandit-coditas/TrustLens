"""Who is asking, and what they may touch. Every protected route depends on this."""

import hmac
import uuid
from typing import Annotated

from fastapi import Depends, HTTPException, Request
from sqlalchemy.orm import Session

from app.api.middleware import SAFE_METHODS
from app.core.config import Settings, get_settings
from app.core.security import CSRF_HEADER, SESSION_COOKIE, digest, keyed_digest
from app.db.models import Codebase, Investigation, Project, User, UserSession
from app.db.session import get_session
from app.domain.access import Role, can_add_codebase
from app.services.accounts import find_session

SettingsDep = Annotated[Settings, Depends(get_settings)]
SessionDep = Annotated[Session, Depends(get_session)]


def client_ip_hash(request: Request, settings: SettingsDep) -> str:
    # Behind the Lab's tunnel every connection comes from 127.0.0.1.
    address = request.headers.get("cf-connecting-ip") or (
        request.client.host if request.client else "unknown"
    )
    return keyed_digest(address, settings.session_secret.get_secret_value())


IpHashDep = Annotated[str, Depends(client_ip_hash)]


def current_login(request: Request, session: SessionDep) -> UserSession:
    """The signed-in session. Unsafe methods must also carry its CSRF token."""
    token = request.cookies.get(SESSION_COOKIE)
    login = find_session(session, token) if token else None
    if login is None:
        raise HTTPException(401, "Sign in first.")
    if request.method not in SAFE_METHODS:
        supplied = digest(request.headers.get(CSRF_HEADER, ""))
        if not hmac.compare_digest(supplied, login.csrf_hash):
            raise HTTPException(403, "The CSRF token is missing or wrong.")
    return login


LoginDep = Annotated[UserSession, Depends(current_login)]


def current_user(login: LoginDep) -> User:
    return login.user


UserDep = Annotated[User, Depends(current_user)]


def require_member(user: UserDep) -> User:
    if not can_add_codebase(Role(user.role)):
        raise HTTPException(403, "You need an invite to do this.")
    return user


def require_owner(user: UserDep) -> User:
    if user.role != Role.OWNER:
        raise HTTPException(403, "Only the owner can do this.")
    return user


MemberDep = Annotated[User, Depends(require_member)]
OwnerDep = Annotated[User, Depends(require_owner)]


def owned_project(project_id: uuid.UUID, user: MemberDep, session: SessionDep) -> Project:
    """The one place project ownership is checked. Someone else's project does not exist."""
    project = session.get(Project, project_id)
    if project is None or project.owner_id != user.id:
        raise HTTPException(404, "No such project.")
    return project


ProjectDep = Annotated[Project, Depends(owned_project)]


def owned_codebase(codebase_id: uuid.UUID, user: MemberDep, session: SessionDep) -> Codebase:
    codebase = session.get(Codebase, codebase_id)
    if codebase is None or codebase.project.owner_id != user.id:
        raise HTTPException(404, "No such codebase.")
    return codebase


CodebaseDep = Annotated[Codebase, Depends(owned_codebase)]


def owned_investigation(
    investigation_id: uuid.UUID, user: MemberDep, session: SessionDep
) -> Investigation:
    investigation = session.get(Investigation, investigation_id)
    if investigation is None or investigation.codebase.project.owner_id != user.id:
        raise HTTPException(404, "No such investigation.")
    return investigation


InvestigationDep = Annotated[Investigation, Depends(owned_investigation)]
