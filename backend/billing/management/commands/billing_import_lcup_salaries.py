from django.utils import timezone

from billing.moliya_import import import_lcup_salaries

from ._moliya_import import ImportCommand


class Command(ImportCommand):
    help = (
        "Bring lc-up's salary payments over from a JSON file made from its Ish haqi page (billing.moliya_import). "
        "A row is linked to a staff account only when exactly one has its full name. Running it again adds only new "
        "rows. Without --apply nothing is kept."
    )
    file_shape = "{expected: {count, total}, rows: [{staff_name, day, amount, method, source, created_by_name, note}]}"

    def run(self, data, *, apply):
        return import_lcup_salaries(data, apply=apply, today=timezone.localdate())
