"""Celery tasks for journals. ``app.autodiscover_tasks()`` imports this module per app."""

from __future__ import annotations

from celery import shared_task


@shared_task(name="journals.tasks.auto_release_homework")
def auto_release_homework() -> dict:
    """Give out the homework of every lesson that has ended, for groups with the automation on."""
    from .auto_release import run

    return run()
