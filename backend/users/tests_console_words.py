"""The user form's refusals: Uzbek for the admin console's staff, English for the public sign-up and the apps."""

from types import SimpleNamespace

from django.contrib.auth import get_user_model
from django.contrib.auth.models import AnonymousUser
from django.test import TestCase
from rest_framework import serializers

from access import constants as C
from users.serializers import UserSerializer

User = get_user_model()


class UserFormWordsTests(TestCase):
    def refusal(self, user, field, value):
        form = UserSerializer(context={"request": SimpleNamespace(user=user)})
        with self.assertRaises(serializers.ValidationError) as caught:
            getattr(form, f"validate_{field}")(value)
        return str(caught.exception.detail[0])

    def test_the_public_sign_up_keeps_english(self):
        self.assertEqual(self.refusal(AnonymousUser(), "username", "ab"), "Username must be at least 3 characters.")
        self.assertEqual(
            self.refusal(AnonymousUser(), "phone_number", "12"),
            "Phone number must be between 7 and 16 characters (digits and optional leading +).",
        )

    def test_a_teacher_keeps_english(self):
        teacher = User.objects.create_user(None, password=None, username="t1", role=C.ROLE_TEACHER, subject="math")
        self.assertEqual(self.refusal(teacher, "first_name", "Al"), "First name must be at least 3 characters.")

    def test_console_staff_read_uzbek(self):
        admin = User.objects.create_user(None, password=None, username="a1", role=C.ROLE_ADMIN)
        self.assertEqual(self.refusal(admin, "username", "ab"), "Login kamida 3 ta belgidan iborat bo'lsin.")
        self.assertEqual(
            self.refusal(admin, "phone_number", "12"),
            "Telefon raqami 7 tadan 16 tagacha belgi bo'lsin (raqamlar va boshida ixtiyoriy +).",
        )
