import json
import os

from django.core.management.base import CommandError
from django.utils import timezone

from billing.moliya_import import fill_seat_ids, import_lcup_discounts

from ._moliya_import import ImportCommand


class Command(ImportCommand):
    help = (
        "Bring lc-up's discounts over from a JSON file made from its Chegirmalar page (billing.moliya_import). Every "
        "row names its seat id; --fill-seats OUT first writes a copy with the seat ids filled where the student and "
        "group name exactly one seat, and imports nothing. Without --apply nothing is kept."
    )
    file_shape = (
        "{expected: {count, total}, rows: [{seat_id, student_name, group_name, amount | percent, reason, teacher_share, "
        "starts, ends, cancelled}]}"
    )

    def add_arguments(self, parser):
        super().add_arguments(parser)
        parser.add_argument("--fill-seats", metavar="OUT", help="Write the file with seat ids filled to OUT (mode 600).")

    def handle(self, *args, **options):
        if not options.get("fill_seats"):
            return super().handle(*args, **options)
        data = self.read(options["path"])
        try:
            filled, counts = fill_seat_ids(data)
        except ValueError as exc:
            raise CommandError(str(exc)) from exc
        out = options["fill_seats"]
        fd = os.open(out, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            json.dump(filled, handle, ensure_ascii=False, indent=2)
        self.stdout.write(json.dumps({"written": out, **counts}, ensure_ascii=False, indent=2))

    def run(self, data, *, apply):
        return import_lcup_discounts(data, apply=apply, today=timezone.localdate())
