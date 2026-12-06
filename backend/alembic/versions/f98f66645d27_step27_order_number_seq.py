"""step27_order_number_seq

Revision ID: f98f66645d27
Revises: 373355553d48
Create Date: 2026-12-06 15:05:02.638359

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'f98f66645d27'
down_revision: Union[str, Sequence[str], None] = '373355553d48'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("CREATE SEQUENCE IF NOT EXISTS order_number_seq START WITH 100250")


def downgrade() -> None:
    op.execute("DROP SEQUENCE IF EXISTS order_number_seq")
