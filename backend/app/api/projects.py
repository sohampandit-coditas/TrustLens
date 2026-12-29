import uuid
from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Depends
from pydantic import BaseModel, ConfigDict, StringConstraints
from sqlalchemy import select

from app.api.deps import MemberDep, ProjectDep, SessionDep, client_ip_hash
from app.api.paging import Limit, Page, read_page
from app.db.models import Project
from app.services import audit

router = APIRouter(prefix="/projects", tags=["projects"])

Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
IpHashDep = Annotated[str, Depends(client_ip_hash)]


class ProjectInput(BaseModel):
    name: Name


class ProjectOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    created_at: datetime
    updated_at: datetime


@router.get("")
def list_projects(
    user: MemberDep, session: SessionDep, cursor: str | None = None, limit: Limit = 25
) -> Page[ProjectOut]:
    query = select(Project).where(Project.owner_id == user.id)
    rows, next_cursor = read_page(session, query, Project, cursor, limit)
    return Page(items=[ProjectOut.model_validate(row) for row in rows], next_cursor=next_cursor)


@router.post("", status_code=201, response_model=ProjectOut)
def create_project(body: ProjectInput, user: MemberDep, session: SessionDep) -> Project:
    project = Project(owner_id=user.id, name=body.name)
    session.add(project)
    session.commit()
    return project


@router.get("/{project_id}", response_model=ProjectOut)
def read_project(project: ProjectDep) -> Project:
    return project


@router.patch("/{project_id}", response_model=ProjectOut)
def rename_project(body: ProjectInput, project: ProjectDep, session: SessionDep) -> Project:
    project.name = body.name
    session.commit()
    session.refresh(project)
    return project


@router.delete("/{project_id}", status_code=204)
def delete_project(
    project: ProjectDep, user: MemberDep, session: SessionDep, ip_hash: IpHashDep
) -> None:
    audit.record(session, "project_deleted", str(project.id), ip_hash, user.id)
    session.delete(project)
    session.commit()
