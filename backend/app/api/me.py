import uuid

from fastapi import APIRouter
from pydantic import BaseModel

from app.api.deps import UserDep
from app.db.models import User
from app.domain.access import Role, can_add_codebase

router = APIRouter(tags=["account"])


class Features(BaseModel):
    add_codebase: bool
    invite: bool


class Me(BaseModel):
    id: uuid.UUID
    email: str
    display_name: str
    role: Role
    features: Features


def describe(user: User) -> Me:
    role = Role(user.role)
    return Me(
        id=user.id,
        email=user.email,
        display_name=user.display_name,
        role=role,
        features=Features(add_codebase=can_add_codebase(role), invite=role == Role.OWNER),
    )


@router.get("/me")
def read_me(user: UserDep) -> Me:
    return describe(user)
