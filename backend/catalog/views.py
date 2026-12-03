"""/api/catalog/… — Sozlamalar › O'quv bo'limi (leaving lc-up, part 5): the courses and the coin settings.

Reading needs ``view_people`` (the desk) or ``manage_staff``; writing needs ``manage_staff``, the owner's.
"""

from __future__ import annotations

from django.shortcuts import get_object_or_404
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from access import constants as C
from access.permissions import Requires, require
from access.services import authorize

from . import coins, courses
from .models import Course


def _bad(detail: str) -> Response:
    return Response({"detail": detail}, status=status.HTTP_400_BAD_REQUEST)


class _SettingsView(APIView):
    permission_classes = [Requires(C.PERM_VIEW_PEOPLE, C.PERM_MANAGE_STAFF)]


class CourseListView(_SettingsView):
    def get(self, request):
        return Response({"courses": courses.listing(), "can_manage": authorize(request.user, C.PERM_MANAGE_STAFF)})

    def post(self, request):
        require(request.user, C.PERM_MANAGE_STAFF)
        try:
            course = courses.create(request.data, by=request.user)
        except courses.CourseRefused as exc:
            return _bad(str(exc))
        return Response(courses.row(course), status=status.HTTP_201_CREATED)


class CourseDetailView(_SettingsView):
    def patch(self, request, pk: int):
        require(request.user, C.PERM_MANAGE_STAFF)
        course = get_object_or_404(Course, pk=pk)
        try:
            course = courses.update(course, request.data, by=request.user)
        except courses.CourseRefused as exc:
            return _bad(str(exc))
        return Response(courses.row(course))


class CoinSettingsView(_SettingsView):
    def get(self, request):
        return Response({**coins.page(), "can_manage": authorize(request.user, C.PERM_MANAGE_STAFF)})

    def patch(self, request):
        require(request.user, C.PERM_MANAGE_STAFF)
        try:
            coins.save(request.data, by=request.user)
        except coins.CoinsRefused as exc:
            return _bad(str(exc))
        return Response({**coins.page(), "can_manage": True})
