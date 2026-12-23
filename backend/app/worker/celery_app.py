"""Celery application and periodic schedule for background sync and follow-ups."""

from __future__ import annotations

from datetime import timedelta

from celery import Celery

from ..config import get_settings

settings = get_settings()

celery = Celery(
    'privacy_manager',
    broker=settings.redis_url,
    backend=settings.redis_url,
    include=['app.worker.tasks'],
)
celery.conf.update(
    task_always_eager=settings.task_always_eager,
    task_eager_propagates=True,
    timezone='UTC',
    enable_utc=True,
    broker_connection_retry_on_startup=True,
    task_track_started=True,
    worker_hijack_root_logger=False,
    beat_schedule={
        'sync-mailboxes': {
            'task': 'app.worker.tasks.sync_mailboxes',
            'schedule': timedelta(minutes=max(1, settings.sync_tick_minutes)),
        },
        'process-followups': {
            'task': 'app.worker.tasks.process_followups',
            'schedule': timedelta(minutes=max(1, settings.followup_tick_minutes)),
        },
        'cleanup-sessions': {
            'task': 'app.worker.tasks.cleanup_sessions',
            'schedule': timedelta(hours=6),
        },
    },
)
