from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import get_current_user, owned_account, owned_campaign, owned_profile, require_csrf
from ..models import CampaignItem, User
from ..schemas import CampaignCreate, CampaignItemUpdate, CampaignSend, FormSubmitted
from ..services import campaigns as campaign_service

router = APIRouter(prefix='/api/campaigns', tags=['campaigns'])


@router.get('')
def list_campaigns(user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> list[dict]:
    return campaign_service.list_campaigns(db, user)


@router.post('', status_code=201)
def create_campaign(payload: CampaignCreate, user: User = Depends(require_csrf), db: Session = Depends(get_db)) -> dict:
    profile = owned_profile(db, user, payload.profile_id)
    account = owned_account(db, user, payload.email_account_id)
    return campaign_service.create_campaign(db, user, profile, account, payload.name, payload.broker_keys)


@router.get('/{campaign_id}')
def get_campaign(campaign_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)) -> dict:
    campaign = owned_campaign(db, user, campaign_id)
    return campaign_service.get_campaign(db, campaign)


def _item(db: Session, campaign, item_id: int) -> CampaignItem:
    item = db.get(CampaignItem, item_id)
    if not item or item.campaign_id != campaign.id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail='Request not found in this campaign.')
    return item


@router.patch('/{campaign_id}/items/{item_id}')
def update_item(campaign_id: int, item_id: int, payload: CampaignItemUpdate, user: User = Depends(require_csrf), db: Session = Depends(get_db)) -> dict:
    campaign = owned_campaign(db, user, campaign_id)
    item = _item(db, campaign, item_id)
    return campaign_service.update_item(db, user, campaign, item, payload.subject, payload.body)


@router.delete('/{campaign_id}/items/{item_id}')
def remove_item(campaign_id: int, item_id: int, user: User = Depends(require_csrf), db: Session = Depends(get_db)) -> dict:
    campaign = owned_campaign(db, user, campaign_id)
    item = _item(db, campaign, item_id)
    return campaign_service.remove_item(db, user, campaign, item)


@router.post('/{campaign_id}/send')
def send_campaign(campaign_id: int, payload: CampaignSend, user: User = Depends(require_csrf), db: Session = Depends(get_db)) -> dict:
    campaign = owned_campaign(db, user, campaign_id)
    return campaign_service.send_campaign(db, user, campaign, payload.item_ids)


@router.post('/{campaign_id}/forms-submitted')
def forms_submitted(campaign_id: int, payload: FormSubmitted, user: User = Depends(require_csrf), db: Session = Depends(get_db)) -> dict:
    campaign = owned_campaign(db, user, campaign_id)
    return campaign_service.mark_forms_submitted(db, user, campaign, payload.item_ids)


@router.post('/{campaign_id}/cancel')
def cancel_campaign(campaign_id: int, user: User = Depends(require_csrf), db: Session = Depends(get_db)) -> dict:
    campaign = owned_campaign(db, user, campaign_id)
    return campaign_service.cancel_campaign(db, user, campaign)


@router.delete('/{campaign_id}', status_code=204)
def delete_campaign(campaign_id: int, user: User = Depends(require_csrf), db: Session = Depends(get_db)) -> Response:
    campaign = owned_campaign(db, user, campaign_id)
    campaign_service.delete_campaign(db, user, campaign)
    return Response(status_code=204)
