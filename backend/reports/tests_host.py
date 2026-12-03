"""The reports are served on the admin host (part 4): the host guard lets /api/reports/ through."""

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

User = get_user_model()
ADMIN_HOST = "admin.mastersat.uz"


class AdminHostTests(TestCase):
    @override_settings(ALLOWED_HOSTS=[ADMIN_HOST])
    def test_a_report_is_reachable_on_the_admin_host(self):
        owner = User.objects.create_user(None, password=None, username="owner", role="super_admin")
        api = APIClient()
        api.force_authenticate(owner)
        response = api.get("/api/reports/moliya/kurslar/", HTTP_HOST=ADMIN_HOST)
        self.assertNotIn("not available on admin subdomain", response.content.decode())
