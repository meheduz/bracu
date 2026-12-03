from typing import Any

from sqlalchemy.orm import Session

from app.core.rbac import Actor
from app.modules.auth.models import AuditLog


def record(db: Session, actor: Actor | None, action: str, entity: str, entity_id: Any = None, diff: dict | None = None, ip: str | None = None) -> None:
    """Adds an audit row to the current transaction; committed with the change it describes."""
    db.add(AuditLog(
        actor_id=actor.id if actor else None, action=action, entity=entity,
        entity_id=None if entity_id is None else str(entity_id), diff=diff, ip=ip or (actor.ip if actor else None),
    ))
