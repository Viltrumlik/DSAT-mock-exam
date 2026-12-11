import json
from datetime import timedelta

from django.core.management.base import BaseCommand, CommandError
from django.utils import timezone

from sms import switchboard
from sms import templates as T
from sms.delivery import mask_phone
from sms.welcome import FRESH_DAYS, plan


class Command(BaseCommand):
    help = (
        "Who the welcome SMS would reach now, phones and codes masked. Sends nothing, changes nothing. "
        "--days N looks as if it had been switched on N days ago: the check before switching it on."
    )

    def add_arguments(self, parser):
        parser.add_argument("--days", type=int, help=f"pretend it was switched on this many days ago (1..{FRESH_DAYS})")

    def handle(self, *args, **options):
        now = timezone.now()
        row = switchboard.current()
        since = None
        if options["days"] is not None:
            if not 1 <= options["days"] <= FRESH_DAYS:
                raise CommandError(f"--days must be 1..{FRESH_DAYS}")
            since = now - timedelta(days=options["days"])
        planned = plan(now, since=since, row=row)
        try:
            template = switchboard.welcome_template(row) if row.welcome_pattern.strip() else None
        except T.TemplateError:
            template = None
        rows = []
        for w in planned.welcomes:
            # Placeholders, not the real login and code: digits, so a %d slot still takes them.
            masked = {**w.values, "login": "900000000", "password": "0000"}
            rows.append({
                "user_id": w.user.pk,
                "lcup_student_id": w.account.lcup_student_id,
                "name": w.account.name,
                "phone": mask_phone(w.phone),
                "text": T.render(template, masked) if template else "",
            })
        report = {
            "off_reason": switchboard.welcome_off_reason(row),
            "since": (since or row.welcome_since or now).isoformat(),
            "blocked": planned.blocked,
            "skipped": dict(planned.skipped),
            "count": len(rows),
            "welcomes": rows,
        }
        self.stdout.write(json.dumps(report, ensure_ascii=False, indent=2))
