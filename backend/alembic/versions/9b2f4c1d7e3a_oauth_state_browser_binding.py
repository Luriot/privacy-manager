"""oauth state browser binding

Revision ID: 9b2f4c1d7e3a
Revises: 157efe19c240
Create Date: 2026-12-24 08:30:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = '9b2f4c1d7e3a'
down_revision: Union[str, None] = '157efe19c240'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('oauth_states', sa.Column('browser_hash', sa.String(length=64), nullable=False, server_default=''))


def downgrade() -> None:
    with op.batch_alter_table('oauth_states') as batch:
        batch.drop_column('browser_hash')
