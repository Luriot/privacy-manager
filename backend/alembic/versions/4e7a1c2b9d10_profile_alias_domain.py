"""profile alias domain

Revision ID: 4e7a1c2b9d10
Revises: 9b2f4c1d7e3a
Create Date: 2026-12-24 09:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = '4e7a1c2b9d10'
down_revision: Union[str, None] = '9b2f4c1d7e3a'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('profiles', sa.Column('alias_domain', sa.String(length=255), nullable=False, server_default=''))


def downgrade() -> None:
    with op.batch_alter_table('profiles') as batch:
        batch.drop_column('alias_domain')
