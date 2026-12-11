from collections import defaultdict
import json
import logging
import mimetypes
import os
from datetime import timedelta
from statistics import mean

from django.conf import settings
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import IntegrityError, transaction
from django.db.models import Avg, Count, Exists, OuterRef, Q
from django.db.models.functions import Coalesce
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.pagination import PageNumberPagination
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError as DRFValidationError
from rest_framework.decorators import action
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework.viewsets import ModelViewSet, ReadOnlyModelViewSet
from rest_framework.parsers import MultiPartParser, FormParser, JSONParser

from access import constants as acc_const
from access.models import UserAccess
from access.services import (
    actor_subject_probe_for_domain_perm,
    authorize,
    is_global_scope_staff,
    normalized_role,
)

from exams.models import PracticeTest, TestAttempt
from users.permissions import IsAuthenticatedAndNotFrozen
from users.photos import profile_image_url

from .submission_validation import validate_submission_upload

from .models import (
    Classroom,
    ClassroomMembership,
    ClassPost,
    Assignment,
    AssignmentExtraAttachment,
    Submission,
    SubmissionFile,
    HomeworkStagedUpload,
    SubmissionReview,
    SubmissionAuditEvent,
    ClassroomStreamItem,
    ClassComment,
    assignment_target_practice_test_ids,
    grant_practice_test_library_access_for_assignment,
    submission_workflow_status,
)
from .submission_audit import audit_submission_event
from .stale_storage_cleanup import get_homework_storage_observability
from .db_retry import db_retry_operation
from .metrics import record_homework_submit_attempt, record_homework_submit_error, record_homework_submit_success
from .submission_limits import max_batch_upload_bytes, max_files_per_submission
from .submission_uploads import abandon_staged_uploads, stream_upload_to_storage
from .homework_auto_submit import (
    sync_practice_submission_for_assignment,
    sync_practice_submissions_for_class,
)
from .capabilities import can as has_cap
from .views_rankings import resolve_ranking_visibility
from .throttles import HomeworkSubmitClassThrottle, HomeworkSubmitGlobalThrottle, HomeworkSubmitThrottle
from .submission_state import (
    assert_student_edit_allowed,
    assert_teacher_grade_allowed,
    assert_teacher_return_allowed,
)
logger = logging.getLogger("security.classes")


class SubmitFlowError(Exception):
    """Nested submit phases raise this to return a DRF Response without deep returns."""

    __slots__ = ("response",)

    def __init__(self, response: Response):
        self.response = response


def _audit(sub: Submission, user, event_type: str, payload: dict | None = None) -> None:
    """Append-only audit with submission revision for traceability."""
    audit_submission_event(
        sub.pk,
        getattr(user, "pk", None),
        event_type,
        payload,
        submission_revision=sub.revision,
    )


def _revision_conflict_response(s: Submission) -> Response:
    return Response(
        {"detail": "Submission was modified. Refresh and try again.", "revision": s.revision},
        status=status.HTTP_409_CONFLICT,
    )


def _emit_grade_realtime(classroom_id: int, student_id: int) -> None:
    from realtime.services import emit_to_classroom_members, emit_to_user

    emit_to_classroom_members(
        classroom_id=classroom_id,
        event_type="stream.updated",
        payload={"classroom_id": classroom_id, "reason": "grade"},
    )
    emit_to_user(
        user_id=student_id,
        event_type="workspace.updated",
        payload={"classroom_id": classroom_id, "reason": "grade"},
    )
    emit_to_user(
        user_id=student_id,
        event_type="notifications.updated",
        payload={"reason": "graded", "classroom_id": classroom_id},
    )
    # The hint above tells an open tab to refetch; this writes the thing it refetches. Both,
    # because the hint is lossy by design and reaped after 24h — a student who was not looking
    # at the page when their work was marked still has to find out.
    _notify_graded(classroom_id, student_id)


def _notify_graded(classroom_id: int, student_id: int) -> None:
    from django.contrib.auth import get_user_model

    from notifications import constants as note_const
    from notifications.services import notify

    from .models import Classroom

    student = get_user_model().objects.filter(pk=student_id).first()
    if student is None:
        return
    classroom = Classroom.objects.filter(pk=classroom_id).only("name").first()
    notify(
        student,
        event=note_const.EVENT_HOMEWORK_GRADED,
        title="Your work has been marked",
        body=f"in {classroom.name}" if classroom else "",
        link_url=f"/classes/{classroom_id}" if classroom_id else "/",
        # Several items in one bundle can each trigger a grade write. To the student that is
        # one piece of news, not four. The auto-grader (assessments.grading_service) reuses
        # THIS function for exactly that reason: a bundle marked partly by hand and partly
        # by the grader collapses into one notification instead of racing to write two.
        dedupe_key=f"graded:{classroom_id}:{student_id}",
    )


def _notify_class_announcement(post) -> None:
    """Tell the class their teacher has posted something. Everyone but the author.

    An announcement is the one classroom event with no other channel: homework has an
    email, a grade lands on the results page, but a post just appears in a stream nobody
    is looking at. So it is written to every ACTIVE student — REMOVED memberships are a
    soft delete and INVITED students have not joined yet, and neither is in this class.

    The author is excluded because a teacher does not need telling what they just typed,
    and because the same exclusion makes a student-authored post (a capability the class
    admin can grant) not notify its own writer.

    Best-effort throughout: resolving the roster is our own query, and it must not be able
    to fail the post that triggered it.
    """
    from notifications import constants as note_const
    from notifications.services import notify_many

    from .models import ClassroomMembership

    try:
        classroom = post.classroom
        members = (
            ClassroomMembership.objects.filter(
                classroom_id=post.classroom_id,
                role=ClassroomMembership.ROLE_STUDENT,
                status=ClassroomMembership.STATUS_ACTIVE,
            )
            .exclude(user_id=post.author_id)
            .select_related("user")
        )
        students = [m.user for m in members]
    except Exception:
        logger.exception("announcement roster failed for post %s", getattr(post, "pk", None))
        return
    if not students:
        return

    notify_many(
        students,
        event=note_const.EVENT_CLASS_ANNOUNCEMENT,
        title=f"New announcement in {classroom.name}"[:160],
        # The stream shows the post in full; the bell carries enough of it to decide
        # whether to open the class now or after dinner.
        body=(post.content or "").strip()[:180],
        # The classroom page, not a per-post route: announcements have no detail page of
        # their own, and this is the student console path (staff read /teacher/...).
        link_url=f"/classes/{post.classroom_id}",
        # One post is one piece of news. An edit inside the dedupe window refreshes the
        # wording of the row already sitting in the bell rather than adding a second.
        dedupe_key=f"announcement:{post.pk}",
    )


def _emit_return_realtime(classroom_id: int, student_id: int) -> None:
    from realtime.services import emit_to_classroom_members, emit_to_user

    emit_to_classroom_members(
        classroom_id=classroom_id,
        event_type="stream.updated",
        payload={"classroom_id": classroom_id, "reason": "submission_returned"},
    )
    emit_to_user(
        user_id=student_id,
        event_type="workspace.updated",
        payload={"classroom_id": classroom_id, "reason": "submission_returned"},
    )


class StreamPagination(PageNumberPagination):
    page_size = 20
    page_size_query_param = "page_size"
    max_page_size = 50


def _actor_brief(user, request=None):
    return {
        "id": user.id,
        "email": user.email,
        "username": getattr(user, "username", None),
        "first_name": user.first_name or "",
        "last_name": user.last_name or "",
        "profile_image_url": profile_image_url(user, request),
    }


def _build_stream_payload(items: list, request):
    """Hydrate stream rows with nested post / assignment / submission summaries."""
    post_ids = [i.related_id for i in items if i.stream_type == ClassroomStreamItem.TYPE_POST]
    assign_ids = [i.related_id for i in items if i.stream_type == ClassroomStreamItem.TYPE_ASSIGNMENT]
    sub_ids = [i.related_id for i in items if i.stream_type == ClassroomStreamItem.TYPE_SUBMISSION]

    posts = {p.id: p for p in ClassPost.objects.filter(pk__in=post_ids).select_related("author")}
    assigns = {a.id: a for a in Assignment.objects.filter(pk__in=assign_ids).select_related("created_by")}
    subs = {
        s.id: s
        for s in Submission.objects.filter(pk__in=sub_ids)
        .select_related("student", "assignment", "attempt", "attempt__practice_test", "review", "review__teacher")
        .prefetch_related("files")
    }

    out = []
    for it in items:
        actor = _actor_brief(it.actor, request)
        row = {
            "id": it.id,
            "type": it.stream_type,
            "created_at": it.created_at,
            "actor": actor,
        }
        if it.stream_type == ClassroomStreamItem.TYPE_POST:
            p = posts.get(it.related_id)
            if not p:
                continue
            row["post"] = ClassPostSerializer(p, context={"request": request}).data
        elif it.stream_type == ClassroomStreamItem.TYPE_ASSIGNMENT:
            a = assigns.get(it.related_id)
            if not a:
                continue
            row["assignment"] = AssignmentSerializer(a, context={"request": request}).data
        else:
            s = subs.get(it.related_id)
            if not s:
                continue
            row["submission"] = SubmissionSerializer(s, context={"request": request}).data
            row["assignment_preview"] = {
                "id": s.assignment_id,
                "title": s.assignment.title,
                "due_at": s.assignment.due_at.isoformat() if s.assignment.due_at else None,
            }
        out.append(row)
    return out


class _ClassroomMemberGateMixin:
    """Fail closed with 403 when classroom exists but the user is not a member (no silent empty lists)."""

    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        classroom_pk = self.kwargs.get("classroom_pk")
        if not classroom_pk:
            return
        c = Classroom.objects.filter(pk=classroom_pk).first()
        if c is None:
            return
        if not c.memberships.filter(user=request.user).exclude(
            status=ClassroomMembership.STATUS_REMOVED
        ).exists():
            raise PermissionDenied(detail="You do not have access to this classroom.")


from .serializers import (
    ClassroomSerializer,
    ClassroomAdminSerializer,
    ClassroomCreateSerializer,
    ClassroomMembershipSerializer,
    ClassPostSerializer,
    AssignmentSerializer,
    SubmissionSerializer,
    SubmitSerializer,
    SubmissionReviewUpsertSerializer,
    SubmissionReturnSerializer,
    SubmissionAuditEventReadSerializer,
    ClassCommentSerializer,
)


def annotate_member_counts(qs):
    """Annotate the two head-counts a classroom row can show.

    ``student_count`` is the one the UI labels "Students", so it counts exactly what the
    roster beside it lists: ACTIVE memberships with role STUDENT. The ops directory used to
    show a bare ``Count("memberships")`` under that label, which counted the teacher, every
    support teacher and TA, and — because removal is a soft delete — every student who had
    ever been removed. A class of eight could read as fifteen.

    ``members_count`` stays available for callers that mean the whole teaching-and-learning
    group, and excludes REMOVED for the same soft-delete reason.

    ``distinct=True`` on both: these are aggregates over a multi-valued relation, and a
    caller that later joins another one would otherwise multiply the counts. A queryset-level
    ``.distinct()`` does not reach inside an aggregate.
    """
    not_removed = ~Q(memberships__status=ClassroomMembership.STATUS_REMOVED)
    return qs.annotate(
        members_count=Count("memberships", filter=not_removed, distinct=True),
        student_count=Count(
            "memberships",
            filter=Q(
                memberships__role=ClassroomMembership.ROLE_STUDENT,
                memberships__status=ClassroomMembership.STATUS_ACTIVE,
            )
            # A demo (trial) seat holds a chair but is not a student: counted apart.
            & ~Q(memberships__seat_status=ClassroomMembership.SEAT_TRIAL),
            distinct=True,
        ),
    )


class ClassroomViewSet(ModelViewSet):
    """
    - List: classes the current user is a member of
    - Create: admin only (creates admin membership for creator)
    """

    permission_classes = [IsAuthenticatedAndNotFrozen]
    queryset = Classroom.objects.all()

    def get_queryset(self):
        user = self.request.user
        # Membership is a soft delete (status=REMOVED). Gate visibility on a
        # non-removed membership, and count only non-removed members.
        active_membership = ClassroomMembership.objects.filter(
            classroom=OuterRef("pk"), user=user
        ).exclude(status=ClassroomMembership.STATUS_REMOVED)
        member_qs = annotate_member_counts(
            Classroom.objects.filter(Exists(active_membership))
        ).distinct()
        # Membership-scoped for EVERYONE, incl. super_admin (fail-closed): each user sees only
        # the classrooms they are actually a member of, and opening a class only works for its
        # members. This keeps the "Classes" UX private and avoids admins landing in empty
        # non-member classrooms. Admin/ops directory-wide list is a separate endpoint action.
        return member_qs

    def get_serializer_class(self):
        if self.action in ("create", "update", "partial_update"):
            return ClassroomCreateSerializer
        return ClassroomSerializer

    @action(detail=False, methods=["get"], permission_classes=[IsAuthenticatedAndNotFrozen], url_path="my-assignments")
    def my_assignments(self, request):
        """
        Returns ALL assignments across ALL classrooms the current user is enrolled in,
        with ``workflow_status`` and ``assessment_homework`` hydrated.

        This replaces the previous N+1 per-classroom fetch pattern on the student
        assessment workspace and dashboard. One request → full assignment surface.

        Response: { count, items: [ { ...assignment, classroom_id, classroom_name,
                                      workflow_status, assessment_homework } ] }
        """
        user = request.user
        enrolled = list(
            Classroom.objects.filter(
                memberships__user=user,
                memberships__status__in=ClassroomMembership.NON_REMOVED_STATUSES,
            )
            .only("id", "name", "subject")
            .distinct()
        )
        if not enrolled:
            return Response({"count": 0, "items": []})

        classroom_ids = [c.id for c in enrolled]
        classroom_map = {c.id: c for c in enrolled}

        # Single query: all PUBLISHED assignments across enrolled classrooms.
        # This is a student surface (dashboard, /assessments, analytics, the iOS app),
        # so DRAFT and ARCHIVED work is never part of it — the same rule the
        # per-classroom list applies for non-staff. It is not cosmetic: the payload
        # carries no status, so no client can filter it back out, and an assessment
        # reachable from here is also startable.
        #
        # Homework only, for the same reason: the payload carries no category either, and
        # every consumer — the web To-do, /assessments, the iOS homework list — reads it as
        # homework. Classwork lives in each classroom's Classwork tab.
        assignments = list(
            Assignment.objects.homework()
            .filter(
                classroom_id__in=classroom_ids,
                status=Assignment.STATUS_PUBLISHED,
            )
            .select_related(
                "classroom",
                "created_by",
                "mock_exam",
                "practice_test_pack",
            )
            .prefetch_related("assessment_homeworks__assessment_set")
            .annotate(_given_at=Coalesce("published_at", "created_at"))
            .order_by("classroom_id", "-_given_at", "-id")
        )

        # Batch all practice-test metadata (title / subject / question count) for the
        # redesigned homework cards + meta tiles in ONE query — avoids an N+1 per row.
        ids_by_assignment: dict[int, list[int]] = {}
        all_pt_ids: set[int] = set()
        for a in assignments:
            ids = assignment_target_practice_test_ids(a) or []
            ids_by_assignment[a.id] = ids
            all_pt_ids.update(ids)
        pt_meta: dict[int, dict] = {}
        if all_pt_ids:
            for pt in PracticeTest.objects.filter(id__in=all_pt_ids).prefetch_related("modules__questions"):
                # Sections are labelled by collection_name (title is usually blank).
                _name = (getattr(pt, "collection_name", "") or "").strip() or (pt.title or "").strip()
                pt_meta[pt.id] = {
                    "title": (pt.title or "").strip(),
                    "name": _name,
                    "subject": getattr(pt, "subject", None),
                    "qcount": sum(m.questions.count() for m in pt.modules.all()),
                }

        def _practice_qcount(assign_id: int) -> int:
            return sum(pt_meta.get(i, {}).get("qcount", 0) for i in ids_by_assignment.get(assign_id, []))

        # Assessment set active-question counts (one grouped query) — powers the
        # "N questions" line on the To-do cards + the score denominator fallback.
        assess_qcount: dict[int, int] = {}
        set_ids = {
            hw.assessment_set_id
            for a in assignments
            for hw in a.assessment_homeworks.all()
            if hw.assessment_set_id
        }
        if set_ids:
            try:
                from assessments.models import AssessmentQuestion
                from django.db.models import Count

                for row in (
                    AssessmentQuestion.objects.filter(assessment_set_id__in=set_ids, is_active=True)
                    .values("assessment_set_id")
                    .annotate(n=Count("id"))
                ):
                    assess_qcount[row["assessment_set_id"]] = row["n"]
            except Exception:
                logger.exception("my_assignments: assessment qcount failed user_id=%s", user.pk)

        # Build submission map for this student (one query).
        subs_map = {
            s.assignment_id: s
            for s in Submission.objects.filter(
                student=user,
                assignment__classroom_id__in=classroom_ids,
            ).select_related("review")
        }

        # Per-HOMEWORK attempt state — a homework (Assignment) can bundle several
        # assessments, so progress is keyed by homework_id (each carries its own
        # workflow_status + score) and grouped by assignment for the payload.
        # Vocabulary links, batched. Without this the endpoint reported no vocabulary at
        # all, so a homework whose entire content was a word set looked EMPTY to any
        # client that trusts this payload — which is what the phone does.
        vocab_by_assignment: dict[int, list] = {}   # assignment_id → [vocab payload]
        try:
            from django.db.models import Count as _Count
            from vocabulary.models import VocabHomework, VocabSetItem, VocabStudySession

            assignment_ids = [a.id for a in assignments]
            vocab_rows = [
                v for v in VocabHomework.objects.filter(assignment_id__in=assignment_ids)
                .select_related("vocab_set__section")
                if v.vocab_set_id
            ]
            if vocab_rows:
                vocab_set_ids = [v.vocab_set_id for v in vocab_rows]
                # order_by() is load-bearing: VocabSetItem has a default ordering, and
                # Django folds ordering columns into the GROUP BY, which would split the
                # counts per (vocab_set, order) pair.
                word_counts = dict(
                    VocabSetItem.objects.filter(vocab_set_id__in=vocab_set_ids)
                    .values_list("vocab_set")
                    .order_by()
                    .annotate(n=_Count("id"))
                )
                sessions = VocabStudySession.objects.filter(user=user, vocab_set_id__in=vocab_set_ids)
                done_ids = set(
                    sessions.filter(completed_at__isnull=False).values_list("vocab_set_id", flat=True)
                )
                open_ids = set(
                    sessions.filter(completed_at__isnull=True).values_list("vocab_set_id", flat=True)
                )
                for v in vocab_rows:
                    vset = v.vocab_set
                    # A set is complete once ANY study mode has been finished on it —
                    # the platform-wide completion rule.
                    if vset.id in done_ids:
                        state = "completed"
                    elif vset.id in open_ids:
                        state = "in_progress"
                    else:
                        state = "not_started"
                    vocab_by_assignment.setdefault(v.assignment_id, []).append({
                        "id": v.id,
                        "set_id": vset.id,
                        "set_title": vset.title,
                        "section_title": getattr(getattr(vset, "section", None), "title", "") or "",
                        "word_count": word_counts.get(vset.id, 0),
                        "state": state,
                    })
        except Exception:
            logger.exception("my_assignments: vocabulary hydration failed user_id=%s", user.pk)

        hw_progress_by_id: dict[int, dict] = {}   # homework_id → progress payload
        hws_by_assignment: dict[int, list] = {}   # assignment_id → [HomeworkAssignment]
        try:
            from assessments.models import (
                HomeworkAssignment as AssessHW,
                AssessmentAttempt,
                AssessmentResult,
                AssessmentAnswer,
            )
            from django.db.models import Count

            hw_rows = list(
                AssessHW.objects.filter(classroom_id__in=classroom_ids).select_related("assessment_set")
            )
            for h in hw_rows:
                hws_by_assignment.setdefault(h.assignment_id, []).append(h)
            if hw_rows:
                latest_by_hw: dict[int, AssessmentAttempt] = {}
                for att in AssessmentAttempt.objects.filter(
                    student=user,
                    homework_id__in=[h.id for h in hw_rows],
                ).order_by("-started_at", "-id"):
                    if att.homework_id not in latest_by_hw:
                        latest_by_hw[att.homework_id] = att

                res_by_attempt = {
                    r.attempt_id: r
                    for r in AssessmentResult.objects.filter(
                        attempt_id__in=[a.id for a in latest_by_hw.values()]
                    )
                }

                # Answered-question counts for in-progress attempts (one grouped query).
                inprog_ids = [a.id for a in latest_by_hw.values() if a.status == "in_progress"]
                answered_by_attempt: dict[int, int] = {}
                if inprog_ids:
                    for row in (
                        AssessmentAnswer.objects.filter(attempt_id__in=inprog_ids, answer__isnull=False)
                        .values("attempt_id")
                        .annotate(n=Count("id"))
                    ):
                        answered_by_attempt[row["attempt_id"]] = row["n"]

                for h in hw_rows:
                    att = latest_by_hw.get(h.id)
                    res = res_by_attempt.get(att.id) if att else None
                    set_total = assess_qcount.get(h.assessment_set_id, 0)
                    if att is None:
                        hw_progress_by_id[h.id] = {
                            "workflow_status": "not_started", "state": "not_started",
                            "attempt_id": None, "total_questions": set_total,
                        }
                    elif res is not None:
                        correct = int(res.correct_count or 0)
                        r_total = int(res.total_questions or set_total or 0)
                        hw_progress_by_id[h.id] = {
                            "workflow_status": "graded", "state": "completed", "attempt_id": att.id,
                            "graded": True, "percent": round(float(res.percent or 0)),
                            "correct_count": correct, "total_questions": r_total,
                            "missed_count": max(r_total - correct, 0),
                        }
                    elif att.status == "submitted":
                        hw_progress_by_id[h.id] = {
                            "workflow_status": "submitted", "state": "completed",
                            "attempt_id": att.id, "graded": False, "total_questions": set_total,
                        }
                    elif att.status == "in_progress":
                        last_act = getattr(att, "last_activity_at", None) or att.started_at
                        hw_progress_by_id[h.id] = {
                            "workflow_status": "in_progress", "state": "in_progress", "attempt_id": att.id,
                            "answered_count": answered_by_attempt.get(att.id, 0),
                            "total_questions": set_total,
                            "last_activity_at": last_act.isoformat() if last_act else None,
                        }
                    else:
                        hw_progress_by_id[h.id] = {
                            "workflow_status": att.status or "not_started", "state": "not_started",
                            "attempt_id": att.id, "total_questions": set_total,
                        }
        except Exception:
            logger.exception("my_assignments: assessment hydration failed user_id=%s", user.pk)

        items = []
        for a in assignments:
            hws = hws_by_assignment.get(a.id, [])
            hw = hws[0] if hws else None
            hw_set = getattr(hw, "assessment_set", None) if hw else None

            # Per-assessment payload (a bundle can hold several). Each carries its own
            # set metadata + attempt state so the board renders one card per assessment.
            assessment_homeworks = []
            for h in hws:
                s = getattr(h, "assessment_set", None)
                assessment_homeworks.append({
                    "homework_id": h.id,
                    "set": ({
                        "id": s.id, "subject": s.subject, "category": s.category,
                        "title": s.title, "description": getattr(s, "description", ""),
                    } if s else None),
                    "progress": hw_progress_by_id.get(h.id),
                })

            # Determine workflow_status: assessment path takes precedence (first assessment).
            first_progress = hw_progress_by_id.get(hw.id) if hw else None
            if hw is not None:
                wf = (first_progress or {}).get("workflow_status", "not_started")
            else:
                wf = submission_workflow_status(subs_map.get(a.id))

            # Back-compat singular payload = first assessment.
            assessment_homework_payload = assessment_homeworks[0] if assessment_homeworks else None

            classroom = classroom_map.get(a.classroom_id)
            pt_ids = ids_by_assignment.get(a.id, [])

            # Explicit content type (mirrors AssignmentSerializer.get_content_type precedence).
            if hw is not None:
                content_type = "assessment"
            elif a.mock_exam_id:
                content_type = "mock"
            elif a.practice_test_pack_id or a.practice_test_pack_ids:
                content_type = "practice"
            elif a.practice_test_id or a.practice_test_ids:
                content_type = "pastpaper"
            elif a.module_id:
                content_type = "module"
            else:
                content_type = "file"

            # Openable contents (name + item count) for the launcher cards — same order
            # the detail launcher renders them: assessment, mock, practice pack, past paper.
            contents = []
            for h in hws:
                s = getattr(h, "assessment_set", None)
                contents.append({
                    "kind": "QUIZ",
                    "title": (getattr(s, "title", None) or "Assessment"),
                    "item_count": assess_qcount.get(h.assessment_set_id, 0) or None,
                    "homework_id": h.id,
                })
            if a.mock_exam_id:
                mock = a.mock_exam
                contents.append({"kind": "MOCK", "title": (getattr(mock, "title", None) or getattr(mock, "name", None) or "Mock Exam"), "item_count": _practice_qcount(a.id)})
            if a.practice_test_pack_id:
                pack = a.practice_test_pack
                contents.append({"kind": "PRACTICE", "title": (getattr(pack, "title", None) or getattr(pack, "name", None) or "Practice Test"), "item_count": _practice_qcount(a.id)})
            elif a.practice_test_id or a.practice_test_ids:
                secs = [pt_meta[i]["name"] for i in pt_ids if i in pt_meta and pt_meta[i].get("name")]
                uniq = list(dict.fromkeys(secs))
                if len(secs) == 1:
                    pp_title = secs[0]
                elif len(uniq) == 1:
                    pp_title = uniq[0]  # full paper: sections share one collection_name
                elif len(secs) > 1:
                    pp_title = f"Past Paper · {len(secs)} sections"
                else:
                    pp_title = "Past Paper"
                contents.append({"kind": "PASTPAPER", "title": pp_title, "item_count": _practice_qcount(a.id)})

            # Dominant section subject for the SECTION tile.
            if hw_set is not None:
                content_subject = hw_set.subject
            elif pt_ids and pt_ids[0] in pt_meta:
                content_subject = pt_meta[pt_ids[0]]["subject"]
            else:
                content_subject = classroom.subject if classroom else None

            # TASKS count.
            if content_type == "assessment":
                item_count = sum(assess_qcount.get(h.assessment_set_id, 0) for h in hws) or None
            elif content_type in ("pastpaper", "practice", "mock"):
                item_count = _practice_qcount(a.id)
            else:
                item_count = None

            # Back-compat resume attempt_id = first assessment's in-progress attempt.
            first_attempt_id = (
                first_progress.get("attempt_id")
                if first_progress and first_progress.get("workflow_status") == "in_progress"
                else None
            )

            items.append({
                "id": a.id,
                "title": a.title,
                "due_at": a.due_at.isoformat() if a.due_at else None,
                "created_at": a.created_at.isoformat(),
                "assigned_at": (a.published_at or a.created_at).isoformat() if (a.published_at or a.created_at) else None,
                "classroom_id": a.classroom_id,
                "classroom_name": classroom.name if classroom else f"Class #{a.classroom_id}",
                "classroom_subject": classroom.subject if classroom else None,
                "content_type": content_type,
                "contents": contents,
                "item_count": item_count,
                "subject": content_subject,
                "workflow_status": wf,
                "assessment_homework": assessment_homework_payload,
                # Full per-assessment list (a bundle can hold several) — the board
                # renders one card per entry keyed by homework_id.
                "assessment_homeworks": assessment_homeworks,
                "vocab_homeworks": vocab_by_assignment.get(a.id, []),
                "assessment_progress": first_progress,
                # attempt_id is present only when workflow_status == "in_progress".
                "attempt_id": first_attempt_id,
                "has_practice_content": bool(
                    assignment_target_practice_test_ids(a) or bool(hws)
                ),
            })

        return Response({"count": len(items), "items": items})

    @action(detail=False, methods=["get"], permission_classes=[IsAuthenticatedAndNotFrozen], url_path="my-schedule")
    def my_schedule(self, request):
        """
        Student lessons calendar for ?from=YYYY-MM-DD&to=YYYY-MM-DD (range capped at 70 days):
          - recurring class meetings from each enrolled active classroom's lesson_days
            (ODD → Mon/Wed/Fri, EVEN → Tue/Thu/Sat) + lesson_time + subject, from start_date,
          - assigned mock/midterm tests on their practice_date,
          - published assignment due dates.
        Returns a flat ``events`` list the frontend buckets by day.
        """
        import datetime as _dt
        from exams.models import MockExam

        user = request.user

        def _parse(s):
            try:
                return _dt.date.fromisoformat(str(s))
            except (TypeError, ValueError):
                return None

        today = timezone.localdate()
        frm = _parse(request.query_params.get("from")) or today.replace(day=1)
        to = _parse(request.query_params.get("to")) or (frm + _dt.timedelta(days=41))
        if to < frm:
            frm, to = to, frm
        if (to - frm).days > 70:
            to = frm + _dt.timedelta(days=70)

        # Weekday mapping lives in classes.lesson_schedule so the calendar and the
        # homework-deadline derivation can never drift apart.
        from .lesson_schedule import began_on, lesson_weekdays

        SUBJECT_LABEL = {"MATH": "Math", "ENGLISH": "English"}

        events: list[dict] = []

        classes = list(
            Classroom.objects.filter(
                memberships__user=user,
                memberships__status__in=ClassroomMembership.NON_REMOVED_STATUSES,
                is_active=True,
            )
            .only("id", "name", "subject", "lesson_days", "lesson_time", "start_date")
            .distinct()
        )
        for c in classes:
            wd = lesson_weekdays(c)
            if not wd:
                continue
            start = c.start_date
            if start and start > frm:
                start = began_on(c)  # a class lc-up moved up a level began before its start_date
            start = start or frm
            subj = SUBJECT_LABEL.get(str(c.subject).upper(), str(c.subject or ""))
            d = frm
            while d <= to:
                if d.weekday() in wd and d >= start:
                    events.append({
                        "date": d.isoformat(),
                        "type": "class",
                        "title": c.name,
                        "sub": subj,
                        "time": c.lesson_time or "",
                        "classroom_id": c.id,
                    })
                d += _dt.timedelta(days=1)

        for m in (
            MockExam.objects.filter(assigned_users=user, practice_date__range=(frm, to))
            .only("id", "title", "kind", "practice_date")
            .distinct()
        ):
            is_mt = m.kind == MockExam.KIND_MIDTERM
            events.append({
                "date": m.practice_date.isoformat(),
                "type": "midterm" if is_mt else "mock",
                "title": m.title or ("Midterm" if is_mt else "Mock exam"),
                "sub": "Midterm · test-day conditions" if is_mt else "Full-length · test-day conditions",
                "time": "",
                "mock_exam_id": m.id,
            })

        class_ids = [c.id for c in classes]
        if class_ids:
            for a in (
                Assignment.objects.filter(
                    classroom_id__in=class_ids,
                    status=Assignment.STATUS_PUBLISHED,
                    due_at__date__range=(frm, to),
                )
                .select_related("classroom")
            ):
                dd = timezone.localtime(a.due_at).date()
                events.append({
                    "date": dd.isoformat(),
                    "type": "assignment",
                    "title": a.title,
                    "sub": f"Due · {a.classroom.name}",
                    "time": "",
                    "classroom_id": a.classroom_id,
                    "assignment_id": a.id,
                })

        return Response({"from": frm.isoformat(), "to": to.isoformat(), "events": events})

    @action(detail=False, methods=["get"], url_path="directory")
    def directory(self, request):
        """Directory-wide classroom list (governance: admin / super_admin / superuser).

        Optional ``?subject=`` / ``?level=`` narrow the list, and ``?group=1`` returns
        ``(subject, level, count)`` tallies instead of rows. Both exist for the ops
        subject → level → classroom drill-down: without them the console has to pull every
        classroom in the school to render a picker of seven buckets.

        No parameters reproduces the previous behaviour exactly.
        """
        user = request.user
        if not (getattr(user, "is_superuser", False) or normalized_role(user) in (acc_const.ROLE_SUPER_ADMIN, acc_const.ROLE_ADMIN)):
            raise PermissionDenied(detail="Guruhlar ro'yxatini ko'rishga ruxsatingiz yo'q.")
        # select_related("teacher"): get_teacher_details dereferences obj.teacher on every
        # row, so without this the directory runs one extra query per classroom — already
        # true for the teacher's name, and adding their photo would make it look like the
        # photo caused it.
        qs = (
            annotate_member_counts(Classroom.objects.select_related("teacher"))
            .distinct()
            .order_by("-created_at")
        )

        subject = (request.query_params.get("subject") or "").strip().upper()
        if subject in dict(Classroom.SUBJECT_CHOICES):
            qs = qs.filter(subject=subject)
        level = (request.query_params.get("level") or "").strip().lower()
        if level:
            # "" is a real, common value — classrooms predate the level field — so an
            # explicit bucket is needed to reach them at all.
            qs = qs.filter(level="") if level == "untagged" else qs.filter(level=level)

        if str(request.query_params.get("group") or "").strip() in ("1", "true", "yes"):
            rows = (
                Classroom.objects.values("subject", "level")
                .annotate(count=Count("id"))
                .order_by("subject", "level")
            )
            return Response({
                "groups": [
                    {
                        "subject": r["subject"],
                        "level": r["level"] or "untagged",
                        "count": r["count"],
                    }
                    for r in rows
                ]
            })

        page = self.paginate_queryset(qs)
        if page is not None:
            ser = ClassroomSerializer(page, many=True, context={"request": request})
            return self.get_paginated_response(ser.data)
        return Response(ClassroomSerializer(qs, many=True, context={"request": request}).data)

    def get_object(self):
        queryset = self.filter_queryset(self.get_queryset())
        lookup_url_kwarg = self.lookup_url_kwarg or self.lookup_field
        lookup = self.kwargs.get(lookup_url_kwarg)
        try:
            return queryset.get(**{self.lookup_field: lookup})
        except Classroom.DoesNotExist:
            if Classroom.objects.filter(pk=lookup).exists():
                raise PermissionDenied(detail="You do not have access to this classroom.")
            raise NotFound()

    def create(self, request, *args, **kwargs):
        # Classroom creation is an admin governance action: admins create classrooms and
        # assign a teacher (see AssignTeacherView). Teachers never create their own — block
        # them server-side even though they still hold PERM_CREATE_CLASSROOM (that permission
        # also gates the "assignable as class teacher" list, so it is intentionally NOT
        # revoked from the teacher role — only the create endpoint is restricted).
        if not is_global_scope_staff(request.user):
            return Response(
                {
                    "detail": "Guruhni faqat administratorlar yarata oladi. Administratordan guruh yaratib, sizni unga "
                    "o'qituvchi qilib tayinlashini so'rang."
                },
                status=status.HTTP_403_FORBIDDEN,
            )
        # Permission + subject-domain enforced via authorize(...).
        subj = (request.data or {}).get("subject")
        platform_subject = (
            acc_const.SUBJECT_MATH_PLATFORM
            if subj == Classroom.SUBJECT_MATH
            else acc_const.SUBJECT_ENGLISH_PLATFORM
            if subj == Classroom.SUBJECT_ENGLISH
            else None
        )
        if not authorize(request.user, acc_const.PERM_CREATE_CLASSROOM, subject=platform_subject):
            return Response(
                {"detail": "Guruh yaratishga ruxsatingiz yo'q."},
                status=status.HTTP_403_FORBIDDEN,
            )
        # With the group's price for whoever may set prices; a teacher's class starts without one.
        may_price = authorize(request.user, acc_const.PERM_SET_PRICES)
        serializer_class = ClassroomAdminSerializer if may_price else self.get_serializer_class()
        serializer = serializer_class(data=request.data, context=self.get_serializer_context())
        serializer.is_valid(raise_exception=True)
        teacher = serializer.validated_data.get("teacher") or request.user
        classroom = serializer.save(created_by=request.user, teacher=teacher)
        ClassroomMembership.objects.get_or_create(
            classroom=classroom, user=request.user, defaults={"role": "ADMIN"}
        )
        ClassroomMembership.objects.get_or_create(
            classroom=classroom, user=teacher, defaults={"role": "ADMIN"}
        )
        dom = (
            acc_const.DOMAIN_MATH
            if classroom.subject == Classroom.SUBJECT_MATH
            else acc_const.DOMAIN_ENGLISH
        )
        UserAccess.objects.get_or_create(
            user=request.user,
            subject=dom,
            classroom=classroom,
            defaults={"granted_by": request.user},
        )
        # Optional: assign the classroom's teacher at creation (admin picks them in the
        # create form). Done server-side so the teacher is auto-enrolled as an ACTIVE
        # teacher member in the SAME request — no fragile client-side second call that can
        # partially fail. Parity with AssignTeacherView.
        assigned = self._assign_initial_teacher(classroom, (request.data or {}).get("teacher_id"))
        if assigned is not None:
            teacher = assigned
        # Same reasoning as the teacher above: an admin who picks support staff in the create
        # form gets the membership written in the SAME request, rather than a second call
        # from the browser that can fail on its own and leave a classroom half-set-up.
        support_added = self._assign_initial_support_teachers(
            classroom, (request.data or {}).get("support_teacher_ids")
        )
        logger.info(
            "classroom_created id=%s subject=%s created_by_id=%s teacher_id=%s",
            classroom.pk,
            classroom.subject,
            request.user.pk,
            getattr(teacher, "pk", None),
        )
        out = ClassroomSerializer(classroom, context={"request": request}).data
        # Reported rather than assumed. `_assign_initial_support_teachers` skips an id it
        # cannot honour (wrong account role, wrong subject) instead of failing the whole
        # creation, so the caller has to be told which ones actually landed — otherwise a
        # subject mismatch looks exactly like success.
        out["support_teacher_ids"] = support_added
        return Response(out, status=status.HTTP_201_CREATED)

    def _assign_initial_teacher(self, classroom, teacher_id):
        """Set ``classroom.teacher`` and enroll them as an ACTIVE teacher member.

        Used at creation so an admin who picks a teacher in the create form gets the teacher
        auto-added in the same request (parity with :class:`AssignTeacherView`). Returns the
        assigned teacher, or ``None`` when no valid ``teacher_id`` was supplied.
        """
        if not teacher_id:
            return None
        from django.contrib.auth import get_user_model

        teacher = get_user_model().objects.filter(pk=teacher_id).first()
        if teacher is None:
            return None
        role = str(getattr(teacher, "role", "") or "").strip().lower()
        if role not in ("teacher", "super_admin"):
            return None
        classroom.teacher = teacher
        classroom.save(update_fields=["teacher", "updated_at"])
        ClassroomMembership.objects.update_or_create(
            classroom=classroom,
            user=teacher,
            defaults={
                "role": ClassroomMembership.ROLE_TEACHER,
                "status": ClassroomMembership.STATUS_ACTIVE,
            },
        )
        return teacher

    def _assign_initial_support_teachers(self, classroom, user_ids) -> list[int]:
        """Give each id an ACTIVE ``ROLE_TA`` membership. Returns the ids that took.

        Repeats BOTH guards from :class:`SupportTeacherAssignView`, deliberately rather than
        by import, because the two doors onto ROLE_TA disagree about who may walk through
        them and this one must be the strict door:

        * the ACCOUNT role must be ``support_teacher`` — the roster's "Make TA" button lets
          an owner promote any member, and ``support.py`` requires the membership AND the
          account to agree before a student can book them. A membership written here without
          the check would produce support staff invisible on every booking calendar;
        * ``covers_domain_subject``, never ``==``. Every support teacher this school has is
          ``subject="both"``, and a direct comparison refuses all of them.

        An id that fails either check is SKIPPED, not fatal: the classroom itself is the
        thing being created, and losing it because one of three pickers was stale would be
        the worse outcome. The ids that succeeded come back in the response.
        """
        if not user_ids:
            return []
        if not isinstance(user_ids, (list, tuple)):
            user_ids = [user_ids]

        from access.services import covers_domain_subject, normalized_role
        from django.contrib.auth import get_user_model

        added: list[int] = []
        users = get_user_model().objects.filter(pk__in=[u for u in user_ids if u])
        for user in users:
            if normalized_role(user) != acc_const.ROLE_SUPPORT_TEACHER:
                continue
            if not covers_domain_subject(user, classroom.domain_subject):
                continue
            ClassroomMembership.objects.update_or_create(
                classroom=classroom,
                user=user,
                defaults={
                    "role": ClassroomMembership.ROLE_TA,
                    "status": ClassroomMembership.STATUS_ACTIVE,
                },
            )
            added.append(user.pk)
        # Classroom.teacher is deliberately untouched — a support teacher is a membership,
        # and routing one through the teacher FK would silently evict the real teacher.
        return added

    def _ensure_class_admin(self, classroom):
        if not has_cap(self.request.user, classroom, "can_manage_class"):
            return Response({"detail": "Only class teachers can edit groups."}, status=status.HTTP_403_FORBIDDEN)
        return None

    def _sync_teacher_membership(self, instance):
        teacher = instance.teacher
        if teacher:
            mem, created = ClassroomMembership.objects.get_or_create(
                classroom=instance, user=teacher, defaults={"role": "ADMIN"}
            )
            # A generic classroom PATCH must not leave the class's own teacher
            # locked out: get_or_create's defaults skip an existing REMOVED row,
            # so reactivate it here (status only — role is preserved), mirroring
            # the JoinClassView reactivation.
            if not created and mem.status != ClassroomMembership.STATUS_ACTIVE:
                mem.status = ClassroomMembership.STATUS_ACTIVE
                mem.save(update_fields=["status"])

    # PATCH calls partial_update → UpdateModelMixin.update(partial=True). Override update only
    # (do not delegate update → partial_update or recursion occurs).
    #: Archiving a class, moving it to another branch and changing its teacher are the desk's
    #: (``manage_groups``, the console's governance endpoints); the class's teacher edits the rest here.
    DESK_FIELDS = ("is_active", "branch", "teacher")

    def update(self, request, *args, **kwargs):
        classroom = self.get_object()
        denied = self._ensure_class_admin(classroom)
        if denied is not None:
            return denied
        # A form may post these whole: only a value that would change counts.
        probe = self.get_serializer(classroom, data=request.data, partial=kwargs.get("partial", False))
        probe.is_valid(raise_exception=True)
        if not authorize(request.user, acc_const.PERM_MANAGE_GROUPS):
            changed = [f for f in self.DESK_FIELDS if f in probe.validated_data and probe.validated_data[f] != getattr(classroom, f)]
            if changed:
                return Response(
                    {"detail": "Archiving a class, its branch and its teacher are changed from the admin panel.", "fields": changed},
                    status=status.HTTP_403_FORBIDDEN,
                )
        if classroom.is_active and probe.validated_data.get("is_active", True) is False:
            from .seat_actions import closing_refusal

            refusal = closing_refusal(classroom)
            if refusal:
                return Response({"detail": refusal, "code": "students_in_class"}, status=status.HTTP_409_CONFLICT)
        response = super().update(request, *args, **kwargs)
        self._sync_teacher_membership(self.get_object())
        return response

    def destroy(self, request, *args, **kwargs):
        classroom = self.get_object()
        if not has_cap(request.user, classroom, "can_delete_class"):
            return Response({"detail": "Only the class owner can delete this class."}, status=status.HTTP_403_FORBIDDEN)
        from .seat_actions import closing_refusal

        refusal = closing_refusal(classroom)
        if refusal:
            return Response({"detail": refusal, "code": "students_in_class"}, status=status.HTTP_409_CONFLICT)
        from django.db.models import ProtectedError

        from .lesson_changes import DELETE_REFUSED

        try:
            return super().destroy(request, *args, **kwargs)
        except ProtectedError:  # its lesson changes, the only PROTECT pointing at a class: archive it instead
            return Response(DELETE_REFUSED, status=status.HTTP_409_CONFLICT)

    @action(detail=True, methods=["post"], permission_classes=[IsAuthenticatedAndNotFrozen])
    def regenerate_code(self, request, pk=None):
        classroom = self.get_object()
        if not has_cap(request.user, classroom, "can_manage_class"):
            return Response({"detail": "Not allowed."}, status=status.HTTP_403_FORBIDDEN)
        classroom.join_code = ""
        classroom.save(update_fields=["join_code", "updated_at"])
        return Response({"join_code": classroom.join_code})

    @action(detail=True, methods=["get"], permission_classes=[IsAuthenticatedAndNotFrozen])
    def people(self, request, pk=None):
        classroom = self.get_object()
        memberships = list(
            classroom.memberships.select_related("user")
            .exclude(status=ClassroomMembership.STATUS_REMOVED)
            .order_by("role", "-joined_at")
        )
        context = {"request": request}
        # Who has not signed in to an account the lc-up sync made is the teaching team's business,
        # not their classmates': only someone who manages the roster gets the flag.
        if has_cap(request.user, classroom, "can_manage_roster"):
            from lcup.guards import pending_claim_user_ids
            from users.audience import FROZEN_LCUP_DEBT

            context["lcup_pending_user_ids"] = pending_claim_user_ids(m.user_id for m in memberships)
            context["frozen_for_debt_user_ids"] = {
                m.user_id for m in memberships if m.user.is_frozen and m.user.frozen_reason == FROZEN_LCUP_DEBT
            }
            # Each student's performance this month: the teaching team's, never a classmate's.
            from .performance import classroom_performance

            context["performance_by_user_id"] = classroom_performance(
                classroom, [m.user for m in memberships if m.role == ClassroomMembership.ROLE_STUDENT]
            )
        return Response(ClassroomMembershipSerializer(memberships, many=True, context=context).data)

    @action(
        detail=True,
        methods=["get"],
        permission_classes=[IsAuthenticatedAndNotFrozen],
        url_path="homework-storage-metrics",
    )
    def homework_storage_metrics(self, request, pk=None):
        """Stale homework blob cleanup backlog and retry stats (platform-wide; class admins only)."""
        classroom = self.get_object()
        if not has_cap(request.user, classroom, "can_manage_class"):
            return Response({"detail": "Not allowed."}, status=status.HTTP_403_FORBIDDEN)
        return Response(get_homework_storage_observability())

    @action(detail=True, methods=["get"], permission_classes=[IsAuthenticatedAndNotFrozen], url_path="assignment-options")
    def assignment_options(self, request, pk=None):
        """
        Pastpaper practice tests the teacher may attach to homework.
        Uses the same visibility rules as /exams/ for the practice library.
        """
        classroom = self.get_object()
        if not has_cap(request.user, classroom, "can_manage_assignments"):
            return Response(
                {"detail": "Only class teachers can load assignment options."},
                status=status.HTTP_403_FORBIDDEN,
            )

        from exams.views import PracticeTestViewSet

        pvs = PracticeTestViewSet()
        pvs.request = request
        pvs.format_kwarg = None
        pt_qs = pvs.get_queryset().filter(is_practice_test=False)  # practice tests have their own tab

        # Match the picker to the classroom's subject: a Math class only sees Math
        # sections/sets; an English class only sees Reading & Writing ones.
        platform_subject = classroom.platform_subject
        domain_subject = classroom.domain_subject
        if platform_subject:
            pt_qs = pt_qs.filter(subject=platform_subject)

        # Already-assigned resources for THIS classroom → the Given/Not-given split
        # in the picker (so a teacher can see what they've already given the class).
        from assessments.models import HomeworkAssignment as AssessHW

        assigned_set_ids = set(
            AssessHW.objects.filter(classroom=classroom).values_list("assessment_set_id", flat=True)
        )
        assigned_pt_ids: set[int] = set()
        assigned_pack_ids: set[int] = set()
        for a in Assignment.objects.filter(classroom=classroom):
            assigned_pt_ids.update(assignment_target_practice_test_ids(a))
            if a.practice_test_pack_id:
                assigned_pack_ids.add(a.practice_test_pack_id)
            for x in (a.practice_test_pack_ids or []):
                try:
                    assigned_pack_ids.add(int(x))
                except (TypeError, ValueError):
                    continue

        practice_tests = []
        for pt in pt_qs:
            practice_tests.append(
                {
                    "id": pt.id,
                    "title": (pt.title or "").strip(),
                    "subject": pt.subject,
                    "label": pt.label or "",
                    "form_type": pt.form_type,
                    "practice_date": pt.practice_date.isoformat() if pt.practice_date else None,
                    "created_at": pt.created_at.isoformat() if pt.created_at else None,
                    "mock_exam": None,
                    "collection_name": pt.collection_name or "",
                    "is_published": pt.is_published,
                    "already_assigned": pt.id in assigned_pt_ids,
                }
            )

        # Practice tests (the centre's own; owner decisions 2026-10-14): every published one of the
        # class's subject — Open AND Homework only — with its number and level. Picking one writes
        # practice_test_ids exactly like a past paper, so grant/grade/launcher are shared.
        practice_test_items = []
        pti_qs = (
            PracticeTest.objects.filter(
                is_practice_test=True, is_published=True, mock_exam__isnull=True,
                modules__questions__isnull=False,
            )
            .distinct()
            .order_by("-practice_number", "-id")
        )
        if platform_subject:
            pti_qs = pti_qs.filter(subject=platform_subject)
        for pt in pti_qs:
            practice_test_items.append({
                "id": pt.id,
                "number": pt.practice_number,
                "title": (pt.title or "").strip(),
                "subject": pt.subject,
                "level": pt.practice_level or "",
                "access": pt.practice_access,
                "already_assigned": pt.id in assigned_pt_ids,
            })

        # Assessment sets
        from assessments.models import AssessmentSet
        aset_qs = AssessmentSet.objects.filter(is_active=True)
        if domain_subject:
            aset_qs = aset_qs.filter(subject=domain_subject)
        # Level-scope the picker: a Middle class only sees Middle assessment sets.
        # An untagged classroom (blank level) keeps seeing every level; untagged sets
        # are excluded from a leveled class until an author tags them.
        # Either of the set's levels counts (2026-10-11, the school's request: a set can
        # carry an optional second level) — a Junior+Middle set is offered to both.
        if classroom.level:
            aset_qs = aset_qs.filter(AssessmentSet.level_q(classroom.level))
        assessment_sets = []
        for aset in aset_qs.order_by("-created_at"):
            assessment_sets.append({
                "id": aset.id,
                "title": aset.title,
                "subject": aset.subject,
                "source": aset.source or "",
                "level": aset.level or "",
                "secondary_level": aset.secondary_level or "",
                "category": aset.category or "",
                "description": aset.description or "",
                "question_count": aset.questions.filter(is_active=True).count(),
                "already_assigned": aset.id in assigned_set_ids,
                # Review lifecycle so the teacher can see (and be warned about)
                # assessments that are not yet approved for use.
                "review_status": aset.review_status,
                "is_approved": aset.review_status == AssessmentSet.STATUS_APPROVED,
            })

        # Practice test packs (custom user-created)
        from exams.models import PracticeTestPack
        practice_test_packs = []
        for ptp in PracticeTestPack.objects.filter(is_published=True).order_by("-created_at"):
            practice_test_packs.append({
                "id": ptp.id,
                "title": ptp.title or "",
                "description": ptp.description or "",
                "section_count": ptp.sections.count(),
                "already_assigned": ptp.id in assigned_pack_ids,
            })

        # Interactive midterms (MockExam kind=MIDTERM) the teacher may assign to this class.
        from exams.models import MockExam
        midterms = []
        for mid in MockExam.objects.filter(
            kind=MockExam.KIND_MIDTERM, is_published=True
        ).order_by("-id"):
            midterms.append({
                "id": mid.id,
                "title": mid.title or "",
                "subject": mid.midterm_subject,
                "scoring_scale": mid.midterm_scoring_scale,
                "module_count": mid.midterm_module_count,
            })

        # Vocabulary sections + their sets. Deliberately NOT subject- or level-filtered:
        # vocabulary is general SAT prep, so every classroom may assign any section.
        from vocabulary.models import VocabHomework, VocabSection, VocabSetItem

        assigned_vocab_set_ids = set(
            VocabHomework.objects.filter(classroom=classroom).values_list("vocab_set_id", flat=True)
        )
        # One grouped count for the whole picker instead of a COUNT per set card.
        # ``order_by()`` is load-bearing: VocabSetItem has a default ordering and Django
        # folds ordering columns into the GROUP BY, which would split the counts.
        vocab_word_counts = dict(
            VocabSetItem.objects.filter(vocab_set__section__is_published=True)
            .values_list("vocab_set")
            .order_by()
            .annotate(n=Count("id"))
        )
        vocabulary_sections = []
        for section in VocabSection.objects.filter(is_published=True).prefetch_related("sets"):
            vocabulary_sections.append({
                "id": section.id,
                "title": section.title,
                "sets": [
                    {
                        "id": vset.id,
                        "title": vset.title,
                        "word_count": vocab_word_counts.get(vset.id, 0),
                        "already_assigned": vset.id in assigned_vocab_set_ids,
                    }
                    # VocabSet.Meta orders by ``order`` then id.
                    for vset in section.sets.all()
                ],
            })

        return Response({
            "classroom_subject": classroom.subject,
            "classroom_level": classroom.level or "",
            "practice_tests": practice_tests,
            "practice_test_items": practice_test_items,
            "assessment_sets": assessment_sets,
            "practice_test_packs": practice_test_packs,
            "midterms": midterms,
            "vocabulary_sections": vocabulary_sections,
        })

    @action(detail=True, methods=["get"], permission_classes=[IsAuthenticatedAndNotFrozen], url_path="leaderboard")
    def leaderboard(self, request, pk=None):
        """
        Pastpaper / practice-test homework stats: per-assignment group mean, per-student ranks,
        and score on the most recently assigned practice test in this class.
        """
        classroom = self.get_object()
        if not classroom.memberships.filter(user=request.user).exclude(
            status=ClassroomMembership.STATUS_REMOVED
        ).exists():
            return Response({"detail": "Not a member."}, status=status.HTTP_403_FORBIDDEN)

        # The students in the class: ACTIVE memberships, as the classroom's student count, the
        # gradebook and the class rankings count them. Removal is a soft delete, so without the
        # status filter a removed student stayed on the board and in every figure below — the
        # headcounts, completion rates, group means, class averages and the bar for a rank. An
        # INVITED student has not joined yet. Opening the board is the gate above, unchanged.
        student_memberships = list(
            classroom.memberships.filter(
                role=ClassroomMembership.ROLE_STUDENT, status=ClassroomMembership.STATUS_ACTIVE
            )
            .select_related("user")
            .order_by("user__first_name", "user__last_name", "user__email")
        )
        student_ids = [m.user_id for m in student_memberships]
        n_students = len(student_ids)

        # Homework only, here and in the completion count below: the teacher portal reads
        # both as the class's homework, and classwork is marked in its own tab.
        practice_assignments = list(
            Assignment.objects.homework()
            .filter(classroom=classroom)
            .filter(
                Q(practice_test__isnull=False)
                | Q(practice_test_ids__isnull=False)
                | Q(mock_exam__isnull=False)
            )
            .select_related("practice_test", "mock_exam")
            .order_by("-created_at")
        )
        assign_ids = [a.id for a in practice_assignments]
        latest_pa = practice_assignments[0] if practice_assignments else None

        scores_by_assignment: dict[int, list[int]] = defaultdict(list)
        sub_map: dict[tuple[int, int], Submission] = {}
        if assign_ids and student_ids:
            subs_qs = Submission.objects.filter(
                assignment_id__in=assign_ids,
                student_id__in=student_ids,
            ).select_related("attempt", "assignment", "assignment__practice_test")
            for s in subs_qs:
                sub_map[(s.student_id, s.assignment_id)] = s
                att = s.attempt
                if att and att.is_completed and att.score is not None:
                    targets = assignment_target_practice_test_ids(s.assignment)
                    if att.practice_test_id in targets:
                        scores_by_assignment[s.assignment_id].append(att.score)

        assignments_summary = []
        for a in practice_assignments:
            scores = scores_by_assignment.get(a.id, [])
            target_ids = assignment_target_practice_test_ids(a)
            pt_first = PracticeTest.objects.filter(pk=target_ids[0]).first() if target_ids else None
            title_fallback = (pt_first.collection_name or None) if pt_first else None
            assignments_summary.append(
                {
                    "assignment_id": a.id,
                    "title": a.title,
                    "due_at": a.due_at.isoformat() if a.due_at else None,
                    "created_at": a.created_at.isoformat() if a.created_at else None,
                    "practice_test_id": target_ids[0] if target_ids else None,
                    "practice_test_title": (pt_first.title if pt_first else None) or title_fallback,
                    "subject": pt_first.subject if pt_first else None,
                    "group_mean_score": round(mean(scores), 1) if scores else None,
                    "completed_count": len(scores),
                    "student_headcount": n_students,
                    "completion_rate_pct": round(100.0 * len(scores) / n_students, 1) if n_students else 0.0,
                }
            )

        # Teacher homework grades: mean of SubmissionReview.grade (non-null) + count of all reviewed submissions.
        review_stats = (
            Submission.objects.filter(
                assignment__classroom=classroom,
                student_id__in=student_ids,
                status=Submission.STATUS_REVIEWED,
            )
            .exclude(review__grade__isnull=True)
            .values("student_id")
            .annotate(avg_grade=Avg("review__grade"))
        )
        review_avg_by_student: dict[int, float | None] = {
            r["student_id"]: float(r["avg_grade"]) if r["avg_grade"] is not None else None for r in review_stats
        }
        reviewed_count_by_student = {
            r["student_id"]: r["n"]
            for r in Submission.objects.filter(
                assignment__classroom=classroom,
                student_id__in=student_ids,
                status=Submission.STATUS_REVIEWED,
            )
            .values("student_id")
            .annotate(n=Count("id"))
        }
        max_review_cnt = max(reviewed_count_by_student.values(), default=0)
        min_cfg = int(getattr(settings, "CLASSROOM_LEADERBOARD_MIN_REVIEWED_FOR_RANK", 2))
        effective_min_for_rank = min(min_cfg, max_review_cnt) if max_review_cnt else min_cfg

        # Homework completion, against the class's PUBLISHED homework: nobody is asked to turn in a
        # draft, archived work is retired, and classwork has nothing to turn in. Each student's rate is
        # turned in ÷ (turned in + missing), missing being past its due date and not turned in, as the
        # interventions endpoint's "overdue" is. So homework that is not due yet counts once it is
        # turned in, and never against the student before that.
        homework_due_at = dict(
            Assignment.objects.homework()
            .filter(classroom=classroom, status=Assignment.STATUS_PUBLISHED)
            .values_list("id", "due_at")
        )
        homework_ids = list(homework_due_at)
        homework_assignment_count = len(homework_ids)
        now = timezone.now()
        past_due_ids = {a_id for a_id, due_at in homework_due_at.items() if due_at is not None and due_at < now}

        # Turned in, as interventions counts it: a submission the student sent (RETURNED was sent back
        # for revision, which is not missing), or a submitted or graded attempt on any of the homework's
        # assessments. Assessment homework is turned in as an attempt, and a homework carrying several
        # assessments never gets a submission from them. Sets, because most homework with a single
        # assessment has both records.
        from assessments.models import AssessmentAttempt

        turned_in_by_student: dict[int, set[int]] = defaultdict(set)
        submissions = Submission.objects.filter(
            assignment_id__in=homework_ids,
            student_id__in=student_ids,
            status__in=(Submission.STATUS_SUBMITTED, Submission.STATUS_REVIEWED, Submission.STATUS_RETURNED),
        )
        for student_id, assignment_id in submissions.values_list("student_id", "assignment_id"):
            turned_in_by_student[student_id].add(assignment_id)
        attempts = AssessmentAttempt.objects.filter(
            homework__assignment_id__in=homework_ids,
            student_id__in=student_ids,
            status__in=(AssessmentAttempt.STATUS_SUBMITTED, AssessmentAttempt.STATUS_GRADED),
        )
        for student_id, assignment_id in attempts.values_list("student_id", "homework__assignment_id"):
            turned_in_by_student[student_id].add(assignment_id)

        homework_grade_rows: list[dict] = []
        for mem in student_memberships:
            uid = mem.user_id
            avg_g = review_avg_by_student.get(uid)
            cnt = reviewed_count_by_student.get(uid, 0)
            turned_in = turned_in_by_student.get(uid, set())
            turn_in = len(turned_in)
            counted = len(past_due_ids | turned_in)
            completion_pct = round(100.0 * turn_in / counted, 1) if counted else None
            homework_grade_rows.append(
                {
                    "user_id": uid,
                    "first_name": mem.user.first_name or "",
                    "last_name": mem.user.last_name or "",
                    "email": mem.user.email or "",
                    "profile_image_url": profile_image_url(mem.user, request),
                    "average_review_grade": round(avg_g, 2) if avg_g is not None else None,
                    "graded_submission_count": cnt,
                    "classwork_turn_in_count": turn_in,
                    "homework_completion_rate_pct": completion_pct,
                }
            )
        homework_grade_rows.sort(
            key=lambda r: (
                -(r["average_review_grade"] if r["average_review_grade"] is not None else -1.0),
                -r["graded_submission_count"],
                -(r["homework_completion_rate_pct"] or 0),
                -r["classwork_turn_in_count"],
                (r["first_name"] or r["email"]).lower(),
            )
        )
        for i, r in enumerate(homework_grade_rows, start=1):
            r["rank_ordinal"] = i
            confident = (
                r["graded_submission_count"] >= effective_min_for_rank and r["average_review_grade"] is not None
            )
            r["rank_confidence"] = "high" if confident else "low"
            r["rank"] = i if confident else None
        review_avgs = [r["average_review_grade"] for r in homework_grade_rows if r["average_review_grade"] is not None]
        class_average_review_grade = round(mean(review_avgs), 2) if review_avgs else None

        rows = []
        for mem in student_memberships:
            u = mem.user
            scores_list: list[int] = []
            for a in practice_assignments:
                s = sub_map.get((u.id, a.id))
                att = s.attempt if s else None
                if att and att.is_completed and att.score is not None:
                    if att.practice_test_id in assignment_target_practice_test_ids(a):
                        scores_list.append(att.score)

            latest_practice = None
            if latest_pa:
                s = sub_map.get((u.id, latest_pa.id))
                att = s.attempt if s else None
                lt_ids = assignment_target_practice_test_ids(latest_pa)
                pt = PracticeTest.objects.filter(pk=lt_ids[0]).first() if lt_ids else None
                title_fb = (pt.collection_name or None) if pt else None
                latest_practice = {
                    "assignment_id": latest_pa.id,
                    "assignment_title": latest_pa.title,
                    "practice_test_title": (pt.title if pt else None) or title_fb,
                    "subject": pt.subject if pt else None,
                    "score": att.score
                    if att and att.is_completed and att.score is not None
                    else None,
                    "submitted_at": att.submitted_at.isoformat() if att and att.submitted_at else None,
                    "attempt_id": att.id if att else None,
                    "in_progress": bool(att and not att.is_completed),
                }

            practice_average = round(sum(scores_list) / len(scores_list), 1) if scores_list else None
            ravg = review_avg_by_student.get(u.id)
            rcnt = reviewed_count_by_student.get(u.id, 0)
            rows.append(
                {
                    "user_id": u.id,
                    "first_name": u.first_name or "",
                    "last_name": u.last_name or "",
                    "username": getattr(u, "username", None) or "",
                    "email": u.email or "",
                    "profile_image_url": profile_image_url(u, request),
                    "latest_practice": latest_practice,
                    "practice_average": practice_average,
                    "practice_completed_count": len(scores_list),
                    "practice_total_assigned": len(practice_assignments),
                    "average_review_grade": round(ravg, 2) if ravg is not None else None,
                    "review_graded_count": rcnt,
                }
            )

        rows.sort(
            key=lambda r: (
                -(r["practice_average"] if r["practice_average"] is not None else -1.0),
                -r["practice_completed_count"],
                (r["first_name"] or r["email"]).lower(),
            )
        )
        for i, r in enumerate(rows, start=1):
            r["rank"] = i

        student_avgs = [r["practice_average"] for r in rows if r["practice_average"] is not None]
        class_practice_average = round(mean(student_avgs), 1) if student_avgs else None

        global_means = [x["group_mean_score"] for x in assignments_summary if x["group_mean_score"] is not None]
        overall_assignment_mean = round(mean(global_means), 1) if global_means else None

        # Honor the classroom's ranking-visibility config for non-staff viewers: HIDDEN
        # shows only the requester's own row, ANONYMOUS strips peers' identity, and
        # hide_score_values omits peers' numeric scores. Staff keep the full board.
        is_staff = has_cap(request.user, classroom, "is_staff")
        mode, hide_names, hide_scores, hide_peers = resolve_ranking_visibility(classroom, staff=is_staff)
        if not is_staff and (hide_peers or hide_names or hide_scores):
            requester_id = request.user.id

            def _is_own(r):
                return r.get("user_id") == requester_id

            if hide_peers:
                rows = [r for r in rows if _is_own(r)]
                homework_grade_rows = [r for r in homework_grade_rows if _is_own(r)]
            for r in rows:
                if _is_own(r):
                    continue
                if hide_names:
                    r["first_name"] = r["last_name"] = r["username"] = r["email"] = ""
                    # The photo hides with the name, always. A face identifies a student
                    # far more directly than a name does, so blanking the name while
                    # serving the portrait would not anonymise the board at all.
                    r["profile_image_url"] = None
                if hide_scores:
                    r["practice_average"] = None
                    r["average_review_grade"] = None
                    if r.get("latest_practice"):
                        r["latest_practice"]["score"] = None
            for r in homework_grade_rows:
                if _is_own(r):
                    continue
                if hide_names:
                    r["first_name"] = r["last_name"] = r["email"] = ""
                    r["profile_image_url"] = None
                if hide_scores:
                    r["average_review_grade"] = None

        return Response(
            {
                "classroom_id": classroom.id,
                "classroom_name": classroom.name,
                "student_count": n_students,
                "practice_assignment_count": len(practice_assignments),
                "class_practice_average": class_practice_average,
                "overall_group_mean_of_assignments": overall_assignment_mean,
                "assignments_summary": assignments_summary,
                "students": rows,
                "homework_grade_leaderboard": {
                    "description": (
                        "Rankings by average teacher grade (SubmissionReview.grade) across "
                        "submissions marked reviewed in this class. Ties use graded count, then "
                        "homework completion rate, then number of homework turned in."
                    ),
                    "class_average_review_grade": class_average_review_grade,
                    "classwork_assignment_count": homework_assignment_count,
                    "effective_min_reviewed_for_rank": effective_min_for_rank,
                    "ranking_note": (
                        f"Rank is shown only when a student has at least {effective_min_for_rank} "
                        "graded homework item(s) in this class and a numeric average; "
                        "otherwise rank is null (rank_ordinal still reflects sort order). "
                        "Completion rate is published homework turned in ÷ homework turned in or past due."
                    ),
                    "rows": homework_grade_rows,
                },
            }
        )

    @action(detail=True, methods=["get"], permission_classes=[IsAuthenticatedAndNotFrozen], url_path="interventions")
    def interventions(self, request, pk=None):
        """
        Teacher/admin intervention signals for a classroom.

        Returns actionable signals the teacher can act on immediately:
          - overdue_students:   students with ≥1 overdue assignment not submitted
          - inactive_students:  students with no submission activity in 7 days
          - low_score_students: students whose average assessment score is below 60%
          - completion_summary: per-assignment completion rates
          - class_stats:        overall health metrics

        Access: the classroom's teaching team (owner, teacher, TA), as for class analytics.
        """
        # Membership-scoped: anyone outside the class, global admins included, gets 404 here.
        classroom = self.get_object()
        # The capability, not a list of role strings: that list let in ADMIN and TEACHER but
        # turned away OWNER, which is what an ownership transfer makes the new teacher, and TA.
        if not has_cap(request.user, classroom, "can_view_class_analytics"):
            return Response(
                {"detail": "Only the teaching team can view class analytics."},
                status=status.HTTP_403_FORBIDDEN,
            )

        now = timezone.now()
        seven_days_ago = now - timedelta(days=7)

        # The students in the class: ACTIVE memberships, as the classroom's student count, the
        # gradebook and class analytics count them. Removal is a soft delete, so without the
        # status filter a removed student stayed in every figure below — the denominators, the
        # missing and inactive lists, the average score. An INVITED student has not joined yet.
        students = list(
            ClassroomMembership.objects.filter(
                classroom=classroom,
                role=ClassroomMembership.ROLE_STUDENT,
                status=ClassroomMembership.STATUS_ACTIVE,
            ).select_related("user").order_by("user__last_name", "user__first_name")
        )
        student_ids = [m.user_id for m in students]
        student_map = {m.user_id: m.user for m in students}

        if not student_ids:
            return Response({
                "overdue_students": [],
                "inactive_students": [],
                "low_score_students": [],
                "completion_summary": [],
                "class_stats": {
                    "student_count": 0,
                    "assignment_count": 0,
                    "overall_completion_pct": 0,
                    "avg_assessment_score_pct": None,
                },
            })

        # The classroom's published homework. Not classwork: there is nothing to turn in, so every
        # student would read as not having done it, and the completion figures the teacher
        # dashboard shows would be pulled down by work that was never meant to be handed in.
        # Not DRAFT or ARCHIVED either: students never see them, so nobody is asked to turn them
        # in, yet a homework has its deadline from the moment it is created, draft or not.
        # Archived work is retired; class analytics measures completion against PUBLISHED work too.
        assignments = list(
            Assignment.objects.homework()
            .filter(classroom=classroom)
            .filter(status=Assignment.STATUS_PUBLISHED)
            .prefetch_related("assessment_homeworks__assessment_set")
            .order_by("due_at", "-created_at")
        )
        assignment_ids = [a.id for a in assignments]

        # All submissions by students in this classroom.
        submissions = list(
            Submission.objects.filter(
                assignment__classroom=classroom,
                student_id__in=student_ids,
            ).values("student_id", "assignment_id", "status", "updated_at")
        )
        # submitted_set[assignment_id] = set of student_ids who submitted
        submitted_set: dict[int, set] = defaultdict(set)
        last_activity: dict[int, object] = {}  # student_id → latest submission updated_at
        # RETURNED ("returned for revision") counts as turned in: the student submitted and the
        # teacher sent it back, which the gradebook reports as NEEDS_REVISION, not MISSING.
        turned_in = {Submission.STATUS_SUBMITTED, Submission.STATUS_REVIEWED, Submission.STATUS_RETURNED}
        for s in submissions:
            if s["status"] in turned_in:
                submitted_set[s["assignment_id"]].add(s["student_id"])
            ts = s["updated_at"]
            prev = last_activity.get(s["student_id"])
            if prev is None or ts > prev:
                last_activity[s["student_id"]] = ts

        # Assessment attempt activity.
        try:
            from assessments.models import HomeworkAssignment as AssessHW, AssessmentAttempt, AssessmentResult

            hw_rows = list(
                AssessHW.objects.filter(classroom=classroom).select_related("assignment")
            )
            hw_by_id = {h.id: h for h in hw_rows}
            hw_assign_by_id = {h.assignment_id: h for h in hw_rows}

            assess_attempts = list(
                AssessmentAttempt.objects.filter(
                    homework_id__in=[h.id for h in hw_rows],
                    student_id__in=student_ids,
                ).values("student_id", "homework_id", "status", "started_at", "submitted_at")
            )
            assess_results = {
                r.attempt_id: r
                for r in AssessmentResult.objects.filter(
                    attempt__homework_id__in=[h.id for h in hw_rows],
                    attempt__student_id__in=student_ids,
                ).select_related("attempt")
            }

            # submitted_set update for assessment assignments.
            for att in assess_attempts:
                h = hw_by_id.get(att["homework_id"])
                if h and att["status"] in ("submitted", "graded"):
                    submitted_set[h.assignment_id].add(att["student_id"])
                ts = att.get("submitted_at") or att.get("started_at")
                if ts:
                    prev = last_activity.get(att["student_id"])
                    if prev is None or ts > prev:
                        last_activity[att["student_id"]] = ts

            # Average score per student across all assessment results.
            score_sum: dict[int, list[float]] = defaultdict(list)
            for r in assess_results.values():
                sid = r.attempt.student_id
                try:
                    score_sum[sid].append(float(r.percent))
                except (TypeError, ValueError):
                    pass
            avg_assess_score: dict[int, float] = {
                sid: sum(scores) / len(scores)
                for sid, scores in score_sum.items()
                if scores
            }
        except Exception:
            logger.exception("interventions: assessment hydration failed classroom_id=%s", classroom.pk)
            hw_assign_by_id = {}
            avg_assess_score = {}

        # ── Overdue students ──────────────────────────────────────────────────
        overdue_assignments = [
            a for a in assignments
            if a.due_at and a.due_at < now
        ]
        overdue_students: list[dict] = []
        seen_overdue: set[int] = set()
        for a in overdue_assignments:
            submitted = submitted_set.get(a.id, set())
            for sid in student_ids:
                if sid not in submitted and sid not in seen_overdue:
                    u = student_map[sid]
                    overdue_students.append({
                        "student_id": sid,
                        "email": u.email,
                        "first_name": u.first_name,
                        "last_name": u.last_name,
                        "profile_image_url": profile_image_url(u, request),
                        "overdue_count": sum(
                            1 for oa in overdue_assignments
                            if sid not in submitted_set.get(oa.id, set())
                        ),
                        "oldest_overdue_due_at": min(
                            (oa.due_at.isoformat() for oa in overdue_assignments
                             if oa.due_at and sid not in submitted_set.get(oa.id, set())),
                            default=None,
                        ),
                    })
                    seen_overdue.add(sid)
        # Sort by overdue_count descending.
        overdue_students.sort(key=lambda x: -x["overdue_count"])

        # ── Inactive students (no submission or attempt activity in 7 days) ───
        inactive_students: list[dict] = []
        for sid in student_ids:
            last = last_activity.get(sid)
            is_inactive = last is None or last < seven_days_ago
            if is_inactive:
                u = student_map[sid]
                inactive_students.append({
                    "student_id": sid,
                    "email": u.email,
                    "first_name": u.first_name,
                    "last_name": u.last_name,
                    "profile_image_url": profile_image_url(u, request),
                    "last_activity_at": last.isoformat() if last else None,
                    "days_inactive": (
                        (now - last).days if last else None
                    ),
                })
        inactive_students.sort(key=lambda x: (x["last_activity_at"] or "") )

        # ── Low-score students (avg assessment score < 60%) ───────────────────
        low_score_students: list[dict] = []
        for sid in student_ids:
            avg = avg_assess_score.get(sid)
            if avg is not None and avg < 60.0:
                u = student_map[sid]
                low_score_students.append({
                    "student_id": sid,
                    "email": u.email,
                    "first_name": u.first_name,
                    "last_name": u.last_name,
                    "profile_image_url": profile_image_url(u, request),
                    "avg_score_pct": round(avg, 1),
                })
        low_score_students.sort(key=lambda x: x["avg_score_pct"])

        # ── Completion summary per assignment ─────────────────────────────────
        n_students = len(student_ids)
        completion_summary = []
        for a in assignments:
            submitted = submitted_set.get(a.id, set())
            n_submitted = len(submitted & set(student_ids))
            completion_summary.append({
                "assignment_id": a.id,
                "title": a.title,
                "due_at": a.due_at.isoformat() if a.due_at else None,
                "is_overdue": bool(a.due_at and a.due_at < now),
                "is_assessment": a.id in hw_assign_by_id,
                "submitted_count": n_submitted,
                "student_count": n_students,
                "completion_pct": round(100.0 * n_submitted / n_students, 1) if n_students else 0.0,
            })

        # ── Class-level stats ─────────────────────────────────────────────────
        total_possible = n_students * len(assignments) if assignments else 0
        total_submitted = sum(
            len(submitted_set.get(a.id, set()) & set(student_ids))
            for a in assignments
        )
        overall_completion = (
            round(100.0 * total_submitted / total_possible, 1)
            if total_possible else 0.0
        )
        all_avg_scores = list(avg_assess_score.values())
        class_avg_score = round(mean(all_avg_scores), 1) if all_avg_scores else None

        return Response({
            "overdue_students": overdue_students,
            "inactive_students": inactive_students,
            "low_score_students": low_score_students,
            "completion_summary": completion_summary,
            "class_stats": {
                "student_count": n_students,
                "assignment_count": len(assignments),
                "overall_completion_pct": overall_completion,
                "avg_assessment_score_pct": class_avg_score,
            },
        })

    @action(detail=True, methods=["get"], permission_classes=[IsAuthenticatedAndNotFrozen], url_path="stream")
    def stream(self, request, pk=None):
        """
        Unified class feed: posts, new assignments, and submission events (mixed, newest first).
        """
        classroom = self.get_object()
        if not classroom.memberships.filter(user=request.user).exclude(
            status=ClassroomMembership.STATUS_REMOVED
        ).exists():
            return Response({"detail": "Not a member."}, status=status.HTTP_403_FORBIDDEN)
        qs = ClassroomStreamItem.objects.filter(classroom=classroom).select_related("actor").order_by("-created_at")
        # Submission stream items carry the submitter's identity, grade, feedback and file
        # URLs (via SubmissionSerializer). Only teaching staff may see the whole class's
        # submissions; a non-staff member sees submission items for their OWN work only.
        if not has_cap(request.user, classroom, "is_staff"):
            qs = qs.exclude(
                Q(stream_type=ClassroomStreamItem.TYPE_SUBMISSION) & ~Q(actor_id=request.user.id)
            )
        paginator = StreamPagination()
        page = paginator.paginate_queryset(qs, request)
        items = list(page) if page is not None else list(qs[: StreamPagination.page_size])
        results = _build_stream_payload(items, request)
        if page is not None:
            return paginator.get_paginated_response(results)
        return Response({"count": len(results), "next": None, "previous": None, "results": results})


class JoinClassView(APIView):
    permission_classes = [IsAuthenticatedAndNotFrozen]

    def post(self, request):
        if normalized_role(request.user) == acc_const.ROLE_PUBLIC_STUDENT:
            return Response(
                {"detail": "Classes are for learning center students.", "code": "centre_only"},
                status=status.HTTP_403_FORBIDDEN,
            )
        code = (request.data.get("join_code") or "").strip().upper()
        if not code:
            return Response({"detail": "Missing join_code."}, status=status.HTTP_400_BAD_REQUEST)
        classroom = Classroom.objects.filter(join_code=code, is_active=True).first()
        if not classroom:
            return Response({"detail": "Invalid class code."}, status=status.HTTP_400_BAD_REQUEST)
        from lcup.guards import is_lcup_managed, lcup_managed_response

        # A class paired with lc-up takes its students from lc-up; a code join would be undone.
        if is_lcup_managed(classroom):
            return lcup_managed_response()
        from .seat_actions import desk_only
        from .views_seats import DESK_JOIN, desk_only_response

        # After lc-up the desk gives each place, with its money; a code would seat them for free.
        if desk_only():
            return desk_only_response(DESK_JOIN)

        if classroom.max_students is not None:
            current_students = (
                classroom.memberships.filter(role="STUDENT")
                .exclude(status=ClassroomMembership.STATUS_REMOVED)
                .count()
            )
            already_member = classroom.memberships.filter(user=request.user).exists()
            if not already_member and current_students >= classroom.max_students:
                return Response({"detail": "This group is full."}, status=status.HTTP_400_BAD_REQUEST)
        mem, created = ClassroomMembership.objects.get_or_create(
            classroom=classroom, user=request.user, defaults={"role": "STUDENT"}
        )
        # Re-joining with a valid code must reactivate a previously-removed member.
        # Removal is a soft delete (status=REMOVED) and every access gate excludes
        # REMOVED, so without this a rejoining student would get {"joined": True}
        # yet stay locked out — get_or_create's ``defaults`` only apply on create,
        # leaving the stale REMOVED row untouched. Role is intentionally preserved
        # (never downgrade a returning staff member to STUDENT).
        if not created and mem.status != ClassroomMembership.STATUS_ACTIVE:
            mem.status = ClassroomMembership.STATUS_ACTIVE
            mem.save(update_fields=["status"])
        dom = (
            acc_const.DOMAIN_MATH
            if classroom.subject == Classroom.SUBJECT_MATH
            else acc_const.DOMAIN_ENGLISH
        )
        UserAccess.objects.get_or_create(
            user=request.user,
            subject=dom,
            classroom=classroom,
            defaults={"granted_by": None},
        )
        logger.info(
            "classroom_join user_id=%s classroom_id=%s subject_domain=%s",
            request.user.pk,
            classroom.pk,
            dom,
        )
        return Response(
            {"joined": True, "role": mem.role, "classroom": ClassroomSerializer(classroom, context={"request": request}).data}
        )


def _clear_assignment_teacher_attachments(assignment: Assignment) -> None:
    """Remove primary and extra teacher-uploaded files from an assignment."""
    for ex in list(assignment.extra_attachments.all()):
        ex.delete()
    if assignment.attachment_file:
        assignment.attachment_file.delete(save=False)
    assignment.attachment_file = None
    assignment.save(update_fields=["attachment_file", "updated_at"])


class ClassPostViewSet(_ClassroomMemberGateMixin, ModelViewSet):
    permission_classes = [IsAuthenticatedAndNotFrozen]
    serializer_class = ClassPostSerializer
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]

    def get_classroom(self):
        return get_object_or_404(Classroom, pk=self.kwargs["classroom_pk"])

    def get_queryset(self):
        classroom = self.get_classroom()
        # membership enforced
        if not classroom.memberships.filter(user=self.request.user).exclude(
            status=ClassroomMembership.STATUS_REMOVED
        ).exists():
            return ClassPost.objects.none()
        return ClassPost.objects.filter(classroom=classroom).select_related("author")

    def create(self, request, *args, **kwargs):
        classroom = self.get_classroom()
        if not has_cap(request.user, classroom, "can_post_announcement"):
            return Response({"detail": "Only the teaching team can post."}, status=status.HTTP_403_FORBIDDEN)
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        post = serializer.save(classroom=classroom, author=request.user)
        # On commit, not inline: the bell row belongs to a post that survived, and the
        # realtime hint and phone push that ride along behind notify() are not part of the
        # transaction and could not be taken back if this one rolled back.
        transaction.on_commit(lambda: _notify_class_announcement(post))
        return Response(self.get_serializer(post).data, status=status.HTTP_201_CREATED)

    def perform_update(self, serializer):
        classroom = serializer.instance.classroom
        if not has_cap(self.request.user, classroom, "can_post_announcement"):
            raise PermissionDenied("Only the teaching team can edit announcements.")
        serializer.save()

    def perform_destroy(self, instance):
        if not has_cap(self.request.user, instance.classroom, "can_post_announcement"):
            raise PermissionDenied("Only the teaching team can delete announcements.")
        instance.delete()


class AssignmentViewSet(_ClassroomMemberGateMixin, ModelViewSet):
    permission_classes = [IsAuthenticatedAndNotFrozen]
    serializer_class = AssignmentSerializer
    parser_classes = [MultiPartParser, FormParser, JSONParser]

    def get_classroom(self):
        return get_object_or_404(Classroom, pk=self.kwargs["classroom_pk"])

    def get_queryset(self):
        classroom = self.get_classroom()
        user = self.request.user
        if not classroom.memberships.filter(user=user).exclude(
            status=ClassroomMembership.STATUS_REMOVED
        ).exists():
            return Assignment.objects.none()
        qs = Assignment.objects.filter(classroom=classroom).select_related(
            "created_by", "mock_exam", "practice_test", "practice_test_pack", "module"
        ).prefetch_related("extra_attachments").annotate(submissions_count=Count("submissions"))
        if self.action == "list":
            # The LIST only. A classwork's own detail page, its edit form and its delete all
            # come through this same queryset by id, and must keep finding it.
            qs = self._category_scope(qs)
        is_staff = classroom.memberships.filter(
            user=user, role__in=ClassroomMembership.STAFF_ROLES
        ).exclude(status=ClassroomMembership.STATUS_REMOVED).exists()
        if not is_staff:
            # Students never see DRAFT or ARCHIVED assignments. Order newest-GIVEN first
            # (when it was published, falling back to creation) so freshly assigned work
            # is always at the top — re-publishing an old draft floats it up.
            return (
                qs.filter(status=Assignment.STATUS_PUBLISHED)
                .annotate(_given_at=Coalesce("published_at", "created_at"))
                .order_by("-_given_at", "-id")
            )
        # "Show archived" is a switch on the LIST. By id the teaching team finds archived work whatever the
        # request says: its page, its edit form and its delete all come through here, and a 404 left every
        # archived row with an Edit that could not load and a Delete that deleted nothing.
        include_archived = self.action != "list" or str(self.request.query_params.get("include_archived", "")).lower() in ("1", "true")
        staff_qs = qs if include_archived else qs.exclude(status=Assignment.STATUS_ARCHIVED)
        # How many of the class's students have turned each homework in — today the classroom's
        # Assignments tab ("N / M submitted"); originally the grading hub's "N missing" and
        # "All in", which this branch retired. SUBMITTED or REVIEWED, from the ACTIVE students
        # the class row's `student_count` counts. It is not
        # `submissions_count`, which counts every row: a draft, work returned for revision, and the
        # work of a student who has left the class or joined its teaching team.
        active_students = classroom.memberships.filter(
            role=ClassroomMembership.ROLE_STUDENT, status=ClassroomMembership.STATUS_ACTIVE
        ).values("user_id")
        staff_qs = staff_qs.annotate(
            turned_in_count=Count(
                "submissions",
                filter=Q(
                    submissions__status__in=(Submission.STATUS_SUBMITTED, Submission.STATUS_REVIEWED),
                    submissions__student__in=active_students,
                ),
                distinct=True,
            )
        )
        # Newest-GIVEN first (published_at, falling back to created_at) — mirrors the
        # student branch so a freshly published old draft floats to the top.
        return staff_qs.annotate(_given_at=Coalesce("published_at", "created_at")).order_by("-_given_at", "-id")

    def _category_scope(self, qs):
        """Which kind of work the list returns: homework, unless the caller names another.

        Homework by default because every reader of this list but one is a homework surface —
        the Assignments tab, the gradebook, the grading queue, a student's profile — and
        classwork showed up in all of them (the owner: *"classwork classworkni o'zida
        ko'rinishi kerak"*). The one exception, the Classwork tab, asks with
        ``?category=CLASSWORK``. ``?category=ALL`` is both, for a reader that has to know
        everything the class was given, such as the one-set-per-classroom assessment guard.
        """
        raw = str(self.request.query_params.get("category", "") or "").strip().upper()
        if not raw:
            return qs.homework()
        if raw == "ALL":
            return qs
        if raw in {value for value, _label in Assignment.CATEGORY_CHOICES}:
            return qs.filter(category=raw)
        raise DRFValidationError({"category": f"Unknown category {raw!r}: use CLASSWORK, ALL or an assignment category."})

    def _manage_or_404(self, request, pk):
        """Fetch the assignment for lifecycle actions, bypassing the visibility filter,
        and require manage permission (any staff role)."""
        classroom = self.get_classroom()
        if not classroom.memberships.filter(
            user=request.user, role__in=ClassroomMembership.STAFF_ROLES
        ).exclude(status=ClassroomMembership.STATUS_REMOVED).exists():
            return None, Response({"detail": "You do not have permission to manage assignments."}, status=status.HTTP_403_FORBIDDEN)
        a = Assignment.objects.filter(pk=pk, classroom=classroom).first()
        if a is None:
            return None, Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)
        return a, None

    def _go_live(self, a: Assignment) -> None:
        """Everything that must happen the moment an assignment reaches the class.

        The dedicated ``publish`` action is not the only door: the edit form saves with
        ``status=PUBLISHED`` too, and while that path wrote nothing but ``status`` the
        homework went out with no ``due_at`` — the very column
        ``rewards.tasks.settle_due_homework`` selects on — so the class did the work and
        was never paid for it. One helper, so the two doors cannot drift again.
        """
        from .lesson_schedule import homework_due_at

        first_publish = a.published_at is None
        a.status = Assignment.STATUS_PUBLISHED
        a.archived_at = None
        if first_publish:
            a.published_at = timezone.now()
        fields = ["status", "archived_at", "published_at", "updated_at"]
        # A draft becomes "given" when it is published, so its deadline is the next
        # lesson after THAT moment — not after it was drafted.
        #
        # Homework only. Classwork has no deadline, as a rule rather than a default (create
        # writes none), and publishing a classwork draft used to hand it the next lesson as
        # a due date anyway — after which it read "Due …" and counted as overdue.
        if first_publish and a.category != Assignment.CATEGORY_CLASSWORK:
            a.due_at = homework_due_at(a.classroom)
            fields.append("due_at")
        a.save(update_fields=fields)
        # Before the announcement, so the test is open by the time anyone is told about it.
        self._open_to_class(a)

        # Publishing a draft is the moment it reaches the students — email them. Only on the
        # FIRST publish, and notify itself is idempotent, so re-publishing an unarchived
        # homework never re-mails the class.
        if first_publish:
            try:
                from .mail_homework import notify_homework_assigned

                notify_homework_assigned(a)
            except Exception:  # pragma: no cover - defensive
                logger.exception("homework notify failed on publish for assignment %s", a.pk)

    @action(detail=True, methods=["post"], permission_classes=[IsAuthenticatedAndNotFrozen])
    def publish(self, request, classroom_pk=None, pk=None):
        a, err = self._manage_or_404(request, pk)
        if err:
            return err
        self._go_live(a)
        return Response({"id": a.id, "status": a.status})

    @action(detail=True, methods=["post"], permission_classes=[IsAuthenticatedAndNotFrozen])
    def archive(self, request, classroom_pk=None, pk=None):
        a, err = self._manage_or_404(request, pk)
        if err:
            return err
        a.status = Assignment.STATUS_ARCHIVED
        a.archived_at = timezone.now()
        a.save(update_fields=["status", "archived_at", "updated_at"])
        return Response({"id": a.id, "status": a.status})

    @action(detail=True, methods=["post"], permission_classes=[IsAuthenticatedAndNotFrozen])
    def unarchive(self, request, classroom_pk=None, pk=None):
        a, err = self._manage_or_404(request, pk)
        if err:
            return err
        a.status = Assignment.STATUS_PUBLISHED
        a.archived_at = None
        if a.published_at is None:
            a.published_at = timezone.now()
        a.save(update_fields=["status", "archived_at", "published_at", "updated_at"])
        self._open_to_class(a)
        return Response({"id": a.id, "status": a.status})

    @staticmethod
    def _open_to_class(assignment):
        """The homework just went live: open its pastpapers to the class, and hand in the tests
        its students already finished.

        The library grant and the post_save sync both skip homework that is not PUBLISHED.
        Without this, a draft-then-published pastpaper homework could not be opened at all, a
        student who joined while it was archived would never get it, and a test finished before
        it went live would wait for a lazy sync. Best-effort, like the grant in ``create``: the
        status change has already landed.
        """
        try:
            grant_practice_test_library_access_for_assignment(assignment)
        except Exception:
            logger.exception(
                "grant_practice_test_library_access_for_assignment failed for assignment %s",
                assignment.pk,
            )
        try:
            sync_practice_submissions_for_class(assignment)
        except Exception:
            logger.exception("sync_practice_submissions_for_class failed for assignment %s", assignment.pk)

    @staticmethod
    def _assessment_set_ids_from_request(request) -> list[int]:
        """Parse assessment_set_ids (JSON array or list) + legacy assessment_set_id,
        deduped in order. Shared by the approval guard and the assign loop."""
        raw_ids = request.data.get("assessment_set_ids")
        wanted: list[int] = []
        if raw_ids:
            if isinstance(raw_ids, str):
                try:
                    raw_ids = json.loads(raw_ids)
                except Exception:
                    raw_ids = []
            if isinstance(raw_ids, (list, tuple)):
                for x in raw_ids:
                    try:
                        wanted.append(int(x))
                    except (TypeError, ValueError):
                        continue
        legacy = request.data.get("assessment_set_id")
        if legacy:
            try:
                wanted.append(int(legacy))
            except (TypeError, ValueError):
                pass
        seen: set[int] = set()
        return [s for s in wanted if not (s in seen or seen.add(s))]

    @staticmethod
    def _vocabulary_set_ids_from_request(request) -> list[int]:
        """Parse vocabulary_set_ids, deduped in order. The multipart create sends a JSON
        string, the JSON PATCH body sends a real list — both are accepted. There is no
        legacy singular key: vocabulary homework has always been multi-set."""
        raw_ids = request.data.get("vocabulary_set_ids")
        wanted: list[int] = []
        if raw_ids:
            if isinstance(raw_ids, str):
                try:
                    raw_ids = json.loads(raw_ids)
                except Exception:
                    raw_ids = []
            if isinstance(raw_ids, (list, tuple)):
                for x in raw_ids:
                    try:
                        wanted.append(int(x))
                    except (TypeError, ValueError):
                        continue
        seen: set[int] = set()
        return [s for s in wanted if not (s in seen or seen.add(s))]

    def _unapproved_assessment_guard(self, request, ordered_ids):
        """Return a 400 Response if any selected set is not approved and the teacher
        has not explicitly confirmed via allow_unapproved; else None. Keeps a teacher
        from accidentally assigning an incomplete/unchecked assessment."""
        if not ordered_ids:
            return None
        allow = str(request.data.get("allow_unapproved", "")).strip().lower() in ("1", "true", "yes", "on")
        if allow:
            return None
        from assessments.models import AssessmentSet
        not_approved = list(
            AssessmentSet.objects.filter(pk__in=ordered_ids)
            .exclude(review_status=AssessmentSet.STATUS_APPROVED)
            .values_list("id", "title", "review_status")
        )
        if not not_approved:
            return None
        return Response(
            {
                "detail": "Some selected assessments are not approved yet. Confirm to assign them anyway.",
                "code": "assessment_not_approved",
                "unapproved": [
                    {"id": i, "title": t, "review_status": rs} for (i, t, rs) in not_approved
                ],
            },
            status=status.HTTP_400_BAD_REQUEST,
        )

    def create(self, request, *args, **kwargs):
        classroom = self.get_classroom()
        if not has_cap(request.user, classroom, "can_manage_assignments"):
            return Response({"detail": "Only the teaching team can create assignments."}, status=status.HTTP_403_FORBIDDEN)

        # Approval guard BEFORE any object is created, so a rejected assign leaves no
        # orphaned assignment behind.
        guard = self._unapproved_assessment_guard(request, self._assessment_set_ids_from_request(request))
        if guard is not None:
            return guard

        # Gather uploaded files BEFORE running the serializer. The serializer has
        # `attachment_file` as a writable FileField — if we let it run, DRF will
        # consume ONE of the multi-uploaded files (and move its temp file to
        # storage) which then breaks the extras loop below when it tries to read
        # that same file's already-deleted temp path. We strip the field from
        # request.data and handle every file manually.
        files = list(request.FILES.getlist("attachment_file"))
        if not files:
            files = list(request.FILES.getlist("attachment_files"))
        if not files:
            files = list(request.FILES.getlist("attachment_file[]"))
        for f in files:
            try:
                validate_submission_upload(f)
            except DjangoValidationError as e:
                msg = e.messages[0] if getattr(e, "messages", None) else str(e)
                return Response({"detail": msg}, status=status.HTTP_400_BAD_REQUEST)

        # Make a mutable copy of request.data with attachment_file removed so
        # the serializer doesn't consume any uploaded file. IMPORTANT: drop the file
        # keys BEFORE copying — QueryDict.copy() deep-copies its values, and a large
        # (temp-file-backed) upload is a BufferedRandom that is not picklable, so copying
        # with files still present raises "cannot pickle 'BufferedRandom'". Files are
        # handled manually below from request.FILES, so removing them here loses nothing.
        data = request.data
        if hasattr(data, "_mutable"):
            data._mutable = True
        for key in ("attachment_file", "attachment_files", "attachment_file[]"):
            try:
                if hasattr(data, "pop"):
                    data.pop(key, None)
            except Exception:
                pass
        data_copy = data.copy() if hasattr(data, "copy") else dict(data)

        from .lesson_schedule import homework_due_at

        serializer = self.get_serializer(data=data_copy)
        serializer.is_valid(raise_exception=True)

        # Classwork is work done IN the lesson, so it has no deadline — ever. This is not a
        # cosmetic difference: `rewards.tasks.settle_due_homework` selects on `due_at__lte`,
        # so giving a classwork carrier a deadline silently enrols it in automatic scoring,
        # and classwork is paid only by a teacher's hand (docs/rewards/OVERHAUL.md §7).
        is_classwork = (
            str(serializer.validated_data.get("category") or "").upper()
            == Assignment.CATEGORY_CLASSWORK
        )
        assignment = serializer.save(
            classroom=classroom,
            created_by=request.user,
            # Homework has no manual deadline either: it runs from the lesson it is set until
            # the START of this classroom's next lesson. None (unschedulable classroom) = no
            # deadline.
            due_at=None if is_classwork else homework_due_at(classroom),
        )

        # Save all attachment files manually (primary + extras) so we control
        # the order and avoid the serializer touching any temp file.
        if files:
            for f in files[1:]:
                AssignmentExtraAttachment.objects.create(assignment=assignment, file=f)
            assignment.attachment_file = files[0]
            assignment.save(update_fields=["attachment_file", "updated_at"])

        # Auto-assign pastpaper/practice test access to students. Best-effort:
        # a failure here must not block assignment creation, but log it rather
        # than swallow silently (this call previously NameError'd unnoticed).
        try:
            grant_practice_test_library_access_for_assignment(assignment)
        except Exception:
            logger.exception(
                "grant_practice_test_library_access_for_assignment failed for assignment %s",
                getattr(assignment, "pk", None),
            )

        # Handle assessment_set_ids (multi) + legacy assessment_set_id — create one
        # HomeworkAssignment per set so a homework can bundle several assessments.
        raw_ids = request.data.get("assessment_set_ids")
        wanted_ids: list[int] = []
        if raw_ids:
            if isinstance(raw_ids, str):
                try:
                    raw_ids = json.loads(raw_ids)
                except Exception:
                    raw_ids = []
            if isinstance(raw_ids, (list, tuple)):
                for x in raw_ids:
                    try:
                        wanted_ids.append(int(x))
                    except (TypeError, ValueError):
                        continue
        legacy_id = request.data.get("assessment_set_id")
        if legacy_id:
            try:
                wanted_ids.append(int(legacy_id))
            except (TypeError, ValueError):
                pass
        # Dedup, preserve order.
        seen_ids: set[int] = set()
        ordered_ids = [sid for sid in wanted_ids if not (sid in seen_ids or seen_ids.add(sid))]

        # A homework is a plain classroom↔set link; content is served LIVE from the set's
        # questions at attempt time, so teacher edits reach every not-yet-started attempt
        # automatically (no snapshot to pin/resync).
        content_warnings = self._attach_assessment_sets(request, assignment, ordered_ids)

        # Vocabulary sets — reconcile against an empty set of existing links, which is
        # exactly "attach every selected set" on a freshly created assignment.
        self._reconcile_vocab_homeworks(request, assignment)

        # A homework is PUBLISHED by default, so creating one gives it to the class right
        # away — email the students. Runs LAST so the "what's inside" count reflects every
        # attached content (assessments + vocab). Best-effort + idempotent (notify claims
        # notified_at); a mail failure must never fail the assignment the teacher just made.
        try:
            from .mail_homework import notify_homework_assigned

            notify_homework_assigned(assignment)
        except Exception:  # pragma: no cover - defensive
            logger.exception("homework notify failed on create for assignment %s", assignment.pk)

        self._apply_video(request, assignment)

        data = self.get_serializer(assignment).data
        if content_warnings:
            data["content_warnings"] = content_warnings
        return Response(data, status=status.HTTP_201_CREATED)

    @staticmethod
    def _attach_assessment_sets(request, assignment, set_ids) -> list[str]:
        """Attach each selected assessment set to ``assignment``.

        Returns a list of human-readable warnings for every set that did NOT make it, so
        the caller can tell the teacher. ``uniq_assessment_hw_classroom_set`` lets a set
        reach a classroom only ONCE, ever: a set the class already has (from an earlier
        homework, or opened as classwork) stays on that older assignment and cannot be
        bound to this one. Swallowing that silently is what produced a homework whose
        instructions promised an assessment the student had no way to open — the whole
        card simply never rendered, and the teacher saw a clean success.

        Mirrors journals.delivery, which already reports its skipped sets this way.
        """
        from assessments.domain.homework_versioning import attach_assessment_set

        warnings: list[str] = []
        for sid in set_ids:
            try:
                homework, created = attach_assessment_set(
                    classroom=assignment.classroom,
                    assignment=assignment,
                    set_id=sid,
                    actor=request.user,
                )
            except Exception:
                logger.exception(
                    "Failed to create assessment homework for assignment_id=%s set_id=%s",
                    assignment.pk, sid,
                )
                warnings.append(f"Assessment #{sid} could not be attached.")
                continue
            if homework is None:
                logger.warning("assessment_set_id=%s not found; skipping", sid)
                warnings.append(f"Assessment #{sid} no longer exists.")
            elif not created:
                title = getattr(homework.assessment_set, "title", None) or f"#{sid}"
                logger.info(
                    "assessment set %s already assigned to classroom %s; not attached to assignment %s",
                    sid, assignment.classroom_id, assignment.pk,
                )
                warnings.append(
                    f"“{title}” was already given to this class, so it is not part of this "
                    f"homework — students open it from the homework it was first given with."
                )
        return warnings

    def _apply_video(self, request, assignment):
        """Reconcile the lesson video after the serializer set ``video_url``.

        Precedence: an uploaded file (``video_key``) wins and clears the link; explicit
        removal (``remove_video``) clears both; otherwise a non-empty link the serializer
        just saved clears any previously-uploaded file. A file and a link never coexist.
        Best-effort — the file is already in R2, so a bad key is logged and skipped rather
        than failing the save.
        """
        from .media_uploads import resolve_video_key

        truthy = {"1", "true", "yes", "on"}
        key = (request.data.get("video_key") or "").strip()
        remove = str(request.data.get("remove_video", "")).strip().lower() in truthy
        changed: set[str] = set()
        if key:
            try:
                assignment.video_file = resolve_video_key(key)
                assignment.video_url = ""
                changed |= {"video_file", "video_url"}
            except DjangoValidationError:
                logger.warning(
                    "rejected video_key=%s for assignment=%s", key, getattr(assignment, "pk", None)
                )
        elif remove:
            if assignment.video_file:
                assignment.video_file = None
            assignment.video_url = ""
            changed |= {"video_file", "video_url"}
        elif assignment.video_url and assignment.video_file:
            assignment.video_file = None  # a link (just saved) replaces an uploaded file
            changed.add("video_file")
        if changed:
            assignment.save(update_fields=list(changed) + ["updated_at"])

    def update(self, request, *args, **kwargs):
        # Approval guard: an edit that would attach an unapproved assessment is
        # rejected unless the teacher confirms (matches create()).
        if "assessment_set_ids" in request.data or "assessment_set_id" in request.data:
            guard = self._unapproved_assessment_guard(request, self._assessment_set_ids_from_request(request))
            if guard is not None:
                return guard
        # Read the standing status BEFORE the serializer overwrites it: publishing from the
        # edit form is a DRAFT -> PUBLISHED transition, and only the old value can tell us
        # that this save is the one that hands the work to the class.
        previous_status = getattr(self.get_object(), "status", None)
        # An ordinary save must never be the door archived work walks back through. `status`
        # is writable on the serializer with no `validate_status`, and the student queryset
        # filters on `status` alone — so a PATCH carrying PUBLISHED over an ARCHIVED row puts
        # last term's homework back at the top of the whole class's list, keeping its stale
        # `archived_at` and skipping `_open_to_class` (the publish tail below only fires on
        # the DRAFT transition), which leaves the past-paper launcher dead. Unarchiving is its
        # own action with its own semantics; say so rather than widening `_go_live` to cover
        # a case it was not written for.
        if (
            previous_status == Assignment.STATUS_ARCHIVED
            and str(request.data.get("status") or "").upper() == Assignment.STATUS_PUBLISHED
        ):
            return Response(
                {
                    "detail": (
                        "This homework is archived. Use Unarchive to give it back to the "
                        "class — saving an edit cannot republish it."
                    )
                },
                status=status.HTTP_400_BAD_REQUEST,
            )
        # Same multi-upload issue as create — strip attachment_file from
        # request.data so the serializer doesn't consume one of the files.
        files = list(request.FILES.getlist("attachment_file"))
        if not files:
            files = list(request.FILES.getlist("attachment_files"))
        if not files:
            files = list(request.FILES.getlist("attachment_file[]"))
        for f in files:
            try:
                validate_submission_upload(f)
            except DjangoValidationError as e:
                msg = e.messages[0] if getattr(e, "messages", None) else str(e)
                return Response({"detail": msg}, status=status.HTTP_400_BAD_REQUEST)

        # Make a sanitized copy of request.data without attachment_file fields,
        # and temporarily swap it in so the super().update() serializer call
        # doesn't see them. Drop the file keys BEFORE copying — copying a QueryDict
        # deep-copies its values and a large (temp-file-backed) upload is a non-picklable
        # BufferedRandom, which would raise "cannot pickle 'BufferedRandom'". Files are
        # handled manually below from request.FILES.
        original_data = request.data
        if hasattr(original_data, "_mutable"):
            original_data._mutable = True
        for key in ("attachment_file", "attachment_files", "attachment_file[]"):
            try:
                if hasattr(original_data, "pop"):
                    original_data.pop(key, None)
            except Exception:
                pass
        sanitized = original_data.copy() if hasattr(original_data, "copy") else dict(original_data)
        # Override request._full_data so DRF reads our sanitized version
        try:
            request._full_data = sanitized
        except Exception:
            pass

        super().update(request, *args, **kwargs)
        assignment = self.get_object()
        replace_all = str(request.query_params.get("replace_attachments", "")).lower() in ("1", "true", "yes", "on")
        if replace_all:
            _clear_assignment_teacher_attachments(assignment)
        if files:
            # Without ?replace_attachments the teacher is ADDING a file, not swapping one in.
            # The standing primary therefore steps down into the extras list before the new
            # file takes its place; otherwise the second edit simply reassigned
            # `attachment_file` and the first file fell off the assignment — 200 OK, no
            # warning, and a blob left orphaned in storage that no page could reach again.
            # `.name` re-points a row at the SAME stored blob, so nothing is re-uploaded.
            if not replace_all and assignment.attachment_file:
                AssignmentExtraAttachment.objects.create(
                    assignment=assignment, file=assignment.attachment_file.name
                )
            for f in files[1:]:
                AssignmentExtraAttachment.objects.create(assignment=assignment, file=f)
            assignment.attachment_file = files[0]
            assignment.save(update_fields=["attachment_file", "updated_at"])

        # Reconcile attached assessments on EDIT. create() builds these from
        # assessment_set_ids, but update() historically ignored them — so a teacher
        # who edited an assignment to add/change an assessment saw nothing happen
        # (reported bug). Only reconcile when the client actually sends the key so a
        # partial edit that omits assessments leaves existing links untouched.
        content_warnings: list[str] = []
        if "assessment_set_ids" in request.data or "assessment_set_id" in request.data:
            content_warnings = self._reconcile_assessment_homeworks(request, assignment)

        # Same rule for vocabulary: only touch the links when the client actually sends
        # the key, so a partial edit that omits vocabulary leaves the selection alone.
        # The teacher form always sends it on edit (empty list = detach everything).
        if "vocabulary_set_ids" in request.data:
            self._reconcile_vocab_homeworks(request, assignment)

        self._apply_video(request, assignment)

        # The save that turned a draft into published work is a publish, whichever endpoint
        # it arrived through. Last, so the attachments, assessments and vocabulary above are
        # already in place by the time the class is told the homework exists.
        if (
            previous_status == Assignment.STATUS_DRAFT
            and assignment.status == Assignment.STATUS_PUBLISHED
        ):
            self._go_live(assignment)

        data = self.get_serializer(assignment).data
        if content_warnings:
            data["content_warnings"] = content_warnings
        return Response(data)

    def _reconcile_assessment_homeworks(self, request, assignment) -> list[str]:
        """Bring an assignment's attached assessments in line with the selection sent
        on edit. Adds newly-selected sets (mirroring create()) and detaches de-selected
        ones — but never deletes a homework that has student attempts (they would
        CASCADE-delete with the HomeworkAssignment).

        Returns the warnings for sets that could not be attached (see
        ``_attach_assessment_sets``)."""
        # Parse wanted set ids the same way create() does (JSON string or list + legacy id).
        raw_ids = request.data.get("assessment_set_ids")
        wanted_ids: list[int] = []
        if raw_ids:
            if isinstance(raw_ids, str):
                try:
                    raw_ids = json.loads(raw_ids)
                except Exception:
                    raw_ids = []
            if isinstance(raw_ids, (list, tuple)):
                for x in raw_ids:
                    try:
                        wanted_ids.append(int(x))
                    except (TypeError, ValueError):
                        continue
        legacy_id = request.data.get("assessment_set_id")
        if legacy_id:
            try:
                wanted_ids.append(int(legacy_id))
            except (TypeError, ValueError):
                pass
        seen_ids: set[int] = set()
        wanted = [sid for sid in wanted_ids if not (sid in seen_ids or seen_ids.add(sid))]
        wanted_set = set(wanted)

        existing = {hw.assessment_set_id: hw for hw in assignment.assessment_homeworks.all()}

        # Attach newly-selected sets — same helper (and same warnings) as create().
        warnings = self._attach_assessment_sets(
            request, assignment, [sid for sid in wanted if sid not in existing]
        )

        # Detach de-selected sets — but keep any a student has already started.
        for set_id, hw in existing.items():
            if set_id in wanted_set:
                continue
            if hw.attempts.exists():
                logger.info(
                    "keeping assessment set %s on assignment %s: has student attempts",
                    set_id, assignment.pk,
                )
                continue
            try:
                hw.delete()
            except Exception:
                logger.exception(
                    "Failed to detach assessment set %s from assignment %s",
                    set_id, assignment.pk,
                )

        return warnings

    def _reconcile_vocab_homeworks(self, request, assignment):
        """Bring an assignment's attached vocabulary sets in line with the selection.

        Mirrors _reconcile_assessment_homeworks, with two deliberate differences:
        VocabHomework is unique per (assignment, set) rather than per classroom, so a
        set the class has already studied CAN be given again for revision; and a link a
        student has already studied is never detached, because VocabStudySession.homework
        is SET_NULL and detaching would strand those sessions with no homework to report
        against.
        """
        from vocabulary.models import VocabHomework, VocabSet

        classroom = assignment.classroom
        wanted = self._vocabulary_set_ids_from_request(request)
        wanted_set = set(wanted)

        existing = {hw.vocab_set_id: hw for hw in assignment.vocab_homeworks.all()}

        for sid in wanted:
            if sid in existing:
                continue
            # owner__isnull=True keeps a student's personal set out of classroom
            # homework. The serializer already 400s on those; this is the last line.
            vset = VocabSet.objects.filter(pk=sid, owner__isnull=True).first()
            if vset is None:
                logger.warning("vocabulary set %s not found (or personal); skipping", sid)
                continue
            try:
                try:
                    with transaction.atomic():
                        VocabHomework.objects.create(
                            classroom=classroom,
                            assignment=assignment,
                            vocab_set=vset,
                            assigned_by=request.user,
                        )
                except IntegrityError:
                    # uniq_vocab_hw_assignment_set — already attached (double submit).
                    logger.info(
                        "vocabulary set %s already attached to assignment %s; skipping",
                        sid, assignment.pk,
                    )
            except Exception:
                logger.exception(
                    "Failed to attach vocabulary homework assignment_id=%s set_id=%s",
                    assignment.pk, sid,
                )

        for set_id, hw in existing.items():
            if set_id in wanted_set:
                continue
            if hw.sessions.exists():
                logger.info(
                    "keeping vocabulary set %s on assignment %s: student has studied it",
                    set_id, assignment.pk,
                )
                continue
            try:
                hw.delete()
            except Exception:
                logger.exception(
                    "Failed to detach vocabulary set %s from assignment %s",
                    set_id, assignment.pk,
                )

    def partial_update(self, request, *args, **kwargs):
        kwargs["partial"] = True
        return self.update(request, *args, **kwargs)

    def perform_destroy(self, instance):
        if not has_cap(self.request.user, instance.classroom, "can_delete_assignment"):
            raise PermissionDenied("Only a teacher or owner can delete assignments (TAs can archive).")
        instance.delete()

    def perform_update(self, serializer):
        if not has_cap(self.request.user, serializer.instance.classroom, "can_manage_assignments"):
            raise PermissionDenied("Only the teaching team can edit assignments.")
        serializer.save()

    def _parse_remove_file_ids(self, request) -> list[int]:
        raw = request.data.get("remove_file_ids")
        if raw in (None, "", []):
            return []
        if isinstance(raw, list):
            ids = raw
        else:
            s = str(raw).strip()
            try:
                ids = json.loads(s) if s.startswith("[") else [int(x) for x in s.split(",") if x.strip().isdigit()]
            except (json.JSONDecodeError, TypeError, ValueError):
                return []
        out: list[int] = []
        for x in ids:
            try:
                out.append(int(x))
            except (TypeError, ValueError):
                continue
        return out

    @action(
        detail=True,
        methods=["post"],
        url_path="submit",
        throttle_classes=[
            HomeworkSubmitThrottle,
            HomeworkSubmitGlobalThrottle,
            HomeworkSubmitClassThrottle,
        ],
    )
    def submit(self, request, classroom_pk=None, pk=None):
        classroom = self.get_classroom()
        if not classroom.memberships.filter(user=request.user).exclude(
            status=ClassroomMembership.STATUS_REMOVED
        ).exists():
            return Response({"detail": "Not a member."}, status=status.HTTP_403_FORBIDDEN)

        student = request.user
        if not classroom.memberships.filter(user=student, role=ClassroomMembership.ROLE_STUDENT).exists():
            return Response(
                {"detail": "Only students can submit homework for this assignment."},
                status=status.HTTP_403_FORBIDDEN,
            )
        # A student never sees DRAFT or ARCHIVED work (get_queryset), so to them it does not
        # exist: 404, exactly like a missing id. The due-date lock further down is no gate for
        # it, because homework has a due_at from creation, draft or not.
        assignment = get_object_or_404(
            Assignment, pk=pk, classroom=classroom, status=Assignment.STATUS_PUBLISHED
        )

        new_files = list(request.FILES.getlist("files"))
        if not new_files:
            new_files = list(request.FILES.getlist("file"))
        for f in new_files:
            try:
                validate_submission_upload(f)
            except DjangoValidationError as e:
                msg = e.messages[0] if getattr(e, "messages", None) else str(e)
                return Response({"detail": msg}, status=status.HTTP_400_BAD_REQUEST)

        remove_ids = self._parse_remove_file_ids(request)

        try:
            sub, _ = Submission.objects.get_or_create(assignment=assignment, student=student)
        except IntegrityError:
            sub = Submission.objects.get(assignment=assignment, student=student)

        batch_max = max_batch_upload_bytes()
        batch_total = 0
        for f in new_files:
            sz = getattr(f, "size", None)
            if sz is None:
                try:
                    pos = f.tell()
                    f.seek(0, os.SEEK_END)
                    sz = f.tell()
                    f.seek(pos)
                except (OSError, AttributeError):
                    sz = 0
            batch_total += int(sz or 0)
        if batch_total > batch_max:
            record_homework_submit_error()
            return Response(
                {
                    "detail": (
                        f"Total upload size for this request ({batch_total} bytes) exceeds "
                        f"the maximum allowed ({batch_max} bytes)."
                    )
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        serializer = SubmitSerializer(
            data=request.data,
            context={
                "new_files_count": len(new_files),
                "submission_id": sub.pk,
                "remove_file_ids": remove_ids,
            },
        )
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        record_homework_submit_attempt()

        past_due = assignment.due_at and timezone.now() > assignment.due_at

        resolved_attempt = None
        if "attempt_id" in data:
            attempt_id = data.get("attempt_id")
            if attempt_id is None:
                resolved_attempt = None
            else:
                att = TestAttempt.objects.filter(id=attempt_id, student=student).first()
                if not att:
                    record_homework_submit_error()
                    return Response(
                        {"detail": "Invalid attempt id for this student."}, status=status.HTTP_400_BAD_REQUEST
                    )
                targets = assignment_target_practice_test_ids(assignment)
                if targets and att.practice_test_id not in targets:
                    record_homework_submit_error()
                    return Response(
                        {"detail": "That attempt does not belong to a practice test linked to this homework."},
                        status=status.HTTP_400_BAD_REQUEST,
                    )
                resolved_attempt = att

        file_tokens_list: list[str] = data.get("file_tokens_list") or []
        expected_revision = data.get("expected_revision")

        max_files = max_files_per_submission()
        remaining_slots = SubmissionFile.objects.filter(submission=sub).exclude(pk__in=remove_ids).count()
        if remaining_slots + len(new_files) > max_files:
            record_homework_submit_error()
            return Response(
                {
                    "detail": (
                        f"Too many files for one submission (would exceed {max_files}). "
                        "Remove files or submit fewer at once."
                    )
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        staged_paths: list[str] = []
        staged_uploads = []
        for i, uf in enumerate(new_files):
            tok = file_tokens_list[i] if i < len(file_tokens_list) else None
            if tok and SubmissionFile.objects.filter(submission_id=sub.pk, upload_token=tok[:64]).exists():
                continue
            su = stream_upload_to_storage(sub.pk, uf, upload_token=tok)
            staged_uploads.append(su)
            staged_paths.append(su.storage_path)
            HomeworkStagedUpload.objects.update_or_create(
                submission_id=sub.pk,
                storage_path=su.storage_path,
                defaults={
                    "upload_token": (su.upload_token or "")[:64],
                    "content_sha256": su.content_sha256 or "",
                    "deterministic": True,
                    "status": HomeworkStagedUpload.STATUS_STAGING,
                },
            )

        do_submit = data.get("submit", True)

        def commit_all():
            nonlocal sub
            with transaction.atomic():
                s = Submission.objects.select_for_update().get(pk=sub.pk)
                if expected_revision is not None and int(expected_revision) != s.revision:
                    raise SubmitFlowError(_revision_conflict_response(s))
                try:
                    assert_student_edit_allowed(s)
                except DRFValidationError as e:
                    raise SubmitFlowError(Response(e.detail, status=status.HTTP_400_BAD_REQUEST))
                if past_due and s.status != Submission.STATUS_RETURNED:
                    raise SubmitFlowError(
                        Response(
                            {"detail": "The due date has passed. You can no longer change your submission."},
                            status=status.HTTP_400_BAD_REQUEST,
                        )
                    )

                prev_attempt_id = s.attempt_id
                to_delete = list(SubmissionFile.objects.filter(pk__in=remove_ids, submission=s))
                delete_pks = {sf.pk for sf in to_delete}
                attempt_changed = False
                if "attempt_id" in data:
                    new_att = resolved_attempt
                    if s.attempt_id != getattr(new_att, "id", None):
                        attempt_changed = True
                    s.attempt = new_att

                remaining_qs = s.files.exclude(pk__in=delete_pks) if delete_pks else s.files.all()
                remaining_file_count = remaining_qs.count()
                existing_sha = set(
                    remaining_qs.exclude(content_sha256="").values_list("content_sha256", flat=True)
                )
                existing_tokens = set(
                    remaining_qs.exclude(upload_token="").values_list("upload_token", flat=True)
                )

                would_attach = 0
                for su in staged_uploads:
                    if su.content_sha256 and su.content_sha256 in existing_sha:
                        abandon_staged_uploads(s.pk, [su.storage_path])
                        continue
                    tok = (su.upload_token or "")[:64]
                    if tok and tok in existing_tokens:
                        abandon_staged_uploads(s.pk, [su.storage_path])
                        continue
                    would_attach += 1
                    if su.content_sha256:
                        existing_sha.add(su.content_sha256)
                    if tok:
                        existing_tokens.add(tok)

                prospective_file_count = remaining_file_count + would_attach
                if do_submit and prospective_file_count == 0 and s.attempt_id is None:
                    raise SubmitFlowError(
                        Response(
                            {"detail": "Submit at least one file or link a test attempt."},
                            status=status.HTTP_400_BAD_REQUEST,
                        )
                    )

                prev_status = s.status
                submit_will_transition = do_submit and prev_status in (
                    Submission.STATUS_DRAFT,
                    Submission.STATUS_RETURNED,
                )
                need_revision_bump = (
                    bool(to_delete)
                    or attempt_changed
                    or would_attach > 0
                    or submit_will_transition
                )
                if need_revision_bump:
                    s.revision += 1
                rev = s.revision

                for sf in to_delete:
                    audit_submission_event(
                        s.pk,
                        request.user.pk,
                        SubmissionAuditEvent.EVENT_FILE_REMOVE,
                        {"file_id": sf.pk},
                        submission_revision=rev,
                    )
                    sf.delete()

                if attempt_changed:
                    audit_submission_event(
                        s.pk,
                        request.user.pk,
                        SubmissionAuditEvent.EVENT_ATTEMPT_CHANGE,
                        {
                            "from_attempt_id": prev_attempt_id,
                            "to_attempt_id": s.attempt_id,
                        },
                        submission_revision=rev,
                    )

                for su in staged_uploads:
                    if SubmissionFile.objects.filter(submission=s, content_sha256=su.content_sha256).exists():
                        abandon_staged_uploads(s.pk, [su.storage_path])
                        continue
                    tok = (su.upload_token or "")[:64]
                    if tok and SubmissionFile.objects.filter(submission=s, upload_token=tok).exists():
                        abandon_staged_uploads(s.pk, [su.storage_path])
                        continue
                    row = SubmissionFile(
                        submission=s,
                        file_name=su.file_name,
                        file_type=su.file_type,
                        content_sha256=su.content_sha256,
                        upload_token=tok,
                    )
                    row.file.name = su.storage_path
                    try:
                        row.save()
                    except IntegrityError:
                        abandon_staged_uploads(s.pk, [su.storage_path])
                        continue
                    HomeworkStagedUpload.objects.filter(
                        submission_id=s.pk,
                        storage_path=su.storage_path,
                    ).update(status=HomeworkStagedUpload.STATUS_ATTACHED, content_sha256=su.content_sha256 or "")
                    audit_submission_event(
                        s.pk,
                        request.user.pk,
                        SubmissionAuditEvent.EVENT_FILE_ADD,
                        {"submission_file_id": row.pk, "file_name": row.file_name},
                        submission_revision=rev,
                    )

                if do_submit:
                    try:
                        s.mark_submitted()
                    except ValueError as e:
                        raise SubmitFlowError(Response({"detail": str(e)}, status=status.HTTP_400_BAD_REQUEST))
                    _audit(
                        s,
                        request.user,
                        SubmissionAuditEvent.EVENT_STATUS_CHANGE,
                        {"from": prev_status, "to": s.status},
                    )

                s.save()
                sub = s

        try:
            db_retry_operation(commit_all)
        except SubmitFlowError as e:
            record_homework_submit_error()
            abandon_staged_uploads(sub.pk, staged_paths)
            return e.response
        except Exception:
            record_homework_submit_error()
            abandon_staged_uploads(sub.pk, staged_paths)
            raise

        record_homework_submit_success()
        sub = (
            Submission.objects.filter(pk=sub.pk)
            .select_related("student", "attempt", "attempt__practice_test", "review", "review__teacher")
            .prefetch_related("files")
            .first()
        )
        return Response(SubmissionSerializer(sub, context={"request": request}).data)

    @action(detail=True, methods=["get"], url_path="my-submission")
    def my_submission(self, request, classroom_pk=None, pk=None):
        classroom = self.get_classroom()
        if not classroom.memberships.filter(user=request.user).exclude(
            status=ClassroomMembership.STATUS_REMOVED
        ).exists():
            return Response({"detail": "Not a member."}, status=status.HTTP_403_FORBIDDEN)
        is_student = classroom.memberships.filter(
            user=request.user, role=ClassroomMembership.ROLE_STUDENT
        ).exists()
        # Unpublished work does not exist to a student, as in submit. This GET writes, too: the
        # sync below creates and auto-grades a Submission, so it must never reach a draft or an
        # archived homework. Staff see drafts, so their lookup is unfiltered.
        assignments = Assignment.objects.filter(classroom=classroom)
        if is_student:
            assignments = assignments.filter(status=Assignment.STATUS_PUBLISHED)
        assignment = get_object_or_404(assignments, pk=pk)
        if is_student:
            try:
                sync_practice_submission_for_assignment(request.user, assignment)
            except Exception:
                logger.exception(
                    "sync_practice_submission_failed assignment_id=%s user_id=%s",
                    assignment.pk,
                    request.user.pk,
                )
            # Also lazy-sync assessment homework (a bundle can hold several).
            hw_links = list(assignment.assessment_homeworks.all())
            if hw_links:
                from assessments.models import AssessmentAttempt
                from classes.homework_auto_submit import sync_assessment_submission

                for hw_link in hw_links:
                    att = AssessmentAttempt.objects.filter(
                        homework=hw_link,
                        student=request.user,
                        status__in=[AssessmentAttempt.STATUS_SUBMITTED, AssessmentAttempt.STATUS_GRADED],
                    ).order_by("-submitted_at").first()
                    if att:
                        try:
                            sync_assessment_submission(att)
                        except Exception:
                            logger.exception(
                                "sync_assessment_submission_failed assignment_id=%s user_id=%s",
                                assignment.pk,
                                request.user.pk,
                            )
        sub = (
            Submission.objects.filter(assignment=assignment, student=request.user)
            .select_related("attempt", "attempt__practice_test", "review", "review__teacher")
            .prefetch_related("files")
            .first()
        )
        if not sub:
            # Nothing handed in yet — but the auto-graded half of a homework with a manual
            # share can already be settled, and on vocabulary- or upload-only homework no
            # Submission row exists until the student uploads. Serving the composition only
            # with a row would hide the part of their grade that IS decided, and the line
            # that says their teacher is still checking, for as long as they have not
            # uploaded. The key is present and null on homework with no manual component, so
            # a client reads one shape either way.
            from .grade_composition import composed_grade_payload_for

            return Response(
                {"composed_grade": composed_grade_payload_for(assignment, request.user)},
                status=status.HTTP_200_OK,
            )
        return Response(SubmissionSerializer(sub, context={"request": request}).data)

    @action(detail=True, methods=["get"], url_path="submissions")
    def submissions(self, request, classroom_pk=None, pk=None):
        classroom = self.get_classroom()
        if not has_cap(request.user, classroom, "can_grade"):
            return Response({"detail": "Only the teaching team can view submissions."}, status=status.HTTP_403_FORBIDDEN)
        assignment = get_object_or_404(Assignment, pk=pk, classroom=classroom)
        # The lazy practice sync. This GET writes, so it runs for PUBLISHED homework and ACTIVE
        # students only: it used to hand a draft in and re-grade archived work from a retake.
        sync_practice_submissions_for_class(assignment)

        # Lazy-sync assessment homework submissions (a bundle can hold several).
        hw_links = list(assignment.assessment_homeworks.all())
        if hw_links:
            from assessments.models import AssessmentAttempt
            from classes.homework_auto_submit import sync_assessment_submission

            submitted_attempts = AssessmentAttempt.objects.filter(
                homework__in=hw_links,
                status__in=[AssessmentAttempt.STATUS_SUBMITTED, AssessmentAttempt.STATUS_GRADED],
            ).select_related("student")
            for att in submitted_attempts:
                try:
                    sync_assessment_submission(att)
                except Exception:
                    logger.exception(
                        "sync_assessment_submission_failed assignment_id=%s attempt_id=%s",
                        assignment.pk,
                        att.pk,
                    )
        qs = (
            Submission.objects.filter(assignment=assignment)
            # ``assignment`` is here for ``composed_grade``: the serializer asks every row's
            # homework whether the teacher's mark carries a share of the grade. Without it
            # that question cost one query per student — on every homework, including the
            # overwhelming majority that never opted in and answer null. Twenty students
            # across a twelve-homework gradebook was 240 queries for a homework this view
            # is already holding in its hand.
            .select_related(
                "assignment", "student", "attempt", "attempt__practice_test", "review", "review__teacher"
            )
            .prefetch_related("files")
        )
        rows = list(qs)
        # One Assignment object for the whole list, not one per row. Everything the
        # composition reads off the homework — its share, its deadline, its attachments —
        # is the same for every student on it, so anything Django caches on the instance is
        # worked out once instead of per student.
        for row in rows:
            row.assignment = assignment
        return Response(SubmissionSerializer(rows, many=True, context={"request": request}).data)


class SubmissionAdminViewSet(ReadOnlyModelViewSet):
    """
    Grading: list/retrieve only for submissions in classes where the user is ADMIN.
    """

    permission_classes = [IsAuthenticatedAndNotFrozen]
    serializer_class = SubmissionSerializer

    def get_queryset(self):
        user = self.request.user
        # Graders = the teaching team (TA + Teacher + Owner) per the capability matrix.
        admin_class_ids = ClassroomMembership.objects.filter(
            user=user, role__in=ClassroomMembership.STAFF_ROLES
        ).exclude(status=ClassroomMembership.STATUS_REMOVED).values_list("classroom_id", flat=True)
        return (
            Submission.objects.filter(assignment__classroom_id__in=admin_class_ids)
            .select_related(
                "assignment__classroom", "student", "attempt", "attempt__practice_test", "review", "review__teacher"
            )
            .prefetch_related("files")
            .distinct()
        )

    def get_object(self):
        queryset = self.filter_queryset(self.get_queryset())
        lookup_url_kwarg = self.lookup_url_kwarg or self.lookup_field
        lookup = self.kwargs.get(lookup_url_kwarg)
        try:
            return queryset.get(**{self.lookup_field: lookup})
        except Submission.DoesNotExist:
            if Submission.objects.filter(pk=lookup).exists():
                raise PermissionDenied(detail="You are not allowed to access this submission.")
            raise NotFound()

    def list(self, request, *args, **kwargs):
        """Avoid accidental bulk export; grading uses per-assignment submissions/ or retrieve by id."""
        return Response(
            {"detail": "Listing all submissions is not supported. Use class assignment submissions."},
            status=status.HTTP_403_FORBIDDEN,
        )

    def get_classroom(self):
        submission = self.get_object()
        return submission.assignment.classroom

    @action(detail=True, methods=["post"], url_path="grade")
    def grade(self, request, pk=None):
        submission = self.get_object()
        classroom = submission.assignment.classroom
        if not has_cap(request.user, classroom, "can_grade"):
            return Response({"detail": "Only the teaching team can grade."}, status=status.HTTP_403_FORBIDDEN)

        serializer = SubmissionReviewUpsertSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        review = None
        prev_status = None

        def _grade_tx():
            nonlocal submission, review, prev_status
            with transaction.atomic():
                submission = (
                    Submission.objects.select_for_update()
                    .select_related("assignment", "assignment__classroom")
                    .get(pk=submission.pk)
                )
                expected_revision = data.get("expected_revision")
                if expected_revision is not None and int(expected_revision) != submission.revision:
                    raise SubmitFlowError(_revision_conflict_response(submission))
                try:
                    assert_teacher_grade_allowed(submission)
                except DRFValidationError as e:
                    raise SubmitFlowError(Response(e.detail, status=status.HTTP_400_BAD_REQUEST))

                prev_status = submission.status
                review, _ = SubmissionReview.objects.get_or_create(
                    submission=submission, defaults={"teacher": request.user}
                )
                if "grade" in data:
                    review.grade = data["grade"]
                    if data["grade"] is not None:
                        # A person just AWARDED a number, so the row is no longer
                        # machine-graded. The flag was only ever set by the auto-grading
                        # paths and never cleared here, so a teacher who re-marked an
                        # auto-graded submission left a row that still claimed to be
                        # automatic: the gradebook credited the machine, the assessment
                        # re-sync's "never overwrite a human teacher's grade" guard did not
                        # recognise the mark it was protecting, and a composed grade could
                        # not tell the teacher's share from the engine's.
                        #
                        # Only here, and only for a number. This endpoint also takes a
                        # feedback-only save — "Have another go." with no grade typed — and
                        # clearing the flag for one of those hands the machine's own score
                        # to the teacher: the re-sync guard then refuses to update it ever
                        # again, so a student who re-sat the quiz and scored 100 would keep
                        # the 0 they were first given, on homework that never asked for a
                        # manual share at all. Clearing a grade (an explicit null) does not
                        # mark the row either — there is no mark left to protect.
                        review.is_auto = False
                if "feedback" in data:
                    review.feedback = data["feedback"]
                review.teacher = request.user
                review.save()

                submission.status = Submission.STATUS_REVIEWED
                submission.revision += 1
                submission.save(update_fields=["status", "updated_at", "revision"])

                _audit(
                    submission,
                    request.user,
                    SubmissionAuditEvent.EVENT_REVIEW_UPSERT,
                    {
                        "previous_status": prev_status,
                        "grade": str(review.grade) if review.grade is not None else None,
                        "feedback_chars": len(review.feedback or ""),
                    },
                )
                if prev_status != Submission.STATUS_REVIEWED:
                    _audit(
                        submission,
                        request.user,
                        SubmissionAuditEvent.EVENT_STATUS_CHANGE,
                        {"from": prev_status, "to": submission.status},
                    )

        try:
            db_retry_operation(_grade_tx)
        except SubmitFlowError as e:
            return e.response

        classroom_id = submission.assignment.classroom_id
        student_id = submission.student_id
        transaction.on_commit(lambda: _emit_grade_realtime(classroom_id, student_id))

        submission = (
            Submission.objects.filter(pk=submission.pk)
            .select_related("student", "attempt", "attempt__practice_test", "review", "review__teacher")
            .prefetch_related("files")
            .first()
        )
        return Response(SubmissionSerializer(submission, context={"request": request}).data)

    @action(detail=True, methods=["post"], url_path="return")
    def return_for_revision(self, request, pk=None):
        """Teacher returns submitted/reviewed work so the student can edit and resubmit."""
        submission = self.get_object()
        classroom = submission.assignment.classroom
        if not has_cap(request.user, classroom, "can_grade"):
            return Response({"detail": "Only the teaching team can return submissions."}, status=status.HTTP_403_FORBIDDEN)

        ser = SubmissionReturnSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        note = (ser.validated_data.get("note") or "").strip()

        prev = None

        def _return_tx():
            nonlocal submission, prev
            with transaction.atomic():
                submission = (
                    Submission.objects.select_for_update()
                    .select_related("assignment", "assignment__classroom")
                    .get(pk=submission.pk)
                )
                expected_revision = ser.validated_data.get("expected_revision")
                if expected_revision is not None and int(expected_revision) != submission.revision:
                    raise SubmitFlowError(_revision_conflict_response(submission))
                try:
                    assert_teacher_return_allowed(submission)
                except DRFValidationError as e:
                    raise SubmitFlowError(Response(e.detail, status=status.HTTP_400_BAD_REQUEST))

                prev = submission.status
                submission.status = Submission.STATUS_RETURNED
                submission.returned_at = timezone.now()
                submission.return_note = note[:10000]
                submission.revision += 1
                submission.save(
                    update_fields=["status", "returned_at", "return_note", "updated_at", "revision"]
                )

                _audit(
                    submission,
                    request.user,
                    SubmissionAuditEvent.EVENT_RETURN,
                    {"from_status": prev, "to_status": Submission.STATUS_RETURNED, "note": note[:5000]},
                )

        try:
            db_retry_operation(_return_tx)
        except SubmitFlowError as e:
            return e.response

        cid = submission.assignment.classroom_id
        sid = submission.student_id
        transaction.on_commit(lambda: _emit_return_realtime(cid, sid))

        submission = (
            Submission.objects.filter(pk=submission.pk)
            .select_related("student", "attempt", "attempt__practice_test", "review", "review__teacher")
            .prefetch_related("files")
            .first()
        )
        return Response(SubmissionSerializer(submission, context={"request": request}).data)

    @action(detail=True, methods=["get"], url_path="audit-log")
    def audit_log(self, request, pk=None):
        submission = self.get_object()
        classroom = submission.assignment.classroom
        is_teacher = has_cap(request.user, classroom, "can_grade")
        is_owner = request.user.pk == submission.student_id
        if not (is_teacher or is_owner):
            return Response({"detail": "Not allowed."}, status=status.HTTP_403_FORBIDDEN)
        qs = submission.audit_events.all()[:300]
        return Response(SubmissionAuditEventReadSerializer(qs, many=True).data)


class ClassCommentListCreateView(APIView):
    """
    Threaded comments on announcements or classwork.
    GET: ?target_type=post|assignment&target_id=<pk>
    POST: { target_type, target_id, content, parent? }
    """

    permission_classes = [IsAuthenticatedAndNotFrozen]

    def get(self, request, classroom_pk):
        classroom = get_object_or_404(Classroom, pk=classroom_pk)
        if not classroom.memberships.filter(user=request.user).exclude(
            status=ClassroomMembership.STATUS_REMOVED
        ).exists():
            return Response({"detail": "Not a member."}, status=status.HTTP_403_FORBIDDEN)
        tt = (request.query_params.get("target_type") or "").strip().lower()
        if tt == "post":
            tt = ClassComment.TARGET_POST
        elif tt == "assignment":
            tt = ClassComment.TARGET_ASSIGNMENT
        tid = request.query_params.get("target_id")
        if tt not in (ClassComment.TARGET_POST, ClassComment.TARGET_ASSIGNMENT) or not tid:
            return Response(
                {"detail": "Query params target_type (post|assignment) and target_id are required."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        try:
            tid = int(tid)
        except (TypeError, ValueError):
            return Response({"detail": "Invalid target_id."}, status=status.HTTP_400_BAD_REQUEST)
        if tt == ClassComment.TARGET_POST:
            if not ClassPost.objects.filter(pk=tid, classroom=classroom).exists():
                return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)
        elif not Assignment.objects.filter(pk=tid, classroom=classroom).exists():
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)
        qs = ClassComment.objects.filter(classroom=classroom, target_type=tt, target_id=tid).select_related(
            "author", "parent"
        )
        # context={"request": ...} is load-bearing, not boilerplate: without it the author's
        # profile_image_url degrades to a relative /media/ path with no error, which then
        # renders as initials — indistinguishable from "no photo uploaded".
        return Response(ClassCommentSerializer(qs, many=True, context={"request": request}).data)

    def post(self, request, classroom_pk):
        classroom = get_object_or_404(Classroom, pk=classroom_pk)
        if not classroom.memberships.filter(user=request.user).exclude(
            status=ClassroomMembership.STATUS_REMOVED
        ).exists():
            return Response({"detail": "Not a member."}, status=status.HTTP_403_FORBIDDEN)
        ser = ClassCommentSerializer(data=request.data, context={"classroom": classroom, "request": request})
        ser.is_valid(raise_exception=True)
        c = ser.save(classroom=classroom, author=request.user)
        # Realtime delivery hint: refetch comments from canonical endpoint.
        from realtime.services import emit_to_classroom_members, emit_to_user

        emit_to_classroom_members(
            classroom_id=classroom.pk,
            event_type="comments.updated",
            payload={
                "classroom_id": classroom.pk,
                "target_type": c.target_type,
                "target_id": c.target_id,
                "comment_id": c.pk,
                "parent_id": c.parent_id,
                "reason": "comment",
            },
        )
        if c.parent_id and c.parent and c.parent.author_id and c.parent.author_id != request.user.pk:
            emit_to_user(
                user_id=c.parent.author_id,
                event_type="notifications.updated",
                payload={"reason": "comment_reply", "classroom_id": classroom.pk},
            )
            from notifications import constants as note_const
            from notifications.services import notify

            notify(
                c.parent.author,
                event=note_const.EVENT_COMMENT_REPLY,
                title="Somebody replied to you",
                body=(c.body or "")[:140],
                link_url=f"/classes/{classroom.pk}",
                dedupe_key=f"reply:{c.parent_id}",
            )
        return Response(ClassCommentSerializer(c, context={"request": request}).data, status=status.HTTP_201_CREATED)


class OpsStatsView(APIView):
    """
    GET /classes/ops/stats/
    Aggregate statistics for the ops dashboard — replaces N individual
    listAssignments() calls with a single annotated query.

    Returns:
      total_classrooms    int   all classrooms visible to the actor
      managed_classrooms  int   classrooms where actor has ADMIN role
      total_assignments   int   across all managed classrooms
      active_assignments  int   assignments without completed_at set
    """

    permission_classes = [IsAuthenticatedAndNotFrozen]

    def get(self, request):
        if not is_global_scope_staff(request.user):
            # Fall back to only classrooms the user admins
            managed_ids = ClassroomMembership.objects.filter(
                user=request.user, role="ADMIN"
            ).values_list("classroom_id", flat=True)
            total_classrooms = Classroom.objects.filter(
                memberships__user=request.user,
                memberships__status__in=ClassroomMembership.NON_REMOVED_STATUSES,
            ).distinct().count()
        else:
            managed_ids = ClassroomMembership.objects.filter(
                user=request.user, role="ADMIN"
            ).values_list("classroom_id", flat=True)
            total_classrooms = Classroom.objects.count()

        managed_count = len(managed_ids)

        qs = Assignment.objects.filter(classroom_id__in=managed_ids)
        total_assignments = qs.count()
        # "active" = has a future or no due date (no completed_at field exists on Assignment)
        active_assignments = qs.filter(
            Q(due_at__isnull=True) | Q(due_at__gte=timezone.now())
        ).count()

        return Response(
            {
                "total_classrooms": total_classrooms,
                "managed_classrooms": managed_count,
                "total_assignments": total_assignments,
                "active_assignments": active_assignments,
            }
        )


class OpsAttentionView(APIView):
    """
    GET /classes/ops/attention/
    Returns actionable signals for the ops dashboard:
      - overdue_assignments: top-5 assignments past due_at, with classroom name + days overdue
      - overdue_count: total count of overdue assignments visible to this actor
      - scoring_failures: count of AssessmentAttempts in GRADING_FAILED state
    """

    permission_classes = [IsAuthenticatedAndNotFrozen]

    def get(self, request):
        now = timezone.now()

        if is_global_scope_staff(request.user):
            all_classroom_ids = Classroom.objects.values_list("id", flat=True)
        else:
            all_classroom_ids = ClassroomMembership.objects.filter(
                user=request.user, role="ADMIN"
            ).values_list("classroom_id", flat=True)

        # Overdue = has a due_at in the past
        overdue_qs = (
            Assignment.objects.filter(
                classroom_id__in=all_classroom_ids,
                due_at__lt=now,
            )
            .select_related("classroom")
            .order_by("due_at")  # oldest first
        )
        overdue_count = overdue_qs.count()
        top_overdue = overdue_qs[:5]

        overdue_items = []
        for a in top_overdue:
            delta = now - a.due_at
            overdue_items.append(
                {
                    "id": a.id,
                    "title": a.title,
                    "classroom_name": a.classroom.name,
                    "classroom_id": a.classroom_id,
                    "due_at": a.due_at.isoformat(),
                    "days_overdue": delta.days,
                }
            )

        # Scoring failures — cross-app import, safe to do here (assessments is a stable dep)
        scoring_failures = 0
        try:
            from assessments.models import AssessmentAttempt
            scoring_failures = AssessmentAttempt.objects.filter(
                grading_status=AssessmentAttempt.GRADING_FAILED
            ).count()
        except Exception:
            pass

        return Response(
            {
                "overdue_assignments": overdue_items,
                "overdue_count": overdue_count,
                "scoring_failures": scoring_failures,
            }
        )

