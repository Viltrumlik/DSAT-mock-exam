from drf_spectacular.utils import extend_schema_field, extend_schema_serializer
from rest_framework import serializers
from rest_framework.utils.field_mapping import get_unique_error_message
from rest_framework_simplejwt.serializers import TokenObtainPairSerializer
from django.conf import settings
from django.utils import timezone

from access import constants as acc_const
from access.services import (
    actor_subject_probe_for_domain_perm,
    authorize,
    get_effective_permission_codenames,
    normalized_role,
    user_can_assign_as_class_teacher,
    user_domain_subject,
)
from users.permissions import is_frozen_for_access
from users.utils_staff import sync_django_staff_flag
from users.phone_utils import normalize_phone, phone_error_uz
from users.activity import activity_count
from users.photos import downscale_profile_image, profile_image_url
from users.profile_completeness import is_profile_complete, missing_profile_fields
from users.name_utils import (
    DUPLICATE_FULL_NAME_CODE,
    DUPLICATE_FULL_NAME_MESSAGE,
    full_name_taken,
    normalize_name,
)

from classes.models import ClassroomMembership

from .models import ExamDateOption, SecurityAuditEvent, User


def _refuse_taken_username(value, instance) -> None:
    """A username is one name whatever its case — the database says so
    (``users_username_ci_unique`` on ``Lower(username)``). The field's own unique check is
    case-sensitive, so "Sam" sailed past it while "sam" existed and the save then died on
    the constraint as a 500. Refused here with the field's own message, so a case-only clash
    reads exactly like an exact one."""
    if not value:
        return
    clash = User.objects.filter(username__iexact=value)
    if instance is not None and instance.pk:
        clash = clash.exclude(pk=instance.pk)
    if clash.exists():
        raise serializers.ValidationError(get_unique_error_message(User._meta.get_field("username")))


def _sync_global_user_access(user: User) -> None:
    """Ensure **subject-scoped staff** have a global DB access row for their domain subject.

    Not optional for support_teacher: ``has_global_subject_access`` requires the row for every
    role in ``SUBJECT_SCOPED_STAFF_ROLES``, so without it a support teacher would fail every
    subject-scoped check despite holding the right role and subject.

    A ``subject="both"`` support teacher gets **two** rows, one per domain. There is no "both"
    grant and there must not be: ``UserAccess.subject`` names a domain of *resources*, where
    the value would be meaningless. Two real rows is also what makes every existing
    subject-scoped check work unchanged — each one finds the row for the domain it is asking
    about, and none of them has to learn a new value.
    """
    from access.models import UserAccess

    r = normalized_role(user)
    if r not in acc_const.SUBJECT_SCOPED_STAFF_ROLES:
        return
    sj = getattr(user, "subject", None)
    for domain in acc_const.SUBJECTS_COVERED_BY.get(sj, ()):
        UserAccess.objects.get_or_create(
            user_id=user.pk,
            subject=domain,
            classroom_id=None,
            defaults={"granted_by_id": user.pk},
        )


class ExamDateOptionSerializer(serializers.ModelSerializer):
    """Full fields for admin CRUD."""

    class Meta:
        model = ExamDateOption
        fields = ["id", "exam_date", "label", "is_active", "sort_order", "created_at"]
        read_only_fields = ["created_at"]


class ExamDateOptionPublicSerializer(serializers.ModelSerializer):
    """Active options shown to students (dropdown)."""

    class Meta:
        model = ExamDateOption
        fields = ["id", "exam_date", "label"]


@extend_schema_serializer(component_name="UserMeLastMockResult")
class UserMeLastMockResultSerializer(serializers.Serializer):
    """Shape of ``UserMeSerializer.get_last_mock_result`` (latest completed practice/mock attempt)."""

    score = serializers.IntegerField(allow_null=True)
    mock_exam_title = serializers.CharField(allow_null=True, allow_blank=True, required=False)
    practice_test_subject = serializers.CharField(allow_null=True, allow_blank=True, required=False)
    completed_at = serializers.CharField(allow_null=True, required=False)


#: What a refused edit says. A linked learner's name and phone are lc-up's (``lcup.profiles``).
LCUP_LOCKED_ME = "Your learning centre sets this in lc-up. Ask the centre to change it."
LCUP_LOCKED_ADMIN = "Set in lc-up. Change it there; it reaches here within 15 minutes."


def _refuse_lcup_locked(instance, attrs, message: str) -> None:
    """Refuse a change to a field lc-up decides for ``instance`` (owner, 2026-10-28: "To'liq lc-up
    bo'yicha"); the sync would undo it 15 minutes later. The same value sent back is no change."""
    if instance is None or not getattr(instance, "pk", None):
        return
    from lcup.phones import normalize_phone as lcup_phone
    from lcup.profiles import locked_fields

    errors = {}
    for name in locked_fields(instance):
        if name not in attrs:
            continue
        old, new = getattr(instance, name), attrs[name]
        if name == "phone_number":
            same = lcup_phone(new) == lcup_phone(old)
        else:
            same = " ".join((new or "").split()) == " ".join((old or "").split())
        if not same:
            errors[name] = [message]
    if errors:
        raise serializers.ValidationError(errors)


class UserMeSerializer(serializers.ModelSerializer):
    last_mock_result = serializers.SerializerMethodField(read_only=True)
    profile_image_url = serializers.SerializerMethodField(read_only=True)
    clear_profile_image = serializers.BooleanField(write_only=True, required=False)
    role = serializers.SerializerMethodField()
    permissions = serializers.SerializerMethodField()
    is_admin = serializers.SerializerMethodField(read_only=True)
    telegram_linked = serializers.SerializerMethodField()
    security_step_up_active = serializers.SerializerMethodField()
    has_recent_security_alerts = serializers.SerializerMethodField()
    # The completion prompt renders whatever these say. The frontend never recomputes
    # the rule, so the two definitions cannot drift apart.
    profile_complete = serializers.SerializerMethodField(read_only=True)
    missing_fields = serializers.SerializerMethodField(read_only=True)
    # Whether the freeze locks THIS account out — what the frozen screen on the web and iOS
    # reads. The stored flag, except for the owner's test accounts
    # (``settings.FREEZE_ACCESS_EXEMPT_EMAILS``), which stay frozen for debt on every staff
    # screen (``UserSerializer`` reports the raw flag) but can use the site.
    is_frozen = serializers.SerializerMethodField(read_only=True)
    # The fields lc-up decides for this account: the profile shows them, and does not offer to edit them.
    lcup_locked_fields = serializers.SerializerMethodField(read_only=True)

    @extend_schema_field(serializers.BooleanField())
    def get_is_frozen(self, obj) -> bool:
        return is_frozen_for_access(obj)

    @extend_schema_field(serializers.ListField(child=serializers.CharField()))
    def get_lcup_locked_fields(self, obj) -> list[str]:
        from lcup.profiles import locked_fields

        return locked_fields(obj)

    def validate(self, attrs):
        attrs = super().validate(attrs)
        _refuse_lcup_locked(self.instance, attrs, LCUP_LOCKED_ME)
        return attrs

    @extend_schema_field(serializers.BooleanField())
    def get_profile_complete(self, obj) -> bool:
        return is_profile_complete(obj)

    @extend_schema_field(serializers.ListField(child=serializers.CharField()))
    def get_missing_fields(self, obj) -> list[str]:
        return missing_profile_fields(obj)

    class Meta:
        model = User
        fields = [
            "id",
            "email",
            "username",
            "first_name",
            "last_name",
            "phone_number",
            "is_frozen",
            "is_admin",
            "telegram_linked",
            "profile_image",
            "profile_image_url",
            "sat_exam_date",
            "target_score",
            "target_english",
            "target_math",
            "last_mock_result",
            "clear_profile_image",
            "role",
            "subject",
            "permissions",
            "last_password_change",
            "security_step_up_active",
            "has_recent_security_alerts",
            "email_verified",
            "email_verified_at",
            "email_released_at",
            "profile_complete",
            "missing_fields",
            "lcup_locked_fields",
        ]
        extra_kwargs = {
            "profile_image": {"required": False, "allow_null": True},
            "username": {"required": False},
            "first_name": {"required": False},
            "last_name": {"required": False},
            # Self-service email changes are disabled: this endpoint proved no ownership
            # of the new address, so a user could silently move their account to any
            # unclaimed mailbox. Email now changes only through the verification-code
            # flow; staff can still edit it via UserSerializer (admin endpoints).
            "email": {"read_only": True},
            "subject": {"read_only": True},
            "last_password_change": {"read_only": True},
            # Only the confirm-code flow may set these.
            "email_verified": {"read_only": True},
            "email_verified_at": {"read_only": True},
            "email_released_at": {"read_only": True},
        }

    def validate_username(self, value):
        if value is not None and value != "" and len(value.strip()) < 3:
            raise serializers.ValidationError("Username must be at least 3 characters.")
        _refuse_taken_username(value, self.instance)
        return value

    def validate_first_name(self, value):
        if value is not None and value.strip() and len(value.strip()) < 3:
            raise serializers.ValidationError("First name must be at least 3 characters.")
        return value

    def validate_last_name(self, value):
        if value is not None and value.strip() and len(value.strip()) < 3:
            raise serializers.ValidationError("Last name must be at least 3 characters.")
        return value

    def validate_email(self, value):
        # A blank value means "no address", which is now a legitimate state. Probing for
        # it would compile to ``email IS NULL`` and match every address-less account,
        # reporting "already exists" to everyone.
        if not value:
            return None
        user_qs = User.objects.filter(email__iexact=value)
        if self.instance and self.instance.pk:
            user_qs = user_qs.exclude(pk=self.instance.pk)
        if user_qs.exists():
            raise serializers.ValidationError("user with this email already exists.")
        return value

    def validate_target_score(self, value):
        if value is None:
            return value
        if value < 400 or value > 1600:
            raise serializers.ValidationError("Target score must be between 400 and 1600.")
        return value

    def _validate_section_target(self, value):
        if value is None:
            return value
        if value < 200 or value > 800:
            raise serializers.ValidationError("Section target must be between 200 and 800.")
        return value

    def validate_target_english(self, value):
        return self._validate_section_target(value)

    def validate_target_math(self, value):
        return self._validate_section_target(value)

    def validate_profile_image(self, value):
        if value is None:
            return value
        reason = getattr(self.instance, "profile_image_ban_reason", "")
        if reason:
            raise serializers.ValidationError(f"You can't set a profile photo: {reason}. Please visit the administration.")
        max_b = int(getattr(settings, "USER_PROFILE_MAX_IMAGE_BYTES", 5 * 1024 * 1024))
        size = int(getattr(value, "size", 0) or 0)
        if size > max_b:
            raise serializers.ValidationError(f"Profile image too large. Maximum is {max_b} bytes.")
        ct = str(getattr(value, "content_type", "") or "").lower()
        if ct and not ct.startswith("image/"):
            raise serializers.ValidationError("Invalid profile image content type.")
        # Store a roster-sized copy, not the phone original. Photos are now rendered in
        # 18-64px circles across dozens of surfaces, so a class of 200 would otherwise pull
        # hundreds of megabytes of full-resolution JPEG to draw thumbnails — and keep every
        # byte of it on a disk that has filled up before.
        return downscale_profile_image(value)

    def validate_sat_exam_date(self, value):
        """Students may only set a date that exists in the admin-managed active list."""
        if value is None:
            return value
        if not ExamDateOption.objects.filter(exam_date=value, is_active=True).exists():
            raise serializers.ValidationError(
                "This exam date is not available. Please choose one from the list."
            )
        return value

    def validate_phone_number(self, value):
        if value is None or (isinstance(value, str) and not str(value).strip()):
            return None
        try:
            normalized = normalize_phone(value)
        except ValueError as e:
            raise serializers.ValidationError(str(e)) from e
        if not normalized:
            return None
        qs = User.objects.filter(phone_number=normalized)
        if self.instance and self.instance.pk:
            qs = qs.exclude(pk=self.instance.pk)
        if qs.exists():
            raise serializers.ValidationError("This phone number is already in use.")
        return normalized

    @extend_schema_field(serializers.URLField(allow_null=True, read_only=True))
    def get_profile_image_url(self, obj):
        return profile_image_url(obj, self.context.get("request"))

    @extend_schema_field(UserMeLastMockResultSerializer(allow_null=True, required=False, read_only=True))
    def get_last_mock_result(self, obj):
        from exams.models import TestAttempt

        att = (
            TestAttempt.objects.filter(student=obj, is_completed=True)
            .select_related("practice_test__mock_exam")
            .order_by("-submitted_at", "-id")
            .first()
        )
        if not att:
            return None
        mock = att.practice_test.mock_exam if att.practice_test else None
        completed = att.submitted_at
        return {
            "score": att.score,
            "mock_exam_title": mock.title if mock else None,
            "practice_test_subject": att.practice_test.subject if att.practice_test else None,
            "completed_at": completed.isoformat() if completed else None,
        }

    def update(self, instance, validated_data):
        clear = validated_data.pop("clear_profile_image", False)
        if clear:
            if instance.profile_image:
                instance.profile_image.delete(save=False)
            instance.profile_image = None
        return super().update(instance, validated_data)

    def to_representation(self, instance):
        data = super().to_representation(instance)
        data.pop("profile_image", None)
        return data

    @extend_schema_field(serializers.CharField(read_only=True))
    def get_role(self, obj):
        return obj.role

    @extend_schema_field(serializers.BooleanField(read_only=True))
    def get_is_admin(self, obj):
        return bool(obj.is_admin)

    @extend_schema_field(serializers.BooleanField(read_only=True))
    def get_telegram_linked(self, obj):
        return obj.telegram_id is not None

    @extend_schema_field(serializers.BooleanField(read_only=True))
    def get_security_step_up_active(self, obj):
        until = getattr(obj, "security_step_up_required_until", None)
        if not until:
            return False
        return bool(until > timezone.now())

    @extend_schema_field(serializers.BooleanField(read_only=True))
    def get_has_recent_security_alerts(self, obj):
        from users.models import SecurityAuditEvent
        from datetime import timedelta

        since = timezone.now() - timedelta(days=7)
        return SecurityAuditEvent.objects.filter(
            user=obj, severity__in=("warning", "critical"), created_at__gte=since
        ).exists()

    @extend_schema_field(serializers.ListField(child=serializers.CharField(), read_only=True))
    def get_permissions(self, obj):
        return sorted(get_effective_permission_codenames(obj))


class MyTokenObtainPairSerializer(TokenObtainPairSerializer):
    @classmethod
    def get_token(cls, user):
        token = super().get_token(user)
        perms = sorted(get_effective_permission_codenames(user))
        token["is_admin"] = user.is_admin
        token["role"] = user.role
        token["subject"] = getattr(user, "subject", None) or ""
        token["is_frozen"] = is_frozen_for_access(user)
        token["permissions"] = perms
        return token

    def validate(self, attrs):
        data = super().validate(attrs)
        u = self.user
        try:
            if getattr(u, "security_step_up_required_until", None):
                u.security_step_up_required_until = None
                u.save(update_fields=["security_step_up_required_until"])
        except Exception:
            # Never fail password login if adaptive-security columns drift or DB is mid-migrate.
            pass
        data["is_admin"] = u.is_admin
        data["role"] = u.role
        data["subject"] = getattr(u, "subject", None) or ""
        data["is_frozen"] = is_frozen_for_access(u)
        data["permissions"] = sorted(get_effective_permission_codenames(u))
        return data


#: Who reads this serializer's refusals in Uzbek: the admin console's staff. The public sign-up and the student
#: and teacher apps share it and keep their English.
_CONSOLE_ROLES = frozenset({
    acc_const.ROLE_SUPER_ADMIN, acc_const.ROLE_ADMIN, acc_const.ROLE_TEST_ADMIN, acc_const.ROLE_ACCOUNTANT,
})


def _for_console(serializer) -> bool:
    request = serializer.context.get("request")
    user = getattr(request, "user", None)
    return bool(user and user.is_authenticated and getattr(user, "role", None) in _CONSOLE_ROLES)


class UserSerializer(serializers.ModelSerializer):
    password = serializers.CharField(write_only=True, required=False)
    is_admin = serializers.BooleanField(write_only=True, required=False)
    role = serializers.CharField(required=False)
    #: centre / public / frozen_debt / frozen_admin / staff — how /ops groups the account.
    kind = serializers.SerializerMethodField()

    def get_kind(self, obj) -> str:
        from .audience import kind_of

        return kind_of(obj)
    subject = serializers.CharField(required=False, allow_blank=True, allow_null=True)
    class_teacher_eligible = serializers.SerializerMethodField()
    bulk_assign_profile = serializers.SerializerMethodField()
    attempt_count = serializers.SerializerMethodField(read_only=True)
    profile_image_url = serializers.SerializerMethodField(read_only=True)

    @extend_schema_field(serializers.URLField(allow_null=True, read_only=True))
    def get_profile_image_url(self, obj) -> str | None:
        """The user's photo, for every roster and picker built on this serializer.

        ``/api/users/`` and ``/api/users/admin/list/`` are the same view, so this single
        field feeds the /ops/users table, the access console's student picker and profile,
        the classroom "add a student" search, and ``student_details`` on every exam attempt.
        No extra queries: ``profile_image`` is a column on the row already being loaded.
        """
        return profile_image_url(obj, self.context.get("request"))

    @extend_schema_field(serializers.IntegerField(allow_null=False))
    def get_attempt_count(self, obj) -> int:
        """Graded/submitted rows this account holds — the delete blast radius.

        Reads the annotation from ``UserListView`` when present; falls back to direct
        counting for single-object views, where one extra query is cheaper than
        annotating. Never do the fallback over a list — that is five queries per row.
        """
        annotated = getattr(obj, "attempt_count", None)
        if annotated is not None:
            return int(annotated)
        return activity_count(obj)

    def validate_username(self, value):
        if value == '':
            return None
        if value is not None and len(value.strip()) < 3:
            raise serializers.ValidationError("Login kamida 3 ta belgidan iborat bo'lsin." if _for_console(self) else "Username must be at least 3 characters.")
        _refuse_taken_username(value, self.instance)
        return value

    def validate_first_name(self, value):
        if value is not None and value.strip() and len(value.strip()) < 3:
            raise serializers.ValidationError("Ism kamida 3 ta belgidan iborat bo'lsin." if _for_console(self) else "First name must be at least 3 characters.")
        return value

    def validate_last_name(self, value):
        if value is not None and value.strip() and len(value.strip()) < 3:
            raise serializers.ValidationError("Familiya kamida 3 ta belgidan iborat bo'lsin." if _for_console(self) else "Last name must be at least 3 characters.")
        return value

    def validate_email(self, value):
        # Manual unique check to avoid issues with instance exclusion in some environments.
        # Blank is a legitimate state (no address supplied, or it was released); probing
        # for it compiles to ``email IS NULL`` and matches every address-less account.
        if not value:
            return None
        user_qs = User.objects.filter(email__iexact=value)
        if self.instance and self.instance.pk:
            user_qs = user_qs.exclude(pk=self.instance.pk)

        if user_qs.exists():
            raise serializers.ValidationError("Bu email bilan foydalanuvchi allaqachon bor." if _for_console(self) else "user with this email already exists.")
        return value

    def validate_phone_number(self, value):
        if value in (None, ""):
            return None
        try:
            normalized = normalize_phone(value)
        except ValueError as e:
            raise serializers.ValidationError(phone_error_uz(e) if _for_console(self) else str(e)) from e
        if not normalized:
            return None
        qs = User.objects.filter(phone_number=normalized)
        if self.instance and self.instance.pk:
            qs = qs.exclude(pk=self.instance.pk)
        if qs.exists():
            raise serializers.ValidationError("Bu telefon raqami allaqachon band." if _for_console(self) else "This phone number is already in use.")
        return normalized

    def _actor_is_authenticated(self) -> bool:
        request = self.context.get("request")
        actor = getattr(request, "user", None) if request else None
        return bool(actor and actor.is_authenticated)

    def validate(self, attrs):
        attrs = super().validate(attrs)
        # Store names whitespace-normalized so the duplicate check below cannot be
        # sidestepped with padding, and so two spellings do not read as two people.
        for field in ("first_name", "last_name"):
            if field in attrs:
                attrs[field] = normalize_name(attrs[field])
        _refuse_lcup_locked(self.instance, attrs, LCUP_LOCKED_ADMIN)

        # Duplicate full names are rejected on the PUBLIC registration endpoint only.
        # Production had 36 name-collision groups covering 89 of 387 accounts, most of
        # them one person who registered twice with a slightly different address. Staff
        # keep the escape hatch: an admin creating the account through UserCreateView is
        # authenticated, so this branch never fires for them — which is how a genuinely
        # different person with the same name still gets in.
        if self.instance is None and not self._actor_is_authenticated():
            first = attrs.get("first_name") or ""
            last = attrs.get("last_name") or ""
            if first and last and full_name_taken(first, last):
                raise serializers.ValidationError(
                    {
                        # ``full_name`` carries the human message; ``code`` lets the SPA
                        # render the "ask an administrator" branch instead of a raw string.
                        "full_name": [DUPLICATE_FULL_NAME_MESSAGE],
                        "code": [DUPLICATE_FULL_NAME_CODE],
                    }
                )
        return attrs

    class Meta:
        model = User
        fields = [
            "id",
            "email",
            "username",
            "first_name",
            "last_name",
            "phone_number",
            "role",
            "subject",
            "class_teacher_eligible",
            "bulk_assign_profile",
            "is_admin",
            "is_active",
            "is_frozen",
            "frozen_reason",
            "kind",
            "date_joined",
            "last_login",
            "email_verified",
            "email_verified_at",
            "email_released_at",
            "previous_email",
            "attempt_count",
            "profile_image_url",
            "password",
        ]
        # ``is_active`` is exposed read-only for status display only. The "deactivate"
        # capability was removed — freezing (``is_frozen``) is the single account
        # restriction — so accounts can no longer be toggled inactive via the API.
        #
        # ``is_frozen`` is deliberately NOT listed here. It must stay writable for staff:
        # the /ops/users row buttons and edit modal freeze a single account by PATCHing
        # it to UserUpdateView, and marking it read-only turns both into silent no-ops
        # (200 + optimistic UI + "Account frozen." toast, account still live). The real
        # hole was the *public* registration endpoint sharing this serializer, so the
        # field is stripped on the anonymous path in ``create`` instead.
        #
        # The verification fields ARE read-only, and that is load-bearing rather than
        # stylistic: this serializer backs the public unauthenticated registration
        # endpoint, so a writable ``email_verified`` would let anyone POST themselves a
        # verified address. It is only ever set by the confirm-code flow.
        read_only_fields = [
            "date_joined",
            "is_active",
            "last_login",
            "email_verified",
            "email_verified_at",
            "email_released_at",
            "previous_email",
            # Only the lc-up sync sets "lcup_debt"; a staff freeze or unfreeze clears it (update).
            "frozen_reason",
        ]

    def _normalize_role(self, raw: str | None) -> str | None:
        if raw is None:
            return None
        if not isinstance(raw, str):
            return None
        v = raw.strip().lower()
        if not v:
            return None
        if v in acc_const.CANONICAL_ROLES:
            return v
        return None

    def validate_subject(self, value):
        """Accepts "both" here and lets the role decide.

        The role is not reliably on this serializer at field-validation time — it may be
        unchanged on a PATCH — so the role-specific rule (only a support teacher may be
        "both") is enforced by `User.clean`, which every save path runs through.
        """
        if value in (None, ""):
            return None
        v = str(value).strip().lower()
        if v not in acc_const.ALL_STAFF_SUBJECTS:
            raise serializers.ValidationError('Fan "math", "english" yoki "both" bo\'lsin.')
        return v

    def get_class_teacher_eligible(self, obj):
        return user_can_assign_as_class_teacher(obj)

    def get_bulk_assign_profile(self, obj):
        """
        Students only: DB subject grants (UserAccess) + classrooms for bulk-assign UI.
        Mirrors ``student_has_any_subject_grant`` / classroom visibility used in admin lists.
        """
        if normalized_role(obj) != acc_const.ROLE_STUDENT:
            return None
        grant_subjects = {g.subject for g in obj.access_grants.all()}
        classrooms = []
        seen: set[int] = set()
        for m in obj.class_memberships.all():
            if getattr(m, "role", None) != ClassroomMembership.ROLE_STUDENT:
                continue
            cid = m.classroom_id
            if cid in seen:
                continue
            seen.add(cid)
            classrooms.append(
                {
                    "id": cid,
                    "name": m.classroom.name,
                    "subject": m.classroom.subject,
                    # Status lets the ops /users page show only ACTIVE classrooms and target
                    # the right classroom for a code-less "remove from class" action. Removal
                    # is a soft delete (status=REMOVED), so both statuses can appear here.
                    "status": m.status,
                }
            )
        return {
            "subject_grants": {
                "math": acc_const.DOMAIN_MATH in grant_subjects,
                "english": acc_const.DOMAIN_ENGLISH in grant_subjects,
            },
            "classrooms": classrooms,
        }

    def _incoming_role_code(self):
        data = getattr(self, "initial_data", None) or {}
        if not isinstance(data, dict):
            return None
        rc = self._normalize_role(data.get("role_code") or data.get("role"))
        if rc:
            return rc
        if data.get("is_admin") is True:
            return acc_const.ROLE_ADMIN
        if data.get("is_admin") is False:
            # The legacy flag only ever chose a role at creation. On an edit it must not flip a
            # public learner into a learning-center student behind everyone's back.
            return None if getattr(self, "instance", None) is not None else acc_const.ROLE_STUDENT
        return None

    #: Privilege rank used to forbid assigning a role the actor does not outrank.
    #: **Every canonical role must appear here.** An unlisted role falls through to the
    #: ``.get(rc, 1)`` default below, i.e. student rank — which would let any actor holding
    #: assign_access mint it. Pinned by a test that walks CANONICAL_ROLES.
    _ROLE_RANK = {
        acc_const.ROLE_STUDENT: 1,
        acc_const.ROLE_PUBLIC_STUDENT: 1,
        acc_const.ROLE_SUPPORT_TEACHER: 2,
        acc_const.ROLE_TEACHER: 2,
        acc_const.ROLE_TEST_ADMIN: 3,
        acc_const.ROLE_TEST_AUDITOR: 3,
        acc_const.ROLE_ADMIN: 3,
        acc_const.ROLE_ACCOUNTANT: 3,
        acc_const.ROLE_SUPER_ADMIN: 4,
    }

    def _actor_role_rank(self, actor) -> int:
        if getattr(actor, "is_superuser", False):
            return self._ROLE_RANK[acc_const.ROLE_SUPER_ADMIN]
        return self._ROLE_RANK.get(normalized_role(actor), 1)

    def _resolve_system_role_for_write(self, *, instance=None):
        rc = self._incoming_role_code()
        request = self.context.get("request")
        actor = getattr(request, "user", None) if request else None

        if rc:
            if not actor or not actor.is_authenticated:
                raise serializers.ValidationError(
                    {"role": "Lavozim berish uchun tizimga kirish kerak."}
                )
            actor_subj = actor_subject_probe_for_domain_perm(actor)
            if not actor_subj or not (
                authorize(actor, acc_const.PERM_ASSIGN_ACCESS, subject=actor_subj)
                or authorize(actor, acc_const.PERM_MANAGE_USERS, subject=actor_subj)
            ):
                raise serializers.ValidationError(
                    {"role": "Sizda lavozim berish ruxsati yo'q."}
                )
            # Privilege escalation guard: only assign a role at or below the actor's
            # own rank (a plain admin cannot mint a super_admin; only super_admin can).
            if self._ROLE_RANK.get(rc, 1) > self._actor_role_rank(actor):
                raise serializers.ValidationError(
                    {"role": "O'zingiznikidan yuqori lavozim bera olmaysiz."}
                )
            # Giving a staff role, or taking one away, is managing staff: the owner's (``manage_staff``).
            current = normalized_role(instance) if instance is not None else None
            touches_staff = rc not in acc_const.LEARNER_ROLES or (current and current not in acc_const.LEARNER_ROLES)
            if rc != current and touches_staff and not authorize(actor, acc_const.PERM_MANAGE_STAFF):
                raise serializers.ValidationError({"role": "Xodim lavozimini faqat ega beradi yoki oladi."})
            adom = user_domain_subject(actor)
            if adom and normalized_role(actor) == acc_const.ROLE_TEACHER:
                incoming = (self.initial_data or {}).get("subject")
                if incoming not in (None, "") and str(incoming).strip().lower() != adom:
                    raise serializers.ValidationError(
                        {"subject": "Faqat o'z faningizdagi foydalanuvchilarni biriktira olasiz."}
                    )
            return rc

        if instance is None:
            # Signing up on the site is a public learner once the split is on; an administrator
            # creating an account without naming a role still makes a learning-center student.
            if self._actor_is_authenticated():
                return acc_const.ROLE_STUDENT
            from .audience import self_signup_role

            return self_signup_role()
        return None

    def create(self, validated_data):
        request = self.context.get("request")
        actor = getattr(request, "user", None) if request else None
        validated_data.pop("scope", None)

        validated_data.pop("is_admin", None)
        validated_data.pop("system_role", None)
        if not self._actor_is_authenticated():
            # Public self-registration must not set account state. Staff creating a user
            # through UserCreateView are authenticated and keep the field.
            validated_data.pop("is_frozen", None)
        role = self._resolve_system_role_for_write(instance=None)
        validated_data["role"] = role

        subj = validated_data.get("subject")
        if role in acc_const.SUBJECT_SCOPED_STAFF_ROLES:
            allowed = acc_const.allowed_subjects_for_role(role)
            if subj not in allowed:
                raise serializers.ValidationError(
                    {"subject": f"{role} akkauntiga fan kerak: " + " yoki ".join(allowed) + "."}
                )
        elif role in (
            acc_const.ROLE_ADMIN,
            acc_const.ROLE_TEST_ADMIN,
            acc_const.ROLE_TEST_AUDITOR,
            acc_const.ROLE_SUPER_ADMIN,
        ):
            validated_data["subject"] = None
        elif role in acc_const.LEARNER_ROLES:
            validated_data["subject"] = None

        password = validated_data.pop("password", None)
        user = super().create(validated_data)
        if password:
            user.set_password(password)
            user.last_password_change = timezone.now()
            user.security_step_up_required_until = None
            user.save()
        sync_django_staff_flag(user)
        user.refresh_from_db()
        _sync_global_user_access(user)
        return user

    def update(self, instance, validated_data):
        request = self.context.get("request")
        actor = getattr(request, "user", None) if request else None
        validated_data.pop("scope", None)

        validated_data.pop("is_admin", None)
        new_role = self._resolve_system_role_for_write(instance=instance)
        if new_role is not None:
            instance.role = new_role
            instance.save(update_fields=["role"])

        eff_role = self._normalize_role(instance.role) or acc_const.ROLE_STUDENT
        if "subject" in validated_data:
            subj = validated_data.get("subject")
            if eff_role in acc_const.SUBJECT_SCOPED_STAFF_ROLES:
                allowed = acc_const.allowed_subjects_for_role(eff_role)
                if subj not in allowed:
                    raise serializers.ValidationError(
                        {"subject": f"{eff_role} akkauntiga fan kerak: " + " yoki ".join(allowed) + "."}
                    )
            elif eff_role in (
                acc_const.ROLE_ADMIN,
                acc_const.ROLE_TEST_ADMIN,
                acc_const.ROLE_TEST_AUDITOR,
                acc_const.ROLE_SUPER_ADMIN,
                acc_const.ROLE_STUDENT,
                acc_const.ROLE_PUBLIC_STUDENT,
            ):
                validated_data["subject"] = None

        password = validated_data.pop("password", None)
        if "is_frozen" in validated_data and bool(validated_data["is_frozen"]) != bool(instance.is_frozen):
            # A freeze a person sets or lifts is theirs: the sync must never lift it as "debt paid".
            validated_data["frozen_reason"] = ""
        user = super().update(instance, validated_data)
        if password:
            user.set_password(password)
            user.last_password_change = timezone.now()
            user.security_step_up_required_until = None
            user.save()
        sync_django_staff_flag(user)
        user.refresh_from_db()
        eff = self._normalize_role(user.role) or acc_const.ROLE_STUDENT
        sj = getattr(user, "subject", None)
        if eff in acc_const.SUBJECT_SCOPED_STAFF_ROLES:
            allowed = acc_const.allowed_subjects_for_role(eff)
            if sj not in allowed:
                raise serializers.ValidationError(
                    {"subject": f"{eff} akkauntiga fan kerak: " + " yoki ".join(allowed) + "."}
                )
        elif (
            eff in (acc_const.ROLE_ADMIN, acc_const.ROLE_TEST_ADMIN, acc_const.ROLE_TEST_AUDITOR)
            and sj not in (None, "")
        ):
            raise serializers.ValidationError(
                {"subject": "admin, test_admin va test_auditor akkauntlarida fan bo'lmaydi."}
            )
        _sync_global_user_access(user)
        return user


class SecurityAuditEventSerializer(serializers.ModelSerializer):
    class Meta:
        model = SecurityAuditEvent
        fields = ("id", "event_type", "severity", "ip", "user_agent", "detail", "created_at")


class UserBulkActionSerializer(serializers.Serializer):
    """Validate a bulk management action over a list of user ids (admin console)."""

    ACTIONS = ("freeze", "unfreeze", "delete")

    action = serializers.ChoiceField(choices=ACTIONS)
    ids = serializers.ListField(
        child=serializers.IntegerField(min_value=1),
        allow_empty=False,
        max_length=500,
    )

