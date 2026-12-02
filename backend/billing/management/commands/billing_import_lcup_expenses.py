import json

from django.core.management.base import BaseCommand, CommandError
from django.utils import timezone

from billing.expense_import import import_lcup_expenses


class Command(BaseCommand):
    help = (
        "Bring lc-up's expenses over from a JSON file made from its Xarajatlar page (billing.expense_import). "
        "Every lc-up type keeps its name; running it again adds only new rows. Without --apply nothing is kept."
    )

    def add_arguments(self, parser):
        parser.add_argument("path", help="The JSON file: {current_categories, expected, rows}.")
        parser.add_argument("--apply", action="store_true", help="Keep what the run writes.")

    def handle(self, *args, **options):
        try:
            with open(options["path"], encoding="utf-8") as handle:
                data = json.load(handle)
        except (OSError, ValueError) as exc:
            raise CommandError(f"cannot read {options['path']}: {exc}") from exc
        try:
            report = import_lcup_expenses(data, apply=options["apply"], today=timezone.localdate())
        except ValueError as exc:
            raise CommandError(str(exc)) from exc
        self.stdout.write(json.dumps(report, ensure_ascii=False, indent=2, default=str))
