"""What the three lc-up Moliya imports share: read the file, run, print the report (counts and totals, never names)."""

import json

from django.core.management.base import BaseCommand, CommandError


class ImportCommand(BaseCommand):
    #: Set by each command: ``run(data, apply=…)`` → report.
    file_shape = ""

    def add_arguments(self, parser):
        parser.add_argument("path", help=f"The JSON file: {self.file_shape}.")
        parser.add_argument("--apply", action="store_true", help="Keep what the run writes. Without it nothing is kept.")

    def read(self, path: str) -> dict:
        try:
            with open(path, encoding="utf-8") as handle:
                data = json.load(handle)
        except (OSError, ValueError) as exc:
            raise CommandError(f"cannot read {path}: {exc}") from exc
        if not isinstance(data, dict):
            raise CommandError(f"{path} does not hold a JSON object")
        return data

    def run(self, data: dict, *, apply: bool) -> dict:
        raise NotImplementedError

    def handle(self, *args, **options):
        data = self.read(options["path"])
        try:
            report = self.run(data, apply=options["apply"])
        except ValueError as exc:
            raise CommandError(str(exc)) from exc
        self.stdout.write(json.dumps(report, ensure_ascii=False, indent=2, default=str))
