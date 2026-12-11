"""Deliver a Journal's sessions into a live classroom.

The Journals app authors **templates**: one plan per (subject, level), shared by every
classroom of that course. This module is the seam where a template becomes real work for
real students — what ``services.release_lesson_into_classroom`` reserved space for.

Two distinct teacher actions live here:

* **Release homework** — build a ``classes.Assignment`` from the session's homework brief,
  due at the START of the classroom's next lesson, and attach its assessments/pastpapers.
* **Grant** — the in-lesson "give the class access to this" button, for one item of the
  classwork plan (new-topic or exercise content) or for a midterm session.

Content is never copied onto the classroom. It is read through the template FK and
materialized exactly once, into the structures students already read. Which structure
that is differs per content type, and each one has a different live gate:

===================  ==========================================================
assessment set       a ``HomeworkAssignment`` row + STUDENT membership IS the
                     gate — there is no per-student access row
pastpaper / pack     the legacy ``PracticeTest.assigned_users`` M2M; publishing
                     a test never exposes it on its own
midterm              a ``ResourceAccessGrant`` **plus** a ``MidtermSchedule``;
                     and access alone is still not enough to let a student in —
                     the teacher must also generate the 6-digit start code
===================  ==========================================================
"""

from __future__ import annotations

import logging
import os.path

from django.db import IntegrityError, transaction
from django.utils import timezone

from classes.link_utils import labels_for

from .models import (
    ClassroomJournal,
    ClassroomLesson,
    ClassroomLessonGrant,
    Journal,
    JournalLesson,
)

logger = logging.getLogger(__name__)


class DeliveryError(Exception):
    """A delivery action could not be completed. ``code`` is a stable machine string."""

    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


# ── binding ────────────────────────────────────────────────────────────────────


def journal_for_classroom(classroom) -> Journal | None:
    """The published Journal this classroom should be teaching, or None.

    Both models use the same subject ("ENGLISH"/"MATH") and level vocabularies, so this is
    a direct lookup. ``Classroom.level`` is optional, so a classroom with no level has no
    journal — that is a data gap for an admin to fix, not an error.
    """
    if not classroom.level:
        return None
    return Journal.objects.filter(
        subject=classroom.subject, level=classroom.level, status=Journal.STATUS_PUBLISHED
    ).first()


def get_binding(classroom, *, actor=None, create: bool = False) -> ClassroomJournal | None:
    """The classroom's journal binding; optionally create it on first use.

    Binding is lazy — a teacher opening the Lessons tab binds the class automatically
    rather than having to press a setup button first.
    """
    binding = ClassroomJournal.objects.filter(classroom=classroom).select_related("journal").first()
    if binding is not None:
        # Re-check the status on EVERY read, not just when binding. Publication is the
        # switch that makes a plan deliverable, so unpublishing or archiving one has to
        # stop delivery immediately — otherwise a class bound while the journal was live
        # keeps handing out draft content afterwards. The row is left in place: it holds
        # the date anchor, and re-publishing restores the plan unchanged.
        if binding.journal.status != Journal.STATUS_PUBLISHED:
            return None
        return binding
    if not create:
        return binding
    journal = journal_for_classroom(classroom)
    if journal is None:
        return None
    binding, _ = ClassroomJournal.objects.get_or_create(
        classroom=classroom,
        defaults={
            "journal": journal,
            "starts_on": classroom.start_date,
            "bound_by": actor,
        },
    )
    return binding


def reschedule(binding: ClassroomJournal, starts_on) -> ClassroomJournal:
    """Move the whole plan to a new anchor date.

    Only sessions that have NOT been delivered move: ``ClassroomLesson.scheduled_for`` is
    frozen at release time precisely so a reschedule cannot rewrite history.
    """
    binding.starts_on = starts_on
    binding.save(update_fields=["starts_on"])
    return binding


# ── the derived plan ───────────────────────────────────────────────────────────


def lesson_plan(classroom, *, actor=None, create_binding: bool = True) -> dict:
    """The classroom's lesson plan: journal sessions paired with real dates + state.

    Derived on read rather than materialized, so an admin adding, removing or reordering
    sessions in the journal flows straight through to every classroom teaching it.
    """
    from classes.lesson_schedule import lesson_starts

    binding = get_binding(classroom, actor=actor, create=create_binding)
    if binding is None:
        return {
            "bound": False,
            # Tell the UI *why* there is no plan, so it can give the admin an instruction
            # instead of an empty list.
            "reason": "no_level" if not classroom.level else "no_published_journal",
            "journal": None,
            "lessons": [],
        }

    sessions = list(
        binding.journal.lessons.order_by("lesson_number", "id")
        .select_related("classwork", "midterm_exam")
        .prefetch_related("assessments", "classwork__assessments")
    )
    starts = lesson_starts(classroom, len(sessions), anchor=binding.starts_on)
    delivered = {
        d.journal_lesson_id: d
        for d in ClassroomLesson.objects.filter(classroom=classroom).prefetch_related("grants")
    }

    lessons = []
    for session, planned_start in zip(sessions, starts):
        row = delivered.get(session.id)
        lessons.append(
            {
                "session": session,
                "delivery": row,
                # A delivered lesson keeps the date it actually happened on; an
                # undelivered one shows where it currently falls.
                "scheduled_for": (row.scheduled_for if row and row.scheduled_for else planned_start),
                "grants": list(row.grants.filter(revoked_at__isnull=True)) if row else [],
            }
        )
    return {
        "bound": True,
        "reason": "",
        "journal": binding.journal,
        "binding": binding,
        "lessons": lessons,
    }


def _delivery_for(classroom, session: JournalLesson, *, planned_start=None) -> ClassroomLesson:
    """Get or create the per-classroom row for one session."""
    row = ClassroomLesson.objects.filter(classroom=classroom, journal_lesson=session).first()
    if row is not None:
        return row
    if planned_start is None:
        from classes.lesson_schedule import lesson_starts

        binding = get_binding(classroom)
        anchor = binding.starts_on if binding else None
        starts = lesson_starts(classroom, session.lesson_number, anchor=anchor)
        planned_start = starts[session.lesson_number - 1] if starts else None
    row, _ = ClassroomLesson.objects.get_or_create(
        classroom=classroom,
        journal_lesson=session,
        defaults={"lesson_number": session.lesson_number, "scheduled_for": planned_start},
    )
    return row


def _dup_file(src_field):
    """A fresh ``ContentFile`` holding ``src_field``'s bytes, or None if it cannot be read.

    Deliberately a copy, not a FileField assignment: assigning one FileField to another
    stores the SAME storage path on both rows, so the journal template and every classroom
    that ever received it would share one file — and deleting any of them takes the file
    away from the rest. ``ContentFile`` forces a fresh write under the Assignment's own
    ``upload_to``.
    """
    from django.core.files.base import ContentFile

    try:
        src_field.open("rb")
        try:
            return ContentFile(src_field.read(), name=os.path.basename(src_field.name))
        finally:
            src_field.close()
    except Exception:
        # A missing file on disk must not sink the whole release — the rest of the
        # homework is still worth delivering.
        logger.exception("journal file copy failed for %s", getattr(src_field, "name", "?"))
        return None


def _copy_files(session: JournalLesson, assignment) -> None:
    """Copy the session's homework files onto the Assignment, primary + extras."""
    from classes.models import AssignmentExtraAttachment

    if session.attachment_file:
        copied = _dup_file(session.attachment_file)
        if copied is not None:
            assignment.attachment_file = copied
            assignment.save(update_fields=["attachment_file", "updated_at"])

    for extra in session.extra_attachments.all():
        if not extra.file:
            continue
        copied = _dup_file(extra.file)
        if copied is not None:
            AssignmentExtraAttachment.objects.create(assignment=assignment, file=copied)


def _copy_classwork_files(cw, assignment) -> None:
    """Copy the classwork block's files onto the carrier Assignment, primary + extras.

    Same copy-never-assign rule as :func:`_copy_files`; the journal template's file must
    not end up shared with every classroom that was ever taught the lesson.
    """
    from classes.models import AssignmentExtraAttachment

    if cw.new_topic_attachment_file:
        copied = _dup_file(cw.new_topic_attachment_file)
        if copied is not None:
            assignment.attachment_file = copied
            assignment.save(update_fields=["attachment_file", "updated_at"])

    for extra in cw.extra_attachments.all():
        if not extra.file:
            continue
        copied = _dup_file(extra.file)
        if copied is not None:
            AssignmentExtraAttachment.objects.create(assignment=assignment, file=copied)


# ── releasing homework ─────────────────────────────────────────────────────────


@transaction.atomic
def release_homework(
    classroom,
    session: JournalLesson,
    *,
    actor,
    allow_unapproved: bool = False,
    scheduled_for=None,
    automatic: bool = False,
    due_at=None,
) -> tuple[ClassroomLesson, bool, list[str]]:
    """Materialize a session's homework brief as a live ``classes.Assignment``.

    Idempotent: re-releasing a session whose assignment still exists is a no-op, so a
    double-press in front of a class cannot produce two homeworks.

    Returns ``(delivery, created, warnings)``. ``warnings`` names any content that could
    NOT be attached — never silently dropped, because the teacher would otherwise be told
    the homework went out while students see an empty one.

    ``scheduled_for`` pins the lesson's real start when a new delivery row is made (the
    automation knows it; the plan's weekday count does not see cancelled or moved days), and
    ``automatic`` marks a release nobody pressed — ``actor`` is then the class's teacher,
    whom the homework is from, while ``released_by`` stays empty. ``due_at`` overrides the
    weekday-rule deadline: the automation passes the group's next lesson actually held, so a
    cancelled day does not close the homework early. A teacher's press leaves it ``None``.
    """
    from assessments.domain.homework_versioning import attach_assessment_set
    from classes.lesson_schedule import next_lesson_start_after
    from classes.models import Assignment, grant_practice_test_library_access_for_assignment

    if session.is_midterm:
        raise DeliveryError("midterm_session", "A midterm session has no homework to release.")
    if session.homework_validation_reasons():
        raise DeliveryError(
            "incomplete",
            "Bu darsning uy vazifasi tayyor emas: "
            + "; ".join(session.homework_validation_reasons()),
        )

    _assert_sets_approved(
        [l.assessment_set_id for l in session.assessments.all()],
        allow_unapproved=allow_unapproved,
    )

    delivery = _delivery_for(classroom, session, planned_start=scheduled_for)
    # Lock before the released? check: an unlocked read-then-write let a double-press
    # create two Assignments for one lesson, and there is no DB constraint behind it.
    delivery = ClassroomLesson.objects.select_for_update().get(pk=delivery.pk)
    if delivery.assignment_id and delivery.homework_released_at:
        return delivery, False, []

    assignment = Assignment.objects.create(
        classroom=classroom,
        created_by=actor,
        title=session.title or f"Lesson {session.lesson_number}",
        instructions=session.instructions,
        external_url=session.external_url,
        external_urls=list(session.external_urls or []),
        external_url_labels=labels_for(session.external_urls, session.external_url_labels),
        video_url=session.video_url,
        # Alias the same R2 object key (a 2GB video is never re-copied). Safe: Django never
        # auto-deletes storage files, so the shared key stays valid for both rows.
        video_file=(session.video_file.name or None) if session.video_file else None,
        allow_file_upload=session.allow_file_upload,
        practice_scope=session.practice_scope,
        practice_test_ids=session.practice_test_ids or None,
        practice_test_pack_ids=session.practice_test_pack_ids or None,
        category=session.category,
        max_score=session.max_score,
        status=Assignment.STATUS_PUBLISHED,
        # No manual deadline anywhere in this system: homework set in lesson N is due at
        # the START of lesson N+1. Measured from THIS lesson's own date, not from "now" —
        # releasing lesson 5 a week late must not shorten its deadline to the next lesson
        # after today. None (unschedulable classroom) = never closes.
        due_at=due_at or next_lesson_start_after(classroom, after=delivery.scheduled_for),
    )

    # Files: COPY, never assign the template's FileField across. Assigning stores the same
    # storage path on both rows, so the Assignment and the journal template would share one
    # file and deleting either could pull it from under the other. The session's extra
    # attachments have to come across too — only the first used to.
    _copy_files(session, assignment)

    # Pastpapers attached to the brief: the assignment's own library grant opens them.
    try:
        grant_practice_test_library_access_for_assignment(assignment)
    except Exception:
        logger.exception(
            "grant_practice_test_library_access_for_assignment failed for assignment %s",
            assignment.pk,
        )

    # uniq_assessment_hw_classroom_set allows a set to reach a classroom only ONCE, ever.
    # A set this class already has (from an earlier session, or opened as classwork) can
    # therefore not be bound to this new Assignment — it stays on the old one. Silently
    # ignoring that produced a homework with no content while still reporting success, so
    # the caller is told which sets did not make it.
    skipped: list[str] = []
    for link in session.assessments.all():
        homework, created = attach_assessment_set(
            classroom=classroom,
            assignment=assignment,
            set_id=link.assessment_set_id,
            actor=actor,
        )
        if homework is None:
            skipped.append(f"set #{link.assessment_set_id} no longer exists")
        elif not created:
            skipped.append(
                f"{homework.assessment_set.title} was already given to this class"
            )

    # Vocabulary bank sets on the brief → VocabHomework on the released assignment. Vocab
    # uses its own gate (not the access engine); the student sees it on the Vocabulary
    # page's Homework tab, grouped by this assignment.
    for set_id in (session.vocabulary_set_ids or []):
        if not _attach_vocab_set(classroom, assignment, set_id, actor):
            skipped.append(f"vocabulary set #{set_id} no longer exists")

    delivery.assignment = assignment
    delivery.homework_released_at = timezone.now()
    delivery.released_by = None if automatic else actor
    delivery.released_automatically = automatic
    if delivery.scheduled_for is None:
        delivery.scheduled_for = timezone.now()
    delivery.save(
        update_fields=[
            "assignment",
            "homework_released_at",
            "released_by",
            "released_automatically",
            "scheduled_for",
            "updated_at",
        ]
    )

    # Releasing a session's brief IS the moment the class is given this homework, so it has
    # to announce itself exactly as the two teacher-facing assign paths do. It did not:
    # journal-released homework appeared in the feed and nobody was ever told, which for a
    # student who does not open the app that evening means the homework does not exist.
    #
    # Runs LAST, after every content attachment, so nothing is announced before it is
    # attached — and best-effort, because a homework that reached the class is released
    # whether or not the bell rang. notify_homework_assigned claims `notified_at`, so a
    # re-release (already guarded above) could not double-announce even if it got here.
    _announce_assignment(assignment)

    return delivery, True, skipped


def _announce_assignment(assignment) -> None:
    """Ring the bell / mail the class for a homework this module just created.

    Every journal-created Assignment funnels through here so there is one import and one
    failure policy rather than two. Imported locally: ``classes.mail_homework`` reaches
    back into ``classes.models``, and journals is loaded on the classes side of that edge.
    """
    from classes.mail_homework import notify_homework_assigned

    try:
        notify_homework_assigned(assignment)
    except Exception:  # pragma: no cover - defensive; delivery already succeeded
        logger.exception(
            "homework notify failed for journal-released assignment %s",
            getattr(assignment, "pk", None),
        )


# ── in-class grants ────────────────────────────────────────────────────────────


def _classwork_assignment(delivery: ClassroomLesson, session: JournalLesson, *, actor):
    """The lesson's in-class Assignment, created on first grant or on an explicit hand-out.

    ``HomeworkAssignment`` requires an ``Assignment``, so an assessment opened in class
    still needs one. It is categorised CLASSWORK (which routes it to the Academic ranking
    rather than SAT, per the Assignment category contract) and carries no ``due_at`` — it
    is done in the room, not by a deadline. One per lesson, so opening three items does
    not litter the Assignments tab with three entries.

    The whole authored new-topic block is copied across, not just the instructions.
    Classwork is student-visible now, and a carrier holding one text field showed the
    class a page with none of the material the lesson was actually built from.
    """
    from classes.models import Assignment

    if delivery.classwork_assignment_id:
        return delivery.classwork_assignment

    cw = getattr(session, "classwork", None)

    def _authored(name, default=""):
        # A session can have no classwork block at all (a plan that only ever released
        # homework), and the grant path still has to be able to mint a carrier for it.
        return (getattr(cw, name, default) if cw is not None else default) or default

    video_file = _authored("new_topic_video_file", None)
    assignment = Assignment.objects.create(
        classroom=delivery.classroom,
        created_by=actor,
        # The authored topic name is what a student recognises on their list; the lesson
        # label is only a fallback for a plan that never named its new topic.
        title=_authored("new_topic_title").strip() or f"Lesson {session.lesson_number} — classwork",
        instructions=_authored("new_topic_instructions"),
        external_url=_authored("new_topic_external_url"),
        external_urls=list(_authored("new_topic_external_urls", [])),
        external_url_labels=labels_for(
            _authored("new_topic_external_urls", []),
            _authored("new_topic_external_url_labels", []),
        ),
        video_url=_authored("new_topic_video_url"),
        # Alias the same R2 object key rather than re-copying a 2GB video — the same
        # trade release_homework makes, and safe for the same reason: Django never
        # auto-deletes storage files, so the shared key stays valid for both rows.
        video_file=(video_file.name or None) if video_file else None,
        category=Assignment.CATEGORY_CLASSWORK,
        status=Assignment.STATUS_PUBLISHED,
        # Load-bearing, never "not set yet": a due_at silently enrols this carrier in
        # settle_due_homework and switches automatic homework scoring back on. Classwork
        # is paid by a teacher's hand only.
        due_at=None,
        # Everything student-facing sorts and labels by Coalesce(published_at, created_at).
        # Left null the carrier still appeared, but "when was this given" quietly meant
        # "when was the row made" — which for a carrier minted by an earlier grant is a
        # different moment from the one it became visible.
        published_at=timezone.now(),
    )
    # Files: COPY, never assign the template's FileField across (see _dup_file).
    if cw is not None:
        _copy_classwork_files(cw, assignment)
    delivery.classwork_assignment = assignment
    delivery.save(update_fields=["classwork_assignment", "updated_at"])

    # The carrier is student-visible the moment it exists, so announce it — once, here, on
    # the create branch. The early return above hands back an existing carrier untouched,
    # so opening a second item in the same lesson adds nothing to the class's bell; and
    # `notified_at` backs that up even if a future caller reaches this line twice.
    _announce_assignment(assignment)
    return assignment


@transaction.atomic
def assign_classwork(classroom, session: JournalLesson, *, actor):
    """Hand this lesson's classwork to the class as a student-visible Assignment.

    The teacher's explicit "give this out" action. Until now the carrier only ever
    appeared as a side effect of granting an individual item, so a lesson whose classwork
    is a written brief — no assessment, no pastpaper, no vocabulary — reached the students
    not at all.

    Idempotent; returns ``(assignment, created)``. Deliberately does NOT require
    ``classwork_ready``: the grant path has never enforced it either, and refusing to hand
    out a plan mid-lesson over a missing title would strand a teacher in front of a class.
    The panel already surfaces ``validation`` so the gap is visible rather than fatal.
    """
    if session.is_midterm:
        raise DeliveryError("midterm_session", "A midterm session has no classwork to give out.")
    if getattr(session, "classwork", None) is None:
        raise DeliveryError("no_classwork", "This session has no classwork plan to give out.")

    delivery = _delivery_for(classroom, session)
    # Same lock as grant_resource: an unlocked read-then-write let a double-press create
    # two carriers for one lesson, and no DB constraint stands behind that field.
    delivery = ClassroomLesson.objects.select_for_update().get(pk=delivery.pk)
    if delivery.classwork_assignment_id:
        return delivery.classwork_assignment, False
    return _classwork_assignment(delivery, session, actor=actor), True


def classwork_assignment_for(classroom, session: JournalLesson):
    """The lesson's classwork carrier if it has been handed out, else None. Never creates."""
    delivery = ClassroomLesson.objects.filter(
        classroom=classroom, journal_lesson=session
    ).select_related("classwork_assignment").first()
    return delivery.classwork_assignment if delivery else None


# ── classwork points ───────────────────────────────────────────────────────────
#
# Classwork is paid ONLY by a teacher's hand. Nothing in the automatic homework path may
# ever settle a CLASSWORK carrier: it has no deadline, so a percentage-of-the-bundle rule
# has no moment to be true at, and in-class work is judged in the room.


def award_classwork(assignment, student, *, points: int, actor, note: str = ""):
    """Pay one student for one lesson's classwork. Returns the award, or None if it failed.

    One award per (carrier, student) and deliberately not per item — the carrier is a
    single Assignment per lesson shared by every granted item, so there is no per-item row
    to key on. A teacher paying the same lesson twice therefore CORRECTS the amount in
    place instead of stacking a second earning.

    Never raises: ``services.award`` swallows and logs by design (a points failure must not
    take a teacher's action down with it), which is why the return value is the only signal
    a caller gets.
    """
    from rewards import constants as reward_constants
    from rewards.services import award

    return award(
        student,
        reward_constants.EVENT_CLASSWORK_MANUAL,
        idempotency_key=reward_constants.classwork_key(assignment.id, student.id),
        classroom=assignment.classroom,
        # Names the source MODEL, not the purpose — the carrier is a classes.Assignment,
        # exactly like the homework path's source. `event` is what tells the two apart.
        source_type="assignment",
        source_id=assignment.id,
        # Explicit on EVERY call, including a correction. ``award`` prices an earning ONCE
        # and reuses the stored value whenever `points` is None, so a teacher revising 3 up
        # to 5 would be silently ignored if this were ever left to the rule.
        points=int(points),
        actor=actor,
        note=note,
        reason="classwork awarded by a teacher",
    )


def withdraw_classwork(assignment, student, *, actor, reason: str = ""):
    """Take one student's classwork award back entirely. Returns the row, or None if there
    never was one.

    **This is not "award 0", and the difference is the XP.** CLASSWORK_MANUAL is the one
    event whose amount a human types by hand, so it is the one most likely to be typed
    wrong, and the two ways it can be wrong are different facts (OVERHAUL §6):

    * *a smaller fact* — the lesson was worth 5, not 50. That is :func:`award_classwork`
      with the lower number, and ``award``'s ``max(previous_xp, …)`` deliberately leaves the
      XP standing: XP is never taken away for doing worse.
    * *a withdrawn fact* — the teacher paid the wrong student, or paid the same lesson
      twice, or fat-fingered an amount that never should have existed. That reaches here,
      and ``services.revoke`` zeroes points **and** XP, because a fact that never happened
      cannot be evidence of anything.

    Correcting downwards is therefore NOT a way to undo a mis-click: ``award(points=0)``
    hits that same ``max()`` and leaves the mis-awarded XP on the board permanently. This is
    the only path that clears it.

    Never raises — ``services.revoke`` swallows and logs by design, exactly like ``award``.
    The RETURNED ROW is the only trustworthy signal: a swallowed write failure and an
    already-withdrawn award both come back from ``revoke`` as the same ``False``, so a caller
    must check the row really is zeroed rather than trust a boolean.
    """
    from rewards import constants as reward_constants
    from rewards.models import PointAward
    from rewards.services import revoke

    key = reward_constants.classwork_key(assignment.id, student.id)
    existing = PointAward.objects.filter(idempotency_key=key).first()
    if existing is None:
        # Nothing to take back, and deliberately not "award 0" instead: a zero row reads in
        # the ledger and on the student's page as "a teacher marked this lesson", which is
        # the very claim a withdrawal exists to retract.
        return None
    revoke(
        key,
        # The audit row is the only place a withdrawal's "why" survives. `revoke` does not
        # touch PointAward.note, and overwriting it here would destroy the record of what
        # the award was originally given for.
        reason=(
            f"classwork withdrawn by a teacher: {reason}"
            if reason
            else "classwork withdrawn by a teacher"
        )[:240],
        actor=actor,
    )
    existing.refresh_from_db()
    return existing


def classwork_awards(assignment) -> dict[int, dict]:
    """``{student_id: {points, xp, awarded_at, note}}`` already granted for one carrier.

    The panel has to show what each student has, or a teacher re-awarding a lesson is
    typing blind into a field that overwrites the previous figure.
    """
    from rewards.constants import EVENT_CLASSWORK_MANUAL
    from rewards.models import PointAward

    rows = PointAward.objects.filter(
        event=EVENT_CLASSWORK_MANUAL, source_type="assignment", source_id=assignment.id
    ).values("student_id", "points", "xp", "awarded_at", "note")
    return {
        row["student_id"]: {
            "points": int(row["points"]),
            "xp": int(row["xp"]),
            "awarded_at": row["awarded_at"],
            "note": row["note"],
        }
        for row in rows
    }


def plan_items(session: JournalLesson) -> set[tuple[str, str, int]]:
    """Every ``(block, resource_type, resource_id)`` this session actually declares.

    The grant endpoint is "open THIS item of the plan", so it must be checked against the
    plan. Without it any assessment set or pastpaper id could be handed to the class,
    which would sidestep both the level/subject scoping journal authoring enforces and
    the approval gate on the ordinary assign path.

    Keyed by block as well as resource, because the same item may legitimately sit in both
    the new-topic and exercises blocks and they are granted (and withdrawn) separately.
    """
    from access.resources import RT_ASSESSMENT_SET, RT_PRACTICE_TEST, RT_PRACTICE_TEST_PACK

    out: set[tuple[str, str, int]] = set()
    cw = getattr(session, "classwork", None)
    if cw is None:
        return out
    for link in cw.assessments.all():
        out.add((link.block, RT_ASSESSMENT_SET, link.assessment_set_id))
    blocks = (
        (ClassroomLessonGrant.BLOCK_NEW_TOPIC, cw.new_topic_practice_test_ids, cw.new_topic_practice_test_pack_ids),
        (ClassroomLessonGrant.BLOCK_EXERCISES, cw.exercise_practice_test_ids, cw.exercise_practice_test_pack_ids),
    )
    for block, test_ids, pack_ids in blocks:
        for pid in test_ids or []:
            out.add((block, RT_PRACTICE_TEST, int(pid)))
        for pid in pack_ids or []:
            out.add((block, RT_PRACTICE_TEST_PACK, int(pid)))
    for block, vocab_ids in (
        (ClassroomLessonGrant.BLOCK_NEW_TOPIC, cw.new_topic_vocabulary_set_ids),
        (ClassroomLessonGrant.BLOCK_EXERCISES, cw.exercise_vocabulary_set_ids),
    ):
        for vid in vocab_ids or []:
            out.add((block, RT_VOCABULARY_SET, int(vid)))
    return out


def _assert_sets_approved(set_ids, *, allow_unapproved: bool) -> None:
    """Refuse content that has not passed review, unless the teacher confirms.

    Journal delivery reaches students by exactly the same route as the ordinary assign
    path, so it gets the same gate: ``assessments.views_assign`` and
    ``AssignmentViewSet.create`` both reject a set whose ``review_status`` is not APPROVED
    unless ``allow_unapproved`` is passed. Without this, an admin attaching a draft set to
    a journal put unreviewed questions in front of a class.
    """
    from assessments.models import AssessmentSet

    if allow_unapproved:
        return
    ids = [i for i in set_ids if i]
    if not ids:
        return
    bad = list(
        AssessmentSet.objects.filter(pk__in=ids)
        .exclude(review_status=AssessmentSet.STATUS_APPROVED)
        .values_list("title", flat=True)
    )
    if bad:
        raise DeliveryError(
            "assessment_not_approved",
            "Not approved yet: " + "; ".join(bad),
        )


def _assert_resource_exists(resource_type: str, resource_id: int) -> None:
    """Raise a DeliveryError if the granted resource is gone.

    A journal plan stores bare ids, so content deleted after authoring leaves a dangling
    entry. Without this the grant path raised ValidationError/IntegrityError out of the
    access engine — a 500 that also confirmed whether an id existed.
    """
    from access.resources import RT_ASSESSMENT_SET, RT_PRACTICE_TEST, RT_PRACTICE_TEST_PACK
    from assessments.models import AssessmentSet
    from exams.models import PracticeTest, PracticeTestPack
    from vocabulary.models import VocabSet

    model = {
        RT_ASSESSMENT_SET: AssessmentSet,
        RT_PRACTICE_TEST: PracticeTest,
        RT_PRACTICE_TEST_PACK: PracticeTestPack,
        RT_VOCABULARY_SET: VocabSet,
    }.get(resource_type)
    if model is None:
        return
    if not model.objects.filter(pk=resource_id).exists():
        raise DeliveryError(
            "not_found",
            "That item is no longer available — an admin may have deleted it from the plan.",
        )


def _pack_scope(practice_scope: str | None) -> str | None:
    """Translate ``Assignment.practice_scope`` into the vocabulary pack expansion uses.

    Two different vocabularies meet here: ``practice_scope`` is BOTH/ENGLISH/MATH, while
    ``access.resources.expand_subject_targets`` keys on ``{"math", "reading"}`` and treats
    anything else as "all sections". MATH survived that mismatch by accident (it
    lowercases to a key that exists); ENGLISH did not, so opening an English pack in class
    handed the students its Math sections too.
    """
    return {"ENGLISH": "reading", "MATH": "math"}.get(
        str(practice_scope or "").strip().upper()
    )


# Vocabulary is not an access-engine resource type — it has its own gate (VocabHomework).
# journals still records its in-class grants under this bare resource_type string so the
# panel can show "Given" and stay idempotent, exactly like the engine-backed types.
RT_VOCABULARY_SET = "vocabulary_set"


def _attach_vocab_set(classroom, assignment, set_id, actor) -> bool:
    """Give ``assignment`` a vocabulary bank set (idempotent). False if the set is gone."""
    from vocabulary.models import VocabHomework, VocabSet

    vset = VocabSet.objects.filter(pk=set_id, owner__isnull=True).first()
    if vset is None:
        return False
    try:
        with transaction.atomic():
            VocabHomework.objects.create(
                classroom=classroom, assignment=assignment, vocab_set=vset, assigned_by=actor
            )
    except IntegrityError:
        pass  # uniq_vocab_hw_assignment_set — already attached
    return True


def _student_members(classroom):
    from classes.models import ClassroomMembership

    return [
        m.user
        for m in classroom.memberships.select_related("user")
        .filter(role=ClassroomMembership.ROLE_STUDENT)
        .exclude(status=ClassroomMembership.STATUS_REMOVED)
    ]


@transaction.atomic
def grant_resource(
    classroom, session: JournalLesson, *, block: str, resource_type: str, resource_id: int,
    actor, allow_unapproved: bool = False,
) -> tuple[ClassroomLessonGrant, bool]:
    """Open one item of a lesson plan to the class, right now.

    Returns ``(grant, created)``; ``created is False`` means it was already open, which
    the panel shows as "Given" rather than an error.
    """
    from access.resources import RT_ASSESSMENT_SET, RT_PRACTICE_TEST, RT_PRACTICE_TEST_PACK

    if resource_type not in (
        RT_ASSESSMENT_SET, RT_PRACTICE_TEST, RT_PRACTICE_TEST_PACK, RT_VOCABULARY_SET,
    ):
        raise DeliveryError("bad_resource_type", f"Cannot grant '{resource_type}' from a lesson.")
    # The item must be one the session actually declares — see plan_items().
    if (block, resource_type, int(resource_id)) not in plan_items(session):
        raise DeliveryError(
            "not_in_plan", "That item is not part of this lesson's plan."
        )

    delivery = _delivery_for(classroom, session)
    # The resource can have been deleted after the journal was authored (the plan stores
    # bare ids). Check before granting so a stale plan entry is a clean 400 rather than
    # an IntegrityError or a grant of something that no longer exists.
    _assert_resource_exists(resource_type, resource_id)
    if resource_type == RT_ASSESSMENT_SET:
        _assert_sets_approved([resource_id], allow_unapproved=allow_unapproved)

    # Lock the delivery row: two teachers (or a double-press) racing an unlocked
    # read-then-write both saw "not granted" and both inserted, turning the partial unique
    # constraint into a 500 instead of a no-op.
    delivery = ClassroomLesson.objects.select_for_update().get(pk=delivery.pk)
    existing = ClassroomLessonGrant.objects.filter(
        classroom_lesson=delivery,
        block=block,
        resource_type=resource_type,
        resource_id=resource_id,
        revoked_at__isnull=True,
    ).first()
    if existing is not None:
        return existing, False

    if resource_type == RT_ASSESSMENT_SET:
        from assessments.domain.homework_versioning import attach_assessment_set

        homework, _created = attach_assessment_set(
            classroom=classroom,
            assignment=_classwork_assignment(delivery, session, actor=actor),
            set_id=resource_id,
            actor=actor,
        )
        if homework is None:
            raise DeliveryError("not_found", "That assessment set no longer exists.")
    elif resource_type == RT_VOCABULARY_SET:
        # Vocab in-class access = a VocabHomework on the lesson's classwork carrier
        # assignment (its own gate; surfaces on the student's Vocabulary → Homework tab).
        if not _attach_vocab_set(
            classroom, _classwork_assignment(delivery, session, actor=actor), resource_id, actor
        ):
            raise DeliveryError("not_found", "That vocabulary set no longer exists.")
    else:
        from access.engine.assignment_service import AssignmentService
        from access.models import ResourceAccessGrant
        from access.resources import expand_subject_targets

        students = _student_members(classroom)
        if not students:
            raise DeliveryError("no_students", "This class has no enrolled students yet.")

        # A PACK is not itself readable by a student: the gate is PracticeTest.assigned_users
        # on the pack's individual SECTIONS. Granting the pack id alone wrote a row nothing
        # reads, so the button reported success and the class got nothing. Expand first —
        # for a plain practice_test this returns the test unchanged.
        targets = expand_subject_targets(
            resource_type, resource_id, _pack_scope(session.practice_scope)
        )
        if not targets:
            raise DeliveryError(
                "empty_pack", "That pack has no sections for this class's subject."
            )
        # verify=True re-reads the live gate after writing and rolls back if any student
        # still can't see it — a button pressed in front of a class must fail loudly
        # rather than silently grant nothing.
        AssignmentService.bulk_assign_targets(
            students,
            targets,
            actor=actor,
            source=ResourceAccessGrant.SOURCE_CLASSROOM,
            classroom=classroom,
            note="journal lesson grant",
            verify=True,
        )

    grant = ClassroomLessonGrant.objects.create(
        classroom_lesson=delivery,
        block=block,
        resource_type=resource_type,
        resource_id=resource_id,
        granted_by=actor,
    )
    return grant, True


@transaction.atomic
def grant_midterm(classroom, session: JournalLesson, *, actor) -> tuple[ClassroomLesson, bool]:
    """Give the class access to a MIDTERM session's exam and open its access window.

    Access alone does NOT let a student start: ``midterms.access.can_start_midterm``
    refuses with ``midterm_no_code`` until the teacher generates the 6-digit start code
    (the existing ``midterms-v2/<id>/start-code/`` endpoint). The panel therefore shows
    this as two steps.
    """
    from datetime import timedelta

    from access.engine.assignment_service import AssignmentService
    from access.models import ResourceAccessGrant
    from access.resources import RT_MIDTERM_V2
    from classes.models_schedule import MidtermSchedule

    if not session.is_midterm or session.midterm_exam_id is None:
        raise DeliveryError("not_midterm", "This session has no midterm to grant.")

    delivery = _delivery_for(classroom, session)
    if delivery.midterm_schedule_id:
        return delivery, False

    # Grant per-student rather than via assign_resource_to_classroom: that helper's own
    # student list does not exclude REMOVED memberships, so a removed student would be
    # handed the exam. _student_members() is the roster that respects removal.
    students = _student_members(classroom)
    if not students:
        raise DeliveryError("no_students", "This class has no enrolled students yet.")
    AssignmentService.bulk_assign_resource(
        students,
        RT_MIDTERM_V2,
        session.midterm_exam_id,
        actor=actor,
        source=ResourceAccessGrant.SOURCE_CLASSROOM,
        classroom=classroom,
        note="journal midterm session",
    )

    # The admin authored "the class gets access N days before the session"; honour that as
    # the window start. The schedule owns the window — deliberately NOT grant.expires_at,
    # which would strip access from a student mid-attempt.
    starts_at = None
    if delivery.scheduled_for:
        starts_at = delivery.scheduled_for - timedelta(
            days=session.midterm_access_days_before or 0
        )
    # The one path allowed to create a schedule without a start time. Every teacher-facing
    # path (assign / panel PATCH / start-code) now rejects that, because a NULL starts_at is
    # a midterm open to the whole class; here the window is derived from the lesson, and a
    # journal session with no scheduled date has nothing to derive it from. The lesson grant
    # itself is what gates entry, so the class is not exposed by the missing start — and no
    # class email goes out from here either: this grant follows the lesson, not a dialog.
    schedule, created_schedule = MidtermSchedule.objects.get_or_create(
        classroom=classroom,
        midterm_id=session.midterm_exam_id,
        defaults={"starts_at": starts_at, "created_by": actor},
    )
    # get_or_create ignores `defaults` on an existing row, so a schedule created elsewhere
    # (e.g. assigned from the Midterms tab) silently discarded the authored window. Only
    # fill a start that is genuinely unset — never overwrite a window a teacher chose.
    if not created_schedule and schedule.starts_at is None and starts_at is not None:
        schedule.starts_at = starts_at
        schedule.save(update_fields=["starts_at", "updated_at"])
    delivery.midterm_schedule = schedule
    delivery.save(update_fields=["midterm_schedule", "updated_at"])
    return delivery, True


@transaction.atomic
def revoke_grant(grant: ClassroomLessonGrant, *, actor=None) -> ClassroomLessonGrant:
    """Mark an in-class grant withdrawn.

    Only the RECORD is withdrawn: the underlying access stays, because a student may be
    mid-attempt and this button exists to tidy the panel, not to yank work away. Revoking
    frees the partial unique constraint so the item can be given again.
    """
    grant.revoked_at = timezone.now()
    grant.save(update_fields=["revoked_at"])
    return grant
