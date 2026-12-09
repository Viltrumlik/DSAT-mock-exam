"""/api/office/… — lc-up's Sozlamalar lists (``office.views``)."""

from django.urls import path

from . import views as V
from . import views_notes as N

urlpatterns = [
    path("options/", V.Options.as_view(), name="office-options"),
    path("rooms/", V.RoomList.as_view(), name="office-rooms"),
    path("rooms/<int:pk>/", V.RoomDetail.as_view(), name="office-room"),
    path("holidays/", V.HolidayList.as_view(), name="office-holidays"),
    path("holidays/undo/", V.HolidayUndo.as_view(), name="office-holidays-undo"),
    path("payment-types/", V.PaymentTypeList.as_view(), name="office-payment-types"),
    path("payment-types/<str:key>/", V.PaymentTypeDetail.as_view(), name="office-payment-type"),
    path("reasons/", V.ReasonList.as_view(), name="office-reasons"),
    path("reasons/<int:pk>/", V.ReasonDetail.as_view(), name="office-reason"),
    path("tags/", V.TagList.as_view(), name="office-tags"),
    path("tags/<int:pk>/", V.TagDetail.as_view(), name="office-tag"),
    path("students/<int:pk>/tags/", V.StudentTags.as_view(), name="office-student-tags"),
    path("discount-types/", V.DiscountTypeList.as_view(), name="office-discount-types"),
    path("discount-types/<int:pk>/", V.DiscountTypeDetail.as_view(), name="office-discount-type"),
    path("notes/", N.NoteList.as_view(), name="office-notes"),
    path("notes/<int:pk>/", N.NoteDetail.as_view(), name="office-note"),
]
