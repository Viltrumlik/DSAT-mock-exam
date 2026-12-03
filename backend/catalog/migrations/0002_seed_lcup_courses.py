"""lc-up's eight courses (Sozlamalar › Kurslar, owner capture 2026-12-02), so the page and the new-group form's price
start where lc-up is. A course already there by name is left as it is; going back removes only rows this added and
nobody changed since (so an edit made after the deploy survives a rollback)."""

from django.db import migrations

# name, level, subject, monthly price (so'm). Lessons a month = billing's 13 (BILLING_LESSONS_PER_MONTH).
LCUP_COURSES = [
    ("Foundation Math", "foundation", "MATH", 500_000),
    ("Junior Math", "junior", "MATH", 500_000),
    ("Junior English", "junior", "ENGLISH", 500_000),
    ("Middle Math", "middle", "MATH", 500_000),
    ("Middle English", "middle", "ENGLISH", 500_000),
    ("Senior Math", "senior", "MATH", 500_000),
    ("Senior English", "senior", "ENGLISH", 500_000),
    ("Individualniy Math", "", "MATH", 3_000_000),
]
SEED_NOTE = "lc-up'dan ko'chirildi"


def seed(apps, schema_editor):
    Course = apps.get_model("catalog", "Course")
    for name, level, subject, price in LCUP_COURSES:
        if Course.objects.filter(name=name).exists():
            continue
        if level and Course.objects.filter(level=level, subject=subject, is_archived=False).exists():
            continue  # one live course per level + subject
        Course.objects.create(
            name=name, level=level, subject=subject, monthly_price=price, lessons_per_month=13, lesson_minutes=90,
            description=SEED_NOTE,
        )


def unseed(apps, schema_editor):
    Course = apps.get_model("catalog", "Course")
    for name, level, subject, price in LCUP_COURSES:
        Course.objects.filter(
            name=name, level=level, subject=subject, monthly_price=price, description=SEED_NOTE,
            updated_by__isnull=True, is_archived=False,
        ).delete()


class Migration(migrations.Migration):
    dependencies = [("catalog", "0001_initial")]
    operations = [migrations.RunPython(seed, unseed)]
