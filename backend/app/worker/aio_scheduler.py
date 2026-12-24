"""Periodic jobs for the single-container AIO image.

The Docker Compose stack runs Celery with Redis. The all-in-one image uses one
container and SQLite, so it runs the same job functions from a small loop instead.
"""

from __future__ import annotations

import logging
import signal
import time

from ..config import get_settings
from ..database import get_sessionmaker
from .tasks import run_cleanup, run_followups, run_mailbox_sync

log = logging.getLogger('privacy_manager.aio_scheduler')


def _run(name: str, function) -> None:
    session = get_sessionmaker()()
    try:
        result = function(session)
        log.info('%s: %s', name, result)
    except Exception:
        log.exception('%s failed', name)
        session.rollback()
    finally:
        session.close()


def main() -> None:
    logging.basicConfig(level=logging.INFO, format='%(asctime)s %(levelname)s %(name)s: %(message)s')
    settings = get_settings()
    sync_every = max(60, settings.sync_tick_minutes * 60)
    followup_every = max(60, settings.followup_tick_minutes * 60)
    cleanup_every = 6 * 60 * 60
    stop = False

    def handle_stop(_signum, _frame) -> None:
        nonlocal stop
        stop = True

    signal.signal(signal.SIGTERM, handle_stop)
    signal.signal(signal.SIGINT, handle_stop)

    now = time.monotonic()
    next_sync = next_followup = next_cleanup = now
    while not stop:
        now = time.monotonic()
        if now >= next_sync:
            _run('mailbox sync', run_mailbox_sync)
            next_sync = now + sync_every
        if stop:
            break
        if now >= next_followup:
            _run('follow-ups', run_followups)
            next_followup = now + followup_every
        if stop:
            break
        if now >= next_cleanup:
            _run('cleanup', run_cleanup)
            next_cleanup = now + cleanup_every
        next_due = min(next_sync, next_followup, next_cleanup)
        while not stop:
            remaining = next_due - time.monotonic()
            if remaining <= 0:
                break
            time.sleep(min(1, remaining))


if __name__ == '__main__':
    main()
