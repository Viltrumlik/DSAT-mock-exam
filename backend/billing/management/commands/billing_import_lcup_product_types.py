from billing.moliya_import import import_lcup_product_types

from ._moliya_import import ImportCommand


class Command(ImportCommand):
    help = (
        "Bring lc-up's product types (Qo'shimcha daromadlar → Mahsulot turi) over from a JSON file "
        "(billing.moliya_import). A name already here is left as it is. Without --apply nothing is kept."
    )
    file_shape = "{expected: {count}, rows: [{name}]}"

    def run(self, data, *, apply):
        return import_lcup_product_types(data, apply=apply)
