import uuid
from datetime import UTC, datetime
from enum import StrEnum
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select

from app.api.deps import OwnerDep, SessionDep, SettingsDep, client_ip_hash
from app.api.paging import Limit, Page, read_page
from app.db.models import Invite
from app.services import accounts

router = APIRouter(prefix="/invites", tags=["invites"])

REFUSALS = {
    "domain": (422, "Only @coditas.com addresses can be invited."),
    "already_member": (409, "That person can already add repositories."),
}


class InviteState(StrEnum):
    PENDING = "pending"
    ACCEPTED = "accepted"
    EXPIRED = "expired"


class InviteRequest(BaseModel):
    email: str = Field(min_length=3, max_length=254)


class InviteSummary(BaseModel):
    id: uuid.UUID
    email: str
    state: InviteState
    created_at: datetime
    expires_at: datetime


class CreatedInvite(InviteSummary):
    link: str = Field(description="Shown once. Send it to the person yourself.")


def summarise(invite: Invite) -> InviteSummary:
    if invite.accepted_at:
        state = InviteState.ACCEPTED
    elif invite.expires_at <= datetime.now(UTC):
        state = InviteState.EXPIRED
    else:
        state = InviteState.PENDING
    return InviteSummary(
        id=invite.id,
        email=invite.email,
        state=state,
        created_at=invite.created_at,
        expires_at=invite.expires_at,
    )


@router.post("", status_code=201)
def create_invite(
    body: InviteRequest,
    owner: OwnerDep,
    session: SessionDep,
    settings: SettingsDep,
    ip_hash: Annotated[str, Depends(client_ip_hash)],
) -> CreatedInvite:
    try:
        invite, token = accounts.create_invite(session, body.email, owner, ip_hash)
    except accounts.AccessRefused as refusal:
        raise HTTPException(*REFUSALS[refusal.code]) from refusal
    session.commit()
    link = f"{settings.public_url}/sign-in?invite={token}"
    return CreatedInvite(**summarise(invite).model_dump(), link=link)


@router.get("")
def list_invites(
    owner: OwnerDep, session: SessionDep, cursor: str | None = None, limit: Limit = 25
) -> Page[InviteSummary]:
    rows, next_cursor = read_page(session, select(Invite), Invite, cursor, limit)
    return Page(items=[summarise(row) for row in rows], next_cursor=next_cursor)
