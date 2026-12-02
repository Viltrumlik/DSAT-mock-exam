"""Teacher assignment + admin governance endpoints for a classroom.

Teacher (teaching team):
  POST /api/classes/<pk>/assign-midterm/   { mock_exam_id }   assign an existing
        interactive midterm (MockExam kind=MIDTERM) to all enrolled students.

Admin (global admin) — governance only:
  POST  /api/classes/<pk>/assign-teacher/      { user_id }   set the classroom teacher
  POST  /api/classes/<pk>/transfer-ownership/  { user_id }   move the OWNER role
  PATCH /api/classes/<pk>/details/             { … }         edit the classroom's information

Assignment goes through the access engine's ClassroomService, whose enforcement
write-through grants real, usable access (legacy assigned_users) in the same
transaction — independent of the ACCESS_ENGINE read flags. No separate admin step.
"""

from __future__ import annotations

from django.contrib.auth import get_user_model
from django.db import transaction
from django.shortcuts import get_object_or_404
from rest_framework import status as http
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from django.utils import timezone
from django.utils.dateparse import parse_datetime

from access import constants as acc_const
from access.permissions import HasManageClassrooms, require
from access.services import authorize, covers_domain_subject, is_global_scope_staff, normalized_role
from access.engine.classroom_service import ClassroomAccessService
from access.resources import RT_MIDTERM
from exams.models import MockExam

from .capabilities import classroom_capabilities
from .mail_midterm import notify_class_midterm_scheduled
from .models import Classroom, ClassroomMembership
from .models_schedule import MidtermSchedule
from .views_rankings import _ClassroomScopedView, _display_name


def _parse_schedule_dt(value):
    """Parse an ISO/datetime-local string to an aware datetime. '' / None → None; bad → 'INVALID'."""
    if value in (None, ""):
        return None
    dt = parse_datetime(value)
    if dt is None:
        return "INVALID"
    if timezone.is_naive(dt):
        dt = timezone.make_aware(dt, timezone.get_current_timezone())
    return dt


def missing_starts_at_response():
    """400 for a teacher-facing path that would leave a schedule with no start time.

    A ``MidtermSchedule`` with a NULL ``starts_at`` is not a half-filled form — it is an
    exam the whole class can open right now (see the model docstring), so every dialog that
    creates one has to carry a start. Reported as a field error, not just a detail, so the
    form can mark the input that is missing.
    """
    return Response(
        {
            "detail": "Set the date and time this midterm starts.",
            "starts_at": ["A start date and time is required."],
        },
        status=http.HTTP_400_BAD_REQUEST,
    )

User = get_user_model()


def _assign_legacy_midterm_grant(classroom, exam, actor, *, expires_at=None):
    """Grant a legacy midterm to a classroom, narrowing a RETAKE to its parent's failers.

    The v2 assign path (``views_midterm_v2._grant_to_classroom``) already does this; the
    legacy MockExam-based path did not, so a retake assigned here was handed to the whole
    room. The start gate blocks a passer, but the stray grant misrepresents who is owed the
    retake and — worse — the scheduling email summons students who cannot sit it. Resolving
    the mirror lets the same failers-only rule apply. Any failure to resolve the mirror
    degrades to the unchanged whole-class assignment.
    """
    try:
        from midterms.access import retake_eligible_students
        from midterms.models import Midterm

        mirror = (
            Midterm.objects.filter(legacy_mock_exam_id=exam.id)
            .only("id", "midterm_type", "retake_of_id")
            .first()
        )
        if mirror is not None and mirror.midterm_type == Midterm.TYPE_RETAKE and mirror.retake_of_id:
            from access.engine.assignment_service import AssignmentService
            from access.models import ResourceAccessGrant

            from .views_midterm_v2 import _classroom_student_ids

            roster = set(_classroom_student_ids(classroom))
            eligible = roster & set(retake_eligible_students(mirror).values_list("pk", flat=True))
            result = AssignmentService.bulk_assign_resource(
                list(User.objects.filter(pk__in=eligible)),
                RT_MIDTERM,
                exam.id,
                actor=actor,
                source=ResourceAccessGrant.SOURCE_CLASSROOM,
                classroom=classroom,
                expires_at=expires_at,
                note="teacher retake assignment (legacy, failers only)",
            )
            result.update({"granted": len(eligible), "skipped_not_eligible": len(roster) - len(eligible)})
            return result
    except Exception:  # pragma: no cover - defensive; whole-class assign is the safe fallback
        pass
    return ClassroomAccessService.assign_resource_to_classroom(
        classroom, RT_MIDTERM, exam.id, actor=actor, note="teacher midterm assignment", expires_at=expires_at,
    )

# Classroom subject (ENGLISH/MATH) → midterm subject (READING_WRITING/MATH).
_CLASSROOM_TO_MIDTERM_SUBJECT = {
    Classroom.SUBJECT_MATH: "MATH",
    Classroom.SUBJECT_ENGLISH: "READING_WRITING",
}


class AssignMidtermView(_ClassroomScopedView):
    """Assign an existing interactive midterm to every enrolled student."""

    def post(self, request, classroom_pk):
        classroom = self.get_classroom()
        caps = classroom_capabilities(request.user, classroom)
        if not caps.can_manage_assignments:
            return Response(
                {"detail": "Only the teaching team can assign midterms."},
                status=http.HTTP_403_FORBIDDEN,
            )

        raw = request.data.get("mock_exam_id") or request.data.get("midterm_id")
        try:
            exam_id = int(raw)
        except (TypeError, ValueError):
            return Response({"detail": "mock_exam_id is required."}, status=http.HTTP_400_BAD_REQUEST)

        exam = MockExam.objects.filter(pk=exam_id).first()
        if exam is None or exam.kind != MockExam.KIND_MIDTERM:
            return Response({"detail": "Midterm not found."}, status=http.HTTP_404_NOT_FOUND)

        expected = _CLASSROOM_TO_MIDTERM_SUBJECT.get(classroom.subject)
        if expected and exam.midterm_subject != expected:
            return Response(
                {"detail": f"This midterm's subject does not match the classroom subject ({classroom.get_subject_display()})."},
                status=http.HTTP_400_BAD_REQUEST,
            )

        starts_at = _parse_schedule_dt(request.data.get("starts_at"))
        deadline = _parse_schedule_dt(request.data.get("deadline"))
        if "INVALID" in (starts_at, deadline):
            return Response({"detail": "Invalid schedule datetime."}, status=http.HTTP_400_BAD_REQUEST)
        if starts_at is not None and deadline is not None and deadline <= starts_at:
            return Response(
                {"detail": "Deadline must be after the start time."},
                status=http.HTTP_400_BAD_REQUEST,
            )

        # The window is mandatory, but only where one does not exist yet: re-assigning to
        # pick up a late student legitimately sends no schedule fields, and that must keep
        # the window the teacher already chose rather than being rejected.
        existing = MidtermSchedule.objects.filter(classroom=classroom, mock_exam=exam).first()
        if starts_at is None and (existing is None or existing.starts_at is None):
            return missing_starts_at_response()

        result = _assign_legacy_midterm_grant(classroom, exam, request.user, expires_at=deadline)

        # Upsert the per-classroom schedule (start countdown + deadline). Assigning never
        # releases results — that happens when certificates are issued. On RE-assign, only
        # overwrite window fields that were explicitly provided: a blank starts_at/deadline
        # must NOT null out a previously-set window (which would open it immediately and
        # never close it), and a stale ignore_start must not silently survive as "open now".
        schedule, created = MidtermSchedule.objects.get_or_create(
            classroom=classroom, mock_exam=exam,
            defaults={"starts_at": starts_at, "deadline": deadline, "created_by": request.user},
        )
        if not created:
            update_fields = []
            if starts_at is not None:
                schedule.starts_at = starts_at
                update_fields.append("starts_at")
            if deadline is not None:
                schedule.deadline = deadline
                update_fields.append("deadline")
            if update_fields:
                schedule.save(update_fields=[*update_fields, "updated_at"])
        notify_class_midterm_scheduled(schedule)
        return Response({"detail": "Midterm assigned to classroom.", **result}, status=http.HTTP_200_OK)


#: The 403 of the desk's governance actions, which the admin console shows: Uzbek (owner, 2026-12-02).
ADMIN_ONLY = "Faqat administratorlar uchun."


class _AdminClassroomGovernanceView(APIView):
    """Base for the desk's governance actions on a classroom: its teacher, owner, support teachers, details
    and deletion. They need ``manage_groups``, which no teacher holds: a classroom role never opens them, or
    teachers could reassign each other's classes. Checked in the handler rather than in
    ``permission_classes`` because the support-teacher list is also read by the class's teaching team."""

    permission_classes = [IsAuthenticated]

    def _guard(self, request) -> bool:
        return authorize(request.user, acc_const.PERM_MANAGE_GROUPS)

    def _teacher_user(self, user_id):
        user = get_object_or_404(User, pk=user_id)
        role = str(getattr(user, "role", "") or "").strip().lower()
        return user, role


class AssignTeacherView(_AdminClassroomGovernanceView):
    """Admin sets the classroom's teacher (and ensures an active TEACHER membership)."""

    @transaction.atomic
    def post(self, request, classroom_pk):
        if not self._guard(request):
            return Response({"detail": ADMIN_ONLY}, status=http.HTTP_403_FORBIDDEN)
        classroom = get_object_or_404(Classroom, pk=classroom_pk)
        from lcup.guards import is_lcup_managed, lcup_managed_response

        if is_lcup_managed(classroom):  # lcup.follow.follow_teachers would put lc-up's teacher back
            return lcup_managed_response(["teacher"])
        user, role = self._teacher_user(request.data.get("user_id"))
        if role not in ("teacher", "super_admin"):
            return Response({"detail": "Bu foydalanuvchi o'qituvchi emas."}, status=http.HTTP_400_BAD_REQUEST)

        classroom.teacher = user
        classroom.save(update_fields=["teacher", "updated_at"])
        ClassroomMembership.objects.update_or_create(
            classroom=classroom,
            user=user,
            defaults={"role": ClassroomMembership.ROLE_TEACHER, "status": ClassroomMembership.STATUS_ACTIVE},
        )
        return Response({"detail": "O'qituvchi tayinlandi.", "classroom_id": classroom.pk, "teacher_id": user.pk})


class TransferOwnershipView(_AdminClassroomGovernanceView):
    """Admin transfers classroom ownership: demote current owner(s), promote the new owner."""

    @transaction.atomic
    def post(self, request, classroom_pk):
        if not self._guard(request):
            return Response({"detail": ADMIN_ONLY}, status=http.HTTP_403_FORBIDDEN)
        classroom = get_object_or_404(Classroom, pk=classroom_pk)
        from lcup.guards import is_lcup_managed, lcup_managed_response

        if is_lcup_managed(classroom):  # the owner becomes the teacher, which lc-up sets
            return lcup_managed_response(["teacher"])
        user, role = self._teacher_user(request.data.get("user_id"))
        if role not in ("teacher", "super_admin"):
            return Response({"detail": "Yangi guruh egasi o'qituvchi bo'lishi kerak."}, status=http.HTTP_400_BAD_REQUEST)

        ClassroomMembership.objects.filter(
            classroom=classroom,
            role__in=[ClassroomMembership.ROLE_OWNER, ClassroomMembership.ROLE_ADMIN],
        ).update(role=ClassroomMembership.ROLE_TEACHER)
        ClassroomMembership.objects.update_or_create(
            classroom=classroom,
            user=user,
            defaults={"role": ClassroomMembership.ROLE_OWNER, "status": ClassroomMembership.STATUS_ACTIVE},
        )
        classroom.teacher = user
        classroom.save(update_fields=["teacher", "updated_at"])
        return Response({"detail": "Guruh egasi o'zgartirildi.", "classroom_id": classroom.pk, "owner_id": user.pk})


class ClassroomGovernanceDeleteView(_AdminClassroomGovernanceView):
    """Admin governance: delete ANY classroom (admin / super_admin only).

    The operational ``ClassroomViewSet.destroy`` is owner-only and membership-scoped, so
    admins (non-members) get 403 there. This is the explicit governance delete path.
    """

    @transaction.atomic
    def delete(self, request, classroom_pk):
        if not self._guard(request):
            return Response({"detail": ADMIN_ONLY}, status=http.HTTP_403_FORBIDDEN)
        classroom = get_object_or_404(Classroom, pk=classroom_pk)
        from lcup.guards import is_lcup_managed, lcup_managed_response

        if is_lcup_managed(classroom):
            return lcup_managed_response(
                ["class"], detail="Bu guruh lc-up guruhiga bog'langan. Guruhni lc-up'da arxivlang yoki o'chiring."
            )
        from .seat_actions import closing_refusal

        refusal = closing_refusal(classroom)
        if refusal:
            return Response({"detail": refusal, "code": "students_in_class"}, status=http.HTTP_409_CONFLICT)
        from django.db.models import ProtectedError

        from .lesson_changes import DELETE_REFUSED

        try:
            classroom.delete()
        except ProtectedError:  # its lesson changes, the only PROTECT pointing at a class: archive it instead
            return Response(DELETE_REFUSED, status=http.HTTP_409_CONFLICT)
        return Response(status=http.HTTP_204_NO_CONTENT)


class SupportTeacherAssignView(_AdminClassroomGovernanceView):
    """Assign / unassign a support teacher on a classroom.

    Deliberately NOT ``AssignTeacherView``. That endpoint overwrites the single
    ``Classroom.teacher`` FK, so routing a support teacher through it would silently evict the
    real teacher — the class would end up with a support teacher listed as its teacher and
    nobody would notice until someone looked.

    A support teacher is a MEMBERSHIP, not a classroom attribute: it holds
    ``ClassroomMembership.ROLE_TA``, whose capability matrix is already written and tested
    (grade, take attendance, create assignments; no settings, no roster, no ranking config).
    Several support teachers can serve one classroom, which a single FK could never express.

    Subject alignment is enforced here rather than left to the booking flow: a Maths support
    teacher assigned to an English class would become bookable by English students for help
    they cannot give, and the error would surface as a wasted appointment rather than a 400.
    """

    def _support_membership_qs(self, classroom):
        return ClassroomMembership.objects.filter(
            classroom=classroom,
            role=ClassroomMembership.ROLE_TA,
            status__in=ClassroomMembership.NON_REMOVED_STATUSES,
        ).select_related("user")

    def get(self, request, classroom_pk):
        classroom = get_object_or_404(Classroom, pk=classroom_pk)
        caps = classroom_capabilities(request.user, classroom)
        # Readable by the teaching team as well as admins: a teacher needs to know who is
        # supporting their class, and a support teacher needs to see their own colleagues.
        if not (self._guard(request) or caps.is_staff):
            return Response({"detail": "Forbidden."}, status=http.HTTP_403_FORBIDDEN)
        return Response({
            "support_teachers": [
                {
                    "user_id": m.user_id,
                    "name": _display_name(m.user),
                    "email": m.user.email,
                    "subject": getattr(m.user, "subject", None),
                    # Whether STUDENTS can actually book this person, which is not the same
                    # question as whether they hold the membership.
                    #
                    # There are two doors onto ROLE_TA and only one of them checks the account
                    # role: this endpoint requires ROLE_SUPPORT_TEACHER, while the roster's
                    # "Make TA" button lets an owner promote any member. `support.py` requires
                    # the membership AND the account to agree (see SUPPORT_ACCOUNT_ROLE), so a
                    # plain teacher holding a TA membership shows up here as support staff and
                    # is invisible on every student's booking calendar.
                    #
                    # Zero accounts are in that state on production today. It is reported
                    # rather than filtered precisely because of that: hiding the row would
                    # make an admin who used the wrong button see their assignment silently
                    # vanish, which is a worse thing to debug than a row that says why.
                    "is_bookable": (
                        normalized_role(m.user) == acc_const.ROLE_SUPPORT_TEACHER
                        and m.status == ClassroomMembership.STATUS_ACTIVE
                    ),
                }
                for m in self._support_membership_qs(classroom)
            ]
        })

    @transaction.atomic
    def post(self, request, classroom_pk):
        if not self._guard(request):
            return Response({"detail": ADMIN_ONLY}, status=http.HTTP_403_FORBIDDEN)
        classroom = get_object_or_404(Classroom, pk=classroom_pk)
        user, role = self._teacher_user(request.data.get("user_id"))

        if role != acc_const.ROLE_SUPPORT_TEACHER:
            return Response(
                {"detail": "Bu foydalanuvchi yordamchi o'qituvchi emas."}, status=http.HTTP_400_BAD_REQUEST
            )
        # `covers_domain_subject`, not a `!=` on the raw field: a support teacher whose
        # subject is "both" covers this classroom and a direct comparison would refuse them
        # for every class in the school.
        if not covers_domain_subject(user, classroom.domain_subject):
            return Response(
                {
                    "detail": (
                        f"Fan mos emas: bu yordamchi o'qituvchining fani "
                        f"{getattr(user, 'subject', None) or 'belgilanmagan'}, guruhniki esa "
                        f"{classroom.domain_subject}."
                    )
                },
                status=http.HTTP_400_BAD_REQUEST,
            )

        membership, created = ClassroomMembership.objects.update_or_create(
            classroom=classroom,
            user=user,
            defaults={
                "role": ClassroomMembership.ROLE_TA,
                "status": ClassroomMembership.STATUS_ACTIVE,
            },
        )
        # Classroom.teacher is deliberately untouched.
        return Response(
            {
                "detail": "Yordamchi o'qituvchi tayinlandi.",
                "classroom_id": classroom.pk,
                "user_id": user.pk,
                "created": created,
            },
            status=http.HTTP_201_CREATED if created else http.HTTP_200_OK,
        )

    @transaction.atomic
    def delete(self, request, classroom_pk, user_id):
        if not self._guard(request):
            return Response({"detail": ADMIN_ONLY}, status=http.HTTP_403_FORBIDDEN)
        classroom = get_object_or_404(Classroom, pk=classroom_pk)
        membership = ClassroomMembership.objects.filter(
            classroom=classroom, user_id=user_id, role=ClassroomMembership.ROLE_TA
        ).first()
        if membership is None:
            return Response(
                {"detail": "Bu foydalanuvchi guruhning yordamchi o'qituvchisi emas."},
                status=http.HTTP_404_NOT_FOUND,
            )
        # Soft removal, matching every other membership exit: the row and its history survive
        # so past grading and attendance keep their author.
        membership.status = ClassroomMembership.STATUS_REMOVED
        membership.save(update_fields=["status"])
        return Response({"detail": "Yordamchi o'qituvchi olib tashlandi.", "user_id": int(user_id)})


class ClassroomGovernanceUpdateView(_AdminClassroomGovernanceView):
    """``PATCH /api/classes/<pk>/details/`` — edit a classroom's information from the console.

    **Its own endpoint rather than the ordinary ``PATCH /api/classes/<pk>/``**, for the same
    reason the branch setter has one. ``ClassroomViewSet.get_queryset`` is membership-scoped
    for everyone, super_admin included, so the generic detail route raises PermissionDenied
    for any admin who is not a member of that class — which is nearly all of them, since
    membership is only granted to the admin who happened to CREATE it. An ops console that
    could only edit the classes its own operator made would be a governance page in name only.

    ``subject`` is deliberately not editable here. A classroom's subject decides which journal
    binds to it, which assessments its level admits and which support teachers cover it;
    flipping it on a running class would strand released homework and leave the students
    holding work from a course they are no longer on. Making a new classroom is the honest
    way to change subject, and the roster tools already exist to move students into it.
    """

    #: What an administrator may change after the fact.
    #:
    #: `name` and `level` are here even though they are load-bearing — a mis-typed name and a
    #: mis-tagged level are exactly the mistakes this page exists to correct, and the level
    #: is validated against the subject by the serializer.
    EDITABLE = (
        "name",
        "level",
        "description",
        "lesson_days",
        "lesson_time",
        "lesson_hours",
        "start_date",
        "room_number",
        "branch",
        "telegram_group_url",
        # The numeric chat id, which is what switches the class group from a static link
        # into one the bot administers. It has to be listed: this whitelist is the exact
        # mechanism that silently dropped `branch` from every classroom made through the
        # ops form, and a chat id that never lands reads as "the integration is broken"
        # rather than "the field was discarded".
        "telegram_chat_id",
        "max_students",
        "monthly_price",
        "schedule_summary",
        "is_active",
    )

    @transaction.atomic
    def patch(self, request, classroom_pk):
        if not self._guard(request):
            return Response({"detail": ADMIN_ONLY}, status=http.HTTP_403_FORBIDDEN)
        classroom = get_object_or_404(Classroom, pk=classroom_pk)

        from .seat_actions import class_terms_changed
        from .serializers import ClassroomAdminSerializer, ClassroomSerializer

        payload = {k: v for k, v in (request.data or {}).items() if k in self.EDITABLE}
        from lcup.guards import is_lcup_managed, lcup_managed_response, lcup_owned_changes

        # A paired class's details are lc-up's (lcup.follow.follow_details): a change made here would
        # be undone at the next sync. Checked on what would actually be saved, so the ops form may
        # post every field whole as long as it leaves lc-up's ones as they are.
        if is_lcup_managed(classroom):
            changed = lcup_owned_changes(classroom, payload)
            if changed:
                return lcup_managed_response(changed)
        if not payload:
            # Silence would look like success. An admin whose form sent only fields this
            # endpoint refuses should be told, not shown a 200 and an unchanged classroom.
            return Response(
                {
                    "detail": (
                        "O'zgartiriladigan maydon yuborilmadi. O'zgartirish mumkin bo'lgan maydonlar: "
                        + ", ".join(self.EDITABLE)
                        + "."
                    )
                },
                status=http.HTTP_400_BAD_REQUEST,
            )

        terms = (classroom.monthly_price, classroom.lesson_days)
        serializer = ClassroomAdminSerializer(classroom, data=payload, partial=True)
        serializer.is_valid(raise_exception=True)
        # The form posts every field whole, so only a price that would change asks for ``set_prices``.
        new_price = serializer.validated_data.get("monthly_price", classroom.monthly_price)
        if new_price != classroom.monthly_price:
            require(request.user, acc_const.PERM_SET_PRICES)
        if classroom.is_active and serializer.validated_data.get("is_active", True) is False:
            from .seat_actions import closing_refusal

            refusal = closing_refusal(classroom)
            if refusal:  # archived with students in it, their seats would go on paying for a group that is gone
                return Response({"detail": refusal, "code": "students_in_class"}, status=http.HTTP_409_CONFLICT)
        serializer.save()
        classroom.refresh_from_db()
        if terms != (classroom.monthly_price, classroom.lesson_days):
            class_terms_changed(classroom)
        return Response(ClassroomSerializer(classroom, context={"request": request}).data)


class _IsDeskStaff(IsAuthenticated):
    def has_permission(self, request, view):
        return super().has_permission(request, view) and is_global_scope_staff(request.user)


class TeacherChoicesView(APIView):
    """Who the "Add classroom" form offers as the teacher and as support teachers.

    The form used to read the whole user directory (``/api/users/``), which needs ``manage_users`` or
    ``assign_access``; an administrator the owner had changed got an empty list and the class's teacher
    became its creator. This list opens with what creating a class needs (``create_classroom``, desk staff
    only, the same as the create endpoint) and carries nothing but who can teach."""

    permission_classes = [_IsDeskStaff, HasManageClassrooms]

    def get(self, request):
        def rows(role):
            people = User.objects.filter(role=role, is_active=True).order_by("first_name", "last_name", "email")
            return [
                {
                    "id": person.pk,
                    "name": " ".join(filter(None, [person.first_name, person.last_name])).strip()
                    or person.email
                    or person.username
                    or f"#{person.pk}",
                    "email": person.email or "",
                    "subject": person.subject,
                }
                for person in people
            ]

        return Response(
            {"teachers": rows(acc_const.ROLE_TEACHER), "support_teachers": rows(acc_const.ROLE_SUPPORT_TEACHER)}
        )
