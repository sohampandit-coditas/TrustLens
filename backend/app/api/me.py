import uuid
from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel

from app.api.deps import SettingsDep, UserDep
from app.db.models import User
from app.domain.access import Role, can_add_codebase

router = APIRouter(tags=["account"])


class Features(BaseModel):
    add_codebase: bool
    invite: bool
    #: How code gets in: a GitHub repository name, or a ZIP file.
    intake: Literal["github", "zip"]


class Me(BaseModel):
    id: uuid.UUID
    email: str
    display_name: str
    role: Role
    features: Features


def describe(user: User, profile: str) -> Me:
    role = Role(user.role)
    return Me(
        id=user.id,
        email=user.email,
        display_name=user.display_name,
        role=role,
        features=Features(
            add_codebase=can_add_codebase(role),
            # Invites are only of use while some employees may not check code.
            invite=role == Role.OWNER and not can_add_codebase(Role.VIEWER),
            intake="github" if profile == "public" else "zip",
        ),
    )


@router.get("/me")
def read_me(user: UserDep, settings: SettingsDep) -> Me:
    return describe(user, settings.profile)
