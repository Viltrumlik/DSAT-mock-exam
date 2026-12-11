from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("office", "0002_notes"),
    ]

    operations = [
        migrations.AddField(
            model_name="reason",
            name="teacher_fault",
            field=models.BooleanField(db_default=True, default=True),
        ),
    ]
