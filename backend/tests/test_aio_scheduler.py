import pytest

from app.worker import aio_scheduler


def test_aio_scheduler_runs_jobs_and_stops(monkeypatch):
    calls = []

    class FakeSession:
        def rollback(self):
            calls.append('rollback')

        def close(self):
            calls.append('close')

    monkeypatch.setattr(aio_scheduler, 'get_settings', lambda: type('S', (), {'sync_tick_minutes': 5, 'followup_tick_minutes': 15})())
    monkeypatch.setattr(aio_scheduler, 'get_sessionmaker', lambda: (lambda: FakeSession()))
    monkeypatch.setattr(aio_scheduler, 'run_mailbox_sync', lambda session: calls.append('sync') or {})
    monkeypatch.setattr(aio_scheduler, 'run_followups', lambda session: calls.append('followups') or {})
    monkeypatch.setattr(aio_scheduler, 'run_cleanup', lambda session: calls.append('cleanup') or {})
    monkeypatch.setattr(aio_scheduler.signal, 'signal', lambda *_args: None)

    class Stop(Exception):
        pass

    def fake_sleep(_seconds):
        raise Stop

    monkeypatch.setattr(aio_scheduler.time, 'sleep', fake_sleep)
    with pytest.raises(Stop):
        aio_scheduler.main()
    assert [call for call in calls if call != 'close'] == ['sync', 'followups', 'cleanup']
