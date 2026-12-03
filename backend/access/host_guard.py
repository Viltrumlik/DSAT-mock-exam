from __future__ import annotations

"""
Host / subdomain routing is **defense in depth** (UX separation and coarse abuse reduction).

Authorization MUST NOT depend on this module: every API view still enforces role, platform
``subject``, and ``UserAccess`` via ``access.services.authorize`` and related checks.
"""

import re
from dataclasses import dataclass

from django.http import JsonResponse

from access import constants as acc_const
from exams.metrics import incr as exams_metric_incr

#: What a public learner (role public_student) may reach. Everything else under /api/ is the learning
#: center's and answers 403 {"code": "centre_only"}. An ALLOWLIST on purpose: many student endpoints
#: check no role at all and DRF's default lets any signed-in user in, so this — not the role — is what
#: keeps a new app closed to public learners until somebody adds it here
#: (users/tests/test_public_student_surfaces.py pins the list).
PUBLIC_STUDENT_API_PREFIXES = (
    "/api/auth/",
    "/api/users/me/",
    "/api/users/exam-dates/",
    "/api/users/register/",
    "/api/users/google/",
    "/api/users/telegram/",
    "/api/mocks/",
    "/api/events/",
    "/api/notifications/",
    "/api/realtime/",
    "/api/annotations/",  # the exam runner's highlighter: the learner's own rows only
    "/api/question-reports/",  # "report an error" in the mock runner
    "/api/lcup/me/finance/",  # a leaver frozen for debt still sees what they owe
    "/api/health/",
    "/api/schema/",
    "/api/csp-report/",
)
#: Inside an allowed app, the parts that still belong to the learning center.
PUBLIC_STUDENT_DENIED_PREFIXES = ("/api/mocks/sessions/",)


#: Read-only exceptions: a public learner who used to study at the centre still opens their OWN
#: finished results — practice tests and past papers (owner decision 2026-10-14, B4 = A).
#: GET/HEAD only; the view scopes the rows to completed attempts of the requester.
#: ASCII digits and ``\Z``, never ``\d`` and ``$``: ``$`` also matches before a trailing newline, and
#: ``\d`` matches any Unicode digit (which ``int()`` reads, so the router would resolve ``\u0665`` as 5).
PUBLIC_STUDENT_READONLY_PATTERNS = (
    re.compile(r"^/api/exams/attempts/\Z"),
    re.compile(r"^/api/exams/attempts/[0-9]+/\Z"),
    re.compile(r"^/api/exams/attempts/[0-9]+/(review|results)/\Z"),
)


def public_student_may(path: str, method: str = "GET") -> bool:
    """May a public learner reach this path? Non-API paths are not this guard's business."""
    if not path.startswith("/api/"):
        return True
    if path.startswith(PUBLIC_STUDENT_DENIED_PREFIXES):
        return False
    if path.startswith(PUBLIC_STUDENT_API_PREFIXES):
        return True
    return method in ("GET", "HEAD") and any(p.match(path) for p in PUBLIC_STUDENT_READONLY_PATTERNS)


@dataclass(frozen=True)
class HostGuardConfig:
    admin_prefix: str = "admin."
    questions_prefix: str = "questions."
    teacher_prefix: str = "teacher."


def _host_kind(host: str, cfg: HostGuardConfig) -> str:
    """
    Detect console from Host label.

    ``questions.mastersat.uz`` and ``www.questions.mastersat.uz`` (and ``api.questions.…``)
    must all resolve to ``questions``. A plain ``startswith("questions.")`` misses
    ``www.questions.…``, which kept ``lms_console=main`` and mislabeled the console in middleware.
    """
    h = (host or "").split(":")[0].lower()
    labels = [p for p in h.split(".") if p]
    if not labels:
        return "main"
    if labels[0] == "admin" or h.startswith(cfg.admin_prefix):
        return "admin"
    if labels[0] == "questions" or h.startswith(cfg.questions_prefix):
        return "questions"
    if len(labels) >= 2 and labels[1] == "questions":
        return "questions"
    if labels[0] == "teacher" or h.startswith(cfg.teacher_prefix):
        return "teacher"
    return "main"


class SubdomainAPIGuardMiddleware:
    """
    Enforce coarse separation of consoles by subdomain:
    - admin.<domain>: users + bulk assign; LMS exam authoring SPA (pastpapers, mocks,
      questions CRUD via ``/api/exams/admin/…`` — same-origin as apex; enforced in DRF)
    - questions.<domain>: preferred authoring subdomain; full ``/api/exams/admin/*`` + assessments admin
    - teacher.<domain>: teacher workspace APIs (classes + exams data); teacher + super_admin only
    - main domain: student portal APIs; exams authoring requires DRF roles
      (``/api/exams/admin/*`` is not HTTP-blocked here for same-origin SPAs).
    """

    def __init__(self, get_response):
        self.get_response = get_response
        self.cfg = HostGuardConfig()

    def __call__(self, request):
        path = request.path or ""
        host = request.get_host()
        kind = _host_kind(host, self.cfg)
        method = (request.method or "GET").upper()
        # Make console kind available to downstream handlers (views/serializers/etc).
        setattr(request, "lms_console", kind)

        # Non-API paths are unaffected.
        if not path.startswith("/api/"):
            return self.get_response(request)

        # Auth endpoints always allowed.
        if path.startswith("/api/auth/"):
            return self.get_response(request)

        # Social sign-in is auth bootstrap too, and it lives under /api/users/ rather than
        # /api/auth/ purely by URL history. Without this it was reachable on the main site and
        # nowhere else, so a teacher or support teacher could not use Google to sign in to the
        # Teacher Portal AT ALL — the guard refused before the view ran — while the same button
        # on the student site let them in and left them there. Which console a person may land
        # on is a decision for the sign-in view (`users.views._console_refusal_for`), where the
        # account is known; the guard's job is to let the request reach it.
        #
        # These endpoints are unauthenticated by design and verify a signed third-party token
        # themselves, so allowing them here widens no authorization surface.
        if path.startswith("/api/users/google/") or path.startswith("/api/users/telegram/"):
            return self.get_response(request)

        # Health + schema endpoints must always be reachable (for load balancers and deploy checks).
        if path.startswith("/api/health/"):
            return self.get_response(request)
        if path.startswith("/api/schema/"):
            return self.get_response(request)

        if path.startswith("/api/csp-report/"):
            return self.get_response(request)

        # Assessment homework POST is allowed on the assignment consoles only:
        # admin (legacy ops) and teacher (teacher portal owns classroom assignment).
        # Never on questions.* or the apex/main API host.
        if path.startswith("/api/assessments/homework/assign/") and method == "POST" and kind not in ("admin", "teacher"):
            exams_metric_incr("forbidden_admin_route_total")
            return JsonResponse(
                {"detail": "Assessment homework assignment is available on the admin or teacher console only."},
                status=403,
            )

        # Ops: Alertmanager webhook (infrastructure).
        if path.startswith("/api/ops/alertmanager/"):
            return self.get_response(request)

        # Question error reports: the inbound Telegram webhook is unauthenticated (no
        # cookie/role) and the student POST can originate from any console the runner
        # renders on. Allow the whole namespace before the role gate; the create view
        # still enforces IsAuthenticatedAndNotFrozen and the webhook checks its secret.
        if path.startswith("/api/question-reports/"):
            return self.get_response(request)

        # The test copy's browser clock (every page of every console loads it) and its one-time "Sign in as" links
        # (opened on the student, teacher or admin host, before anyone is signed in there). Both answer 404 anywhere
        # but the copy (staging.guard.toolbox_on); the link's view refuses the wrong console itself.
        if path == "/api/staging/clock.js" or path.startswith("/api/staging/sign-in/"):
            return self.get_response(request)

        # Role-level gate (before endpoint allowlists).
        # - testers (test_admin) may use admin console for users/bulk-assign
        # - testers MAY use questions console subdomain
        u = getattr(request, "user", None)
        role = (
            str(getattr(u, "role", "") or "").strip().lower()
            if u and getattr(u, "is_authenticated", False)
            else ""
        )
        if role == acc_const.ROLE_PUBLIC_STUDENT and not public_student_may(path, method):
            exams_metric_incr("forbidden_admin_route_total")
            return JsonResponse(
                {"detail": "This is available to learning center students only.", "code": "centre_only"},
                status=403,
            )
        if kind == "admin" and role in acc_const.LEARNER_ROLES:
            exams_metric_incr("forbidden_admin_route_total")
            return JsonResponse(
                {"detail": "You cannot access admin console."}, status=403
            )
        # Teachers and support teachers work in the Teacher Portal, never the admin panel (owner,
        # 2026-11-12). /api/users/me/ stays open so the console can see who they are and send them there;
        # sign-in on this host refuses them too (users.views._console_refusal_for).
        if (
            kind == "admin"
            and role in acc_const.SUBJECT_SCOPED_STAFF_ROLES
            and not getattr(u, "is_superuser", False)
            and path != "/api/users/me/"
        ):
            exams_metric_incr("forbidden_admin_route_total")
            return JsonResponse(
                {"detail": "The admin panel is for the desk. Your classes are in the Teacher Portal.", "code": "teacher_portal"},
                status=403,
            )
        if kind == "questions" and role in acc_const.LEARNER_ROLES:
            exams_metric_incr("forbidden_admin_route_total")
            return JsonResponse(
                {"detail": "Students cannot access questions console."}, status=403
            )

        # Admin subdomain: bulk assign + users + read-only exam lists.
        if kind == "admin":
            if path.startswith("/api/users/"):
                return self.get_response(request)
            if path.startswith("/api/access/"):
                return self.get_response(request)
            if path.startswith("/api/classes/"):
                return self.get_response(request)
            if path.startswith("/api/exams/bulk_assign"):
                return self.get_response(request)
            if path.startswith("/api/exams/bulk_assign/"):
                return self.get_response(request)
            if path.startswith("/api/exams/assignments/"):
                return self.get_response(request)
            # Hosted admin SPA performs full exam authoring (pastpaper packs, mock shells, tests/modules/questions).
            # Same policy as apex domain: do not deny by host; rely on ``CanManageQuestions`` etc.
            if path.startswith("/api/exams/admin/"):
                return self.get_response(request)
            # Separated midterm + full-mock authoring (new builder backends).
            if path.startswith("/api/midterms/") or path.startswith("/api/mocks/"):
                return self.get_response(request)
            # Journal management (course homework plans) is an admin-console module.
            if path.startswith("/api/journals/"):
                return self.get_response(request)
            # Reward points: the ops console reads balances and the rule table.
            if path.startswith("/api/rewards/"):
                return self.get_response(request)
            # Surveys are authored on the admin console (super_admin only, enforced in the view).
            if path.startswith("/api/surveys/"):
                return self.get_response(request)
            # Shop: stock, prices and the fulfilment queue are all administered here. The
            # storefront itself is on the apex, which needs no entry — but without this the
            # inventory page 403s on the only console that can reach it.
            if path.startswith("/api/shop/"):
                return self.get_response(request)
            # Stories: the rail is posted from the admin console. The student-facing rail is
            # on the apex, which needs no entry — but without this /ops/stories 403s on the
            # only console that can reach it, exactly as the shop inventory would.
            if path.startswith("/api/stories/"):
                return self.get_response(request)
            # Events: created and run from the admin console — the desk publishes them and
            # marks who came. The student-facing page is on the apex, which needs no entry.
            if path.startswith("/api/events/"):
                return self.get_response(request)
            # Telegram group posts: written, scheduled and taken down from the admin console
            # (plan 2026-10-17). Staff-only in the view; there is no student surface.
            if path.startswith("/api/telegram-posts/"):
                return self.get_response(request)
            # Live quiz: an admin can open and watch a room for any class. Students play on
            # the apex, which needs no entry here.
            if path.startswith("/api/livequiz/"):
                return self.get_response(request)
            # Notifications: the bell is in the shell, so it renders on every console. Without
            # this it 403s on all of them except the apex, and an admin's bell would be
            # permanently empty rather than obviously broken.
            if path.startswith("/api/notifications/"):
                return self.get_response(request)
            # Mobile app: the release policy and the crash reports are managed from the admin
            # console (/ops/mobile). The app itself calls the apex, which needs no entry.
            if path.startswith("/api/mobile/"):
                return self.get_response(request)
            # Windows exam app: the desk grants and revokes browser exemptions. The app's own
            # sign-in endpoints are on the apex only.
            if path.startswith("/api/desktop/exemptions/"):
                return self.get_response(request)
            # lc-up CRM link: pairing, review queues and sync are run from /ops/lcup. The student's
            # first-password step is on the apex, which needs no entry.
            if path.startswith("/api/lcup/"):
                return self.get_response(request)
            # The money ledger, on /ops/finance. Admin-only in the view; there is no student surface yet.
            if path.startswith("/api/billing/"):
                return self.get_response(request)
            # Hisobotlar and the Dashboard (/ops/reports, /ops; part 4). Staff-only in the views.
            if path.startswith("/api/reports/"):
                return self.get_response(request)
            # Sozlamalar › Kurslar and Ball va tangalar (/ops/settings/…; part 5). Staff-only in the views.
            if path.startswith("/api/catalog/"):
                return self.get_response(request)
            # Sozlamalar's office lists (/ops/settings/…; part 5): rooms, holidays, payment types, reasons, tags,
            # discount types. Staff-only in the views.
            if path.startswith("/api/office/"):
                return self.get_response(request)
            # SMS panel (/ops/sms): the balance, the journal, campaigns, the debt warning's settings and
            # eskiz's templates. Admin-only in the view; there is no student surface.
            if path.startswith("/api/sms/"):
                return self.get_response(request)
            # The test copy's toolbox (/ops/toolbox): 404 anywhere but the copy, owner and admins only in the view.
            if path.startswith("/api/staging/"):
                return self.get_response(request)
            # Assessments: admin assigns sets as homework + needs to list sets.
            if path.startswith("/api/assessments/"):
                # Allow homework assignment and read-only browsing on admin console.
                if path.startswith("/api/assessments/homework/assign/"):
                    return self.get_response(request)
                if path.startswith("/api/assessments/admin/"):
                    if method == "GET":
                        return self.get_response(request)
                    exams_metric_incr("forbidden_admin_route_total")
                    return JsonResponse(
                        {"detail": "Assessment authoring is disabled on admin subdomain. Use questions subdomain."},
                        status=403,
                    )
                # Student attempt flows live on main domain; block on admin for clarity.
                exams_metric_incr("forbidden_admin_route_total")
                return JsonResponse(
                    {"detail": "This assessments endpoint is not available on admin subdomain."}, status=403
                )
            exams_metric_incr("forbidden_admin_route_total")
            return JsonResponse(
                {"detail": "This endpoint is not available on admin subdomain."}, status=403
            )

        # Questions subdomain: exams admin CRUD endpoints.
        if kind == "questions":
            # Auth bootstrap must work across consoles. `/api/users/me/` is required for
            # Next.js session boot + projection cookie refresh on every subdomain.
            if path.startswith("/api/users/me/"):
                return self.get_response(request)
            if path.startswith("/api/exams/admin/"):
                return self.get_response(request)
            # Assessments authoring CRUD endpoints live here (create/edit/delete sets/questions).
            if path.startswith("/api/assessments/admin/"):
                return self.get_response(request)
            # Assignment dispatch is admin-subdomain only.  Explicitly block so the
            # catch-all return below does not accidentally permit these paths.
            if path.startswith("/api/exams/bulk_assign") or path.startswith("/api/exams/assignments/"):
                exams_metric_incr("forbidden_admin_route_total")
                return JsonResponse(
                    {"detail": "Assignment dispatch is available on admin subdomain only."},
                    status=403,
                )
            # Users are intentionally not available here.
            if path.startswith("/api/users/"):
                exams_metric_incr("forbidden_admin_route_total")
                return JsonResponse({"detail": "Users console is available on admin subdomain."}, status=403)
            return self.get_response(request)

        # Teacher subdomain: teacher workspace APIs only, restricted to teacher + super_admin.
        # This rule is intentionally role-based (not permission-based): admin and test_admin
        # are denied here even though they hold staff permissions elsewhere.
        if kind == "teacher":
            # Auth bootstrap must work for everyone (returns the user or 401); required for
            # the Next.js session boot + projection cookie refresh on this subdomain.
            if path.startswith("/api/users/me/"):
                return self.get_response(request)
            from access import constants as _c

            if role not in _c.TEACHER_PORTAL_ROLES:
                exams_metric_incr("forbidden_admin_route_total")
                return JsonResponse(
                    {"detail": "You do not have permission to access the Teacher Portal."},
                    status=403,
                )
            # Teacher-facing namespaces: classes + exams data powering the workspace,
            # plus the read-only exam-dates lookup used by analytics.
            if path.startswith("/api/classes/"):
                return self.get_response(request)
            if path.startswith("/api/exams/"):
                return self.get_response(request)
            if path.startswith("/api/users/admin/exam-dates/"):
                return self.get_response(request)
            # Assessment HOMEWORK surface (assign + per-classroom results/gradebook).
            # Assessment authoring (``/api/assessments/admin/``) stays on the questions console.
            if path.startswith("/api/assessments/homework/"):
                return self.get_response(request)
            # Teacher assessment practice (/teacher/assessments): READ-ONLY browse of
            # assessment sets (list + detail-with-answers) so a teacher can solve them in
            # a student-style preview. Authoring (POST/PATCH/DELETE) stays on questions.
            if path.startswith("/api/assessments/admin/sets/") and method == "GET":
                return self.get_response(request)
            # Teacher-scoped assessment reads: the submission queue, and the item analysis
            # that flags a question a quarter of the class got wrong. Both narrow themselves
            # to the caller's own classrooms inside the view, so there is nothing here to
            # widen. Listed as its own prefix rather than opening ``/api/assessments/``,
            # because the two rules above are deliberately narrower than that namespace.
            if path.startswith("/api/assessments/teacher/"):
                return self.get_response(request)
            # Separated midterm system: teacher standalone-midterm area (catalog + per-student
            # grant/revoke/results + the all-students grant picker at /midterms/teacher/students/).
            # The classroom flavor rides /api/classes/ (already allowed).
            if path.startswith("/api/midterms/"):
                return self.get_response(request)
            # Reward points: a teacher needs to see what their students have earned.
            if path.startswith("/api/rewards/"):
                return self.get_response(request)
            # Notifications: the bell lives in the shell on the teacher portal too.
            if path.startswith("/api/notifications/"):
                return self.get_response(request)
            # Live quiz: the teacher portal is where a game is created and hosted. Without
            # this the host page 403s and renders as an empty list rather than an error.
            if path.startswith("/api/livequiz/"):
                return self.get_response(request)
            # Windows exam app: a teacher lets a student without a Windows laptop sit midterms
            # in the browser (and takes it back) from the portal's midterm page.
            if path.startswith("/api/desktop/exemptions/"):
                return self.get_response(request)
            # lc-up: a teacher account the sync created chooses its first password here, behind the
            # completion gate. Only that one endpoint; the rest of /api/lcup/ is the admin's.
            if path == "/api/lcup/claim/password/":
                return self.get_response(request)
            exams_metric_incr("forbidden_admin_route_total")
            return JsonResponse(
                {"detail": "This endpoint is not available on the teacher portal."},
                status=403,
            )

        # Main domain: do **not** block ``/api/exams/admin/`` here. JWT attaches the user early
        # via ``JWTUserMiddleware``, but authoring permission is enforced in DRF views
        # (``CanManageQuestions``); blocking HTTP here broke single-origin SPA deployments where
        # the CMS calls the API on the same host as students.

        return self.get_response(request)

