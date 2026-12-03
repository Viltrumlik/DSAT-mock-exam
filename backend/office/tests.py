"""Sozlamalar's office lists (part 5): who reads and writes them, what they refuse, and what the forms read."""

from datetime import timedelta

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from classes.models import Classroom
from classes.models_lesson_changes import LessonChange
from classes.models_org import Branch, Region

from .models import DiscountType, PaymentMethodSetting, Reason, Room, StudentTag, Tag

User = get_user_model()
ADMIN_HOST = "admin.mastersat.uz"


@override_settings(ALLOWED_HOSTS=["testserver", ADMIN_HOST])
class OfficeCase(TestCase):
    def setUp(self):
        self.owner = User.objects.create_user(None, password=None, username="owner", role="super_admin")
        self.admin = User.objects.create_user(None, password=None, username="adm", role="admin")
        self.accountant = User.objects.create_user(None, password=None, username="acc", role="accountant")
        self.teacher = User.objects.create_user(None, password=None, username="t", role="teacher", subject="math")
        self.student = User.objects.create_user(None, password=None, username="s1", role="student", first_name="Ali")

    def api(self, user):
        client = APIClient()
        client.force_authenticate(user)
        return client

    def get(self, path, user=None):
        return self.api(user or self.owner).get(f"/api/office/{path}", HTTP_HOST=ADMIN_HOST)

    def post(self, path, data, user=None):
        return self.api(user or self.owner).post(f"/api/office/{path}", data, format="json", HTTP_HOST=ADMIN_HOST)

    def patch(self, path, data, user=None):
        return self.api(user or self.owner).patch(f"/api/office/{path}", data, format="json", HTTP_HOST=ADMIN_HOST)

    def put(self, path, data, user=None):
        return self.api(user or self.owner).put(f"/api/office/{path}", data, format="json", HTTP_HOST=ADMIN_HOST)


class PermissionTests(OfficeCase):
    LISTS = ("rooms/", "holidays/", "payment-types/", "reasons/", "tags/", "discount-types/")

    def test_the_desk_reads_and_only_the_owner_writes(self):
        for path in self.LISTS:
            self.assertEqual(self.get(path, self.admin).status_code, 200, path)
            self.assertEqual(self.get(path, self.accountant).status_code, 200, path)
        writes = [
            ("rooms/", {"name": "301"}),
            ("holidays/", {"name": "Navro'z", "from": timezone.localdate().isoformat()}),
            ("reasons/", {"kind": "chiqish", "text": "Ko'chib ketdi"}),
            ("tags/", {"name": "VIP", "color": "#112233"}),
            ("discount-types/", {"name": "Aka-uka", "percent": "10"}),
        ]
        for path, data in writes:
            self.assertEqual(self.post(path, data, self.admin).status_code, 403, path)
        self.assertEqual(self.patch("payment-types/cash/", {"active": False}, self.admin).status_code, 403)
        self.assertFalse(Room.objects.exists() or Reason.objects.exists() or Tag.objects.exists())
        self.assertFalse(LessonChange.objects.exists())

    def test_a_teacher_and_a_student_are_refused(self):
        for user in (self.teacher, self.student):
            for path in (*self.LISTS, "options/"):
                self.assertEqual(self.get(path, user).status_code, 403, (user.role, path))

    def test_every_desk_role_reads_the_options(self):
        for user in (self.owner, self.admin, self.accountant):
            self.assertEqual(self.get("options/", user).status_code, 200, user.role)

    def test_the_admin_host_lets_the_office_through(self):
        self.assertNotIn("not available on admin subdomain", self.get("rooms/").content.decode())


class RoomTests(OfficeCase):
    def test_add_rename_archive_and_bring_back(self):
        region = Region.objects.create(name="Toshkent")
        branch = Branch.objects.create(region=region, name="Chilonzor")
        created = self.post("rooms/", {"name": " 301 ", "capacity": "16", "branch": branch.pk})
        self.assertEqual(created.status_code, 201, created.content)
        body = created.json()
        self.assertEqual((body["name"], body["capacity"], body["branch"]["name"]), ("301", 16, "Chilonzor"))
        room_id = body["id"]
        self.assertEqual(self.patch(f"rooms/{room_id}/", {"name": "302"}).json()["name"], "302")
        self.assertTrue(self.patch(f"rooms/{room_id}/", {"archived": True}).json()["archived"])
        self.assertTrue(Room.objects.filter(pk=room_id).exists())  # archived, never deleted
        self.assertEqual(self.get("options/").json()["rooms"], [])
        self.assertFalse(self.patch(f"rooms/{room_id}/", {"archived": False}).json()["archived"])

    def test_a_name_in_use_is_refused_whatever_its_case(self):
        self.post("rooms/", {"name": "Katta xona"})
        response = self.post("rooms/", {"name": "katta XONA"})
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()["detail"], "Bu nom ro'yxatda bor.")

    def test_an_archived_name_can_be_used_again_but_not_both_brought_back(self):
        first = self.post("rooms/", {"name": "301"}).json()["id"]
        self.patch(f"rooms/{first}/", {"archived": True})
        self.assertEqual(self.post("rooms/", {"name": "301"}).status_code, 201)
        self.assertEqual(self.patch(f"rooms/{first}/", {"archived": False}).status_code, 400)

    def test_bad_fields_are_refused(self):
        for data in ({"name": ""}, {"name": "x" * 31}, {"name": "301", "capacity": "0"}, {"name": "301", "capacity": "abc"},
                     {"name": "301", "branch": 999}):
            self.assertEqual(self.post("rooms/", data).status_code, 400, data)

    def test_the_list_shows_the_groups_that_meet_there(self):
        self.post("rooms/", {"name": "301", "capacity": 16})
        Classroom.objects.create(
            name="Junior G1", subject=Classroom.SUBJECT_MATH, lesson_days="ODD", lesson_time="14:00",
            room_number="301", teacher=self.teacher, created_by=self.teacher,
        )
        Classroom.objects.create(
            name="Old G0", subject=Classroom.SUBJECT_MATH, lesson_days="EVEN", room_number="301", is_active=False,
            teacher=self.teacher, created_by=self.teacher,
        )
        row = self.get("rooms/").json()["rows"][0]
        self.assertEqual([(g["name"], g["time"], g["days"]) for g in row["groups"]], [("Junior G1", "14:00", "ODD")])

    def test_the_list_reads_in_a_fixed_number_of_queries(self):
        for n in range(5):
            self.post("rooms/", {"name": f"30{n}"})
            Classroom.objects.create(
                name=f"G{n}", subject=Classroom.SUBJECT_MATH, lesson_days="ODD", room_number=f"30{n}",
                teacher=self.teacher, created_by=self.teacher,
            )
        with self.assertNumQueries(4):  # the viewer's permission ticks, the groups, the rooms, the branches
            rows = self.get("rooms/").json()["rows"]
        self.assertEqual([len(r["groups"]) for r in rows], [1] * 5)


class PaymentTypeTests(OfficeCase):
    def test_all_three_are_on_until_switched_off(self):
        body = self.get("payment-types/").json()
        self.assertEqual([r["label"] for r in body["rows"]], ["Bank hisobi", "Plastik karta", "Naqd pul"])
        self.assertTrue(all(r["active"] and r["system"] for r in body["rows"]))
        self.assertEqual(body["active_methods"], ["Naqd pul", "Plastik karta", "Bank hisobi"])

    def test_a_method_switched_off_leaves_the_forms(self):
        body = self.patch("payment-types/bank/", {"active": False}).json()
        self.assertEqual(body["active_methods"], ["Naqd pul", "Plastik karta"])
        self.assertEqual(self.get("options/", self.accountant).json()["active_methods"], ["Naqd pul", "Plastik karta"])
        self.assertEqual(PaymentMethodSetting.objects.get(method="Bank hisobi").updated_by, self.owner)
        self.assertIn("Bank hisobi", self.patch("payment-types/bank/", {"active": True}).json()["active_methods"])

    def test_the_last_one_stays_on(self):
        self.patch("payment-types/bank/", {"active": False})
        self.patch("payment-types/card/", {"active": False})
        response = self.patch("payment-types/cash/", {"active": False})
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()["detail"], "Kamida bitta to'lov turi yoqilgan bo'lishi kerak.")
        self.assertEqual(self.get("options/").json()["active_methods"], ["Naqd pul"])

    def test_an_unknown_method_and_a_missing_state(self):
        self.assertEqual(self.patch("payment-types/crypto/", {"active": False}).status_code, 404)
        self.assertEqual(self.patch("payment-types/cash/", {}).status_code, 400)


class ReasonTests(OfficeCase):
    def test_reasons_by_kind_reach_the_forms(self):
        self.post("reasons/", {"kind": "chiqish", "text": "Ko'chib ketdi"})
        self.post("reasons/", {"kind": "chiqish", "text": "Narx qimmat"})
        self.post("reasons/", {"kind": "chegirma", "text": "Aka-uka"})
        archived = self.post("reasons/", {"kind": "kelmaslik", "text": "Kasal"}).json()["id"]
        self.patch(f"reasons/{archived}/", {"archived": True})
        reasons = self.get("options/").json()["reasons"]
        self.assertEqual(reasons["chiqish"], ["Ko'chib ketdi", "Narx qimmat"])
        self.assertEqual(reasons["chegirma"], ["Aka-uka"])
        self.assertEqual(reasons["kelmaslik"], [])
        self.assertEqual(reasons["qaytarish"], [])
        kinds = [k["value"] for k in self.get("reasons/").json()["kinds"]]
        self.assertEqual(kinds, ["chiqish", "kelmaslik", "qaytarish", "chegirma"])

    def test_the_same_text_may_stand_under_two_kinds_but_not_twice_under_one(self):
        self.assertEqual(self.post("reasons/", {"kind": "chiqish", "text": "Boshqa"}).status_code, 201)
        self.assertEqual(self.post("reasons/", {"kind": "kelmaslik", "text": "Boshqa"}).status_code, 201)
        self.assertEqual(self.post("reasons/", {"kind": "chiqish", "text": "boshqa"}).status_code, 400)

    def test_a_kind_is_needed_and_cannot_change(self):
        self.assertEqual(self.post("reasons/", {"kind": "lead", "text": "X"}).status_code, 400)
        rid = self.post("reasons/", {"kind": "chiqish", "text": "X"}).json()["id"]
        self.assertEqual(self.patch(f"reasons/{rid}/", {"kind": "chegirma", "text": "Y"}).json()["kind"], "chiqish")


class TagTests(OfficeCase):
    def make(self, name="VIP", color="#AA0011"):
        return self.post("tags/", {"name": name, "color": color})

    def test_a_tag_has_a_name_and_a_colour(self):
        body = self.make("#Telefonni olmadi").json()
        self.assertEqual((body["name"], body["color"], body["students"]), ("Telefonni olmadi", "#aa0011", 0))
        for data in ({"name": "A", "color": "red"}, {"name": "A", "color": ""}, {"name": "#", "color": "#000000"}):
            self.assertEqual(self.post("tags/", data).status_code, 400, data)

    def test_tags_are_put_on_a_student_by_whoever_edits_people(self):
        vip = self.make().json()["id"]
        late = self.make("Kechikadi").json()["id"]
        path = f"students/{self.student.pk}/tags/"
        self.assertEqual(self.put(path, {"tags": [vip]}, self.accountant).status_code, 403)
        body = self.put(path, {"tags": [vip, late]}, self.admin).json()
        self.assertEqual([t["name"] for t in body["tags"]], ["Kechikadi", "VIP"])
        self.assertEqual(self.put(path, {"tags": [late]}, self.admin).json()["tags"][0]["id"], late)
        self.assertEqual(list(StudentTag.objects.values_list("tag_id", flat=True)), [late])
        self.assertEqual(StudentTag.objects.get().added_by, self.admin)
        self.assertEqual(self.get(path, self.accountant).json()["tags"][0]["name"], "Kechikadi")
        self.assertEqual(self.get("tags/").json()["rows"][0]["students"], 1)

    def test_an_archived_tag_is_not_put_on_but_stays_where_it_is(self):
        vip = self.make().json()["id"]
        path = f"students/{self.student.pk}/tags/"
        self.put(path, {"tags": [vip]})
        self.patch(f"tags/{vip}/", {"archived": True})
        self.assertEqual(self.put(path, {"tags": [vip]}).status_code, 200)
        other = User.objects.create_user(None, password=None, username="s2", role="student")
        response = self.put(f"students/{other.pk}/tags/", {"tags": [vip]})
        self.assertEqual(response.status_code, 400)
        self.assertFalse(StudentTag.objects.filter(student=other).exists())
        self.assertEqual(self.put(path, {"tags": "x"}).status_code, 400)

    def test_the_students_list_filters_by_tag(self):
        vip = self.make().json()["id"]
        other = User.objects.create_user(None, password=None, username="s2", role="student")
        self.put(f"students/{self.student.pk}/tags/", {"tags": [vip]})
        api = self.api(self.admin)
        everyone = api.get("/api/users/admin/people/", {"section": "students"}, HTTP_HOST=ADMIN_HOST).json()
        self.assertEqual({r["id"] for r in everyone["results"]} >= {self.student.pk, other.pk}, True)
        facet = next(f for f in everyone["filters"] if f["key"] == "tag")
        self.assertEqual(facet["options"], [{"value": str(vip), "label": "#VIP", "count": 1}])
        tagged = api.get("/api/users/admin/people/", {"section": "students", "tag": vip}, HTTP_HOST=ADMIN_HOST).json()
        self.assertEqual([r["id"] for r in tagged["results"]], [self.student.pk])


class DiscountTypeTests(OfficeCase):
    def test_an_amount_or_a_percent(self):
        sum_off = self.post("discount-types/", {"name": "Grant 100", "amount": "100000", "teacher_share": True}).json()
        self.assertEqual((sum_off["amount"], sum_off["percent"], sum_off["teacher_share"]), (100000, None, True))
        pct = self.post("discount-types/", {"name": "Aka-uka", "percent": "12,5"}).json()
        self.assertEqual((pct["amount"], pct["percent"], pct["teacher_share"]), (None, "12.5", False))
        changed = self.patch(f"discount-types/{pct['id']}/", {"amount": 50000, "percent": None}).json()
        self.assertEqual((changed["amount"], changed["percent"]), (50000, None))
        self.assertEqual([d["name"] for d in self.get("options/").json()["discount_types"]], ["Aka-uka", "Grant 100"])

    def test_refused(self):
        for data in (
            {"name": "A"},
            {"name": "A", "amount": 1000, "percent": 10},
            {"name": "A", "amount": 0},
            {"name": "A", "amount": "1.5"},
            {"name": "A", "percent": "0"},
            {"name": "A", "percent": "101"},
            {"name": "A", "percent": "1.234"},
            {"name": "A", "percent": "abc"},
            {"name": "", "percent": "10"},
        ):
            self.assertEqual(self.post("discount-types/", data).status_code, 400, data)
        self.assertFalse(DiscountType.objects.exists())


class HolidayTests(OfficeCase):
    def setUp(self):
        super().setUp()
        self.today = timezone.localdate()

    def day(self, n):
        return (self.today + timedelta(days=n)).isoformat()

    def test_a_range_becomes_centre_holidays_through_lesson_changes(self):
        response = self.post("holidays/", {"name": "Navro'z", "from": self.day(3), "to": self.day(5)})
        self.assertEqual(response.status_code, 201, response.content)
        self.assertEqual(response.json()["days"], 3)
        rows = LessonChange.objects.filter(classroom__isnull=True, undone_at__isnull=True)
        self.assertEqual(sorted(r.day.isoformat() for r in rows), [self.day(3), self.day(4), self.day(5)])
        self.assertEqual({r.reason for r in rows}, {"Navro'z"})
        listed = self.get("holidays/", self.admin).json()["rows"]
        self.assertEqual(len(listed), 1)
        self.assertEqual((listed[0]["name"], listed[0]["from"], listed[0]["to"], listed[0]["days"]),
                         ("Navro'z", self.day(3), self.day(5), 3))

    def test_one_day_and_two_holidays_side_by_side(self):
        self.post("holidays/", {"name": "Bayram", "from": self.day(1)})
        self.post("holidays/", {"name": "Boshqa", "from": self.day(2)})
        self.assertEqual([h["name"] for h in self.get("holidays/").json()["rows"]], ["Bayram", "Boshqa"])

    def test_all_the_days_or_none(self):
        self.post("holidays/", {"name": "Bor", "from": self.day(4)})
        response = self.post("holidays/", {"name": "Yangi", "from": self.day(3), "to": self.day(5)})
        self.assertEqual(response.status_code, 400)
        self.assertIn("allaqachon dam olish kuni", response.json()["detail"])
        self.assertEqual(LessonChange.objects.count(), 1)

    def test_the_lesson_changes_window_is_kept(self):
        response = self.post("holidays/", {"name": "Uzoq", "from": self.day(200)})
        self.assertEqual(response.status_code, 400)
        self.assertIn("Faqat", response.json()["detail"])
        for data in ({"name": "", "from": self.day(1)}, {"name": "A", "from": "x"},
                     {"name": "A", "from": self.day(5), "to": self.day(1)}, {"name": "A", "from": self.day(1), "to": self.day(40)}):
            self.assertEqual(self.post("holidays/", data).status_code, 400, data)
        self.assertFalse(LessonChange.objects.exists())

    def test_removing_undoes_the_days_and_keeps_the_rows(self):
        ids = self.post("holidays/", {"name": "Navro'z", "from": self.day(3), "to": self.day(4)}).json()["ids"]
        self.assertEqual(self.post("holidays/undo/", {"ids": ids}, self.admin).status_code, 403)
        self.assertEqual(self.post("holidays/undo/", {"ids": ids}).json()["days"], 2)
        self.assertEqual(LessonChange.objects.filter(undone_at__isnull=False, undone_by=self.owner).count(), 2)
        self.assertEqual(self.get("holidays/").json()["rows"], [])
        self.assertEqual(self.post("holidays/undo/", {"ids": ids}).status_code, 400)
        self.assertEqual(self.post("holidays/undo/", {"ids": []}).status_code, 400)

    def test_a_class_change_is_not_a_holiday(self):
        room = Classroom.objects.create(
            name="G1", subject=Classroom.SUBJECT_MATH, lesson_days="ODD", teacher=self.teacher, created_by=self.teacher,
        )
        change = LessonChange.objects.create(classroom=room, day=self.today, kind="cancel", reason="Kasal")
        self.assertEqual(self.get("holidays/").json()["rows"], [])
        self.assertEqual(self.post("holidays/undo/", {"ids": [change.pk]}).status_code, 400)
