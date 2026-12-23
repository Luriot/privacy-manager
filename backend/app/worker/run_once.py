"""Local development runner: execute the background jobs once without Redis/Celery.

    python -m app.worker.run_once
"""

from __future__ import annotations

import json

from ..database import get_sessionmaker
from . import tasks


def main() -> None:
    session = get_sessionmaker()()
    try:
        print(json.dumps({
            'sync': tasks.run_mailbox_sync(session),
            'followups': tasks.run_followups(session),
            'cleanup': tasks.run_cleanup(session),
        }, indent=2))
    finally:
        session.close()


if __name__ == '__main__':
    main()
