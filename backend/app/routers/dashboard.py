from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import get_current_user
from ..models import User
from ..services.dashboard import build_dashboard

router = APIRouter(prefix='/api', tags=['dashboard'])


@router.get('/dashboard')
def dashboard(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    return build_dashboard(db, user)
