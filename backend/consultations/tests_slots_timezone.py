"""Which timezone the slots API expresses its times in.

The anonymous caller (WaruWenJo, before sign-in) is answered in the `timezone`
query parameter; a signed-in patient is answered in the profile timezone and the
parameter is ignored. Both are reported in each slot's `timezone` so a client can
send the exact instant on instead of guessing, and the instant is the same
either way: only its wall-clock representation changes.
"""

from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from constance.test import override_config
from django.urls import reverse
from django_tenants.test.cases import TenantTestCase
from rest_framework.test import APIClient

from consultations.factories import BookingSlotFactory, DoctorFactory, PatientFactory, ReasonFactory
from users.models import Organisation, Speciality


def _next_weekday(weekday):
    today = datetime.now().date()
    return today + timedelta(days=(weekday - today.weekday()) % 7 or 7)


@override_config(public_organisations=True)
class SlotTimezoneTests(TenantTestCase):
    def setUp(self):
        super().setUp()
        self.organisation = Organisation.objects.create(name="Clinic")
        speciality = Speciality.objects.create(name="Cardiology")
        self.reason = ReasonFactory(
            speciality=speciality, duration=30, assignment_method="appointment", is_active=True
        )
        # Works 10:00-10:30 India time on Fridays, like the Cardiology test doctor.
        self.doctor = DoctorFactory(
            email="doctor.india@example.com", timezone="Asia/Kolkata", main_organisation=self.organisation
        )
        self.doctor.specialities.add(speciality)
        BookingSlotFactory(
            created_by=self.doctor, user=self.doctor,
            start_time=datetime(2026, 1, 1, 10, 0).time(), end_time=datetime(2026, 1, 1, 10, 30).time(),
            start_break=None, end_break=None,
            monday=False, tuesday=False, wednesday=False, thursday=False, friday=True,
            saturday=False, sunday=False,
        )
        self.patient = PatientFactory(
            email="patient.zurich@example.com", timezone="Europe/Zurich",
            main_organisation=self.organisation, is_active=True,
        )
        self.client = APIClient(HTTP_HOST=self.domain.domain)
        self.friday = _next_weekday(4)
        self.url = reverse("reason_slots", kwargs={"id": self.reason.id})

    def slots(self, **query):
        response = self.client.get(self.url, {"user_id": self.doctor.id, "from_date": self.friday.isoformat(), **query})
        self.assertEqual(response.status_code, 200, response.content)
        return [s for s in response.json() if s["user_id"] == self.doctor.id]

    def instant(self, slot):
        return datetime.fromisoformat(f"{slot['date']}T{slot['start_time']}").replace(tzinfo=ZoneInfo(slot["timezone"]))

    def test_anonymous_caller_is_answered_in_the_requested_timezone(self):
        slot = self.slots(timezone="Asia/Kolkata")[0]
        self.assertEqual((slot["timezone"], slot["start_time"]), ("Asia/Kolkata", "10:00:00"))

    def test_signed_in_patient_is_answered_in_the_profile_timezone_whatever_is_asked(self):
        self.client.force_authenticate(user=self.patient)
        slot = self.slots(timezone="Asia/Kolkata")[0]
        self.assertEqual(slot["timezone"], "Europe/Zurich")
        self.assertNotEqual(slot["start_time"], "10:00:00")

    def test_the_same_slot_is_the_same_instant_in_either_representation(self):
        anonymous = self.slots(timezone="Asia/Kolkata")[0]
        self.client.force_authenticate(user=self.patient)
        signed_in = self.slots(timezone="Asia/Kolkata")[0]
        self.assertEqual(self.instant(anonymous), self.instant(signed_in))
        self.assertEqual(self.instant(anonymous), datetime(self.friday.year, self.friday.month, self.friday.day, 10, 0, tzinfo=ZoneInfo("Asia/Kolkata")))

    def test_signed_in_patient_with_override_is_answered_in_the_requested_timezone(self):
        self.client.force_authenticate(user=self.patient)
        slot = self.slots(timezone="Asia/Kolkata", tz_override="1")[0]
        self.assertEqual((slot["timezone"], slot["start_time"]), ("Asia/Kolkata", "10:00:00"))

    def test_override_never_changes_the_profile_timezone(self):
        self.client.force_authenticate(user=self.patient)
        self.slots(timezone="Asia/Kolkata", tz_override="1")
        self.patient.refresh_from_db()
        self.assertEqual(self.patient.timezone, "Europe/Zurich")

    def test_signed_in_patient_without_override_keeps_the_profile_timezone(self):
        self.client.force_authenticate(user=self.patient)
        self.assertEqual(self.slots(timezone="Asia/Kolkata")[0]["timezone"], "Europe/Zurich")
        self.assertEqual(self.slots()[0]["timezone"], "Europe/Zurich")

    def test_invalid_override_timezone_falls_back_to_the_profile_timezone(self):
        self.client.force_authenticate(user=self.patient)
        self.assertEqual(self.slots(timezone="Not/AZone", tz_override="1")[0]["timezone"], "Europe/Zurich")

    def test_invalid_anonymous_timezone_falls_back_to_the_default(self):
        from django.conf import settings
        self.assertEqual(self.slots(timezone="Not/AZone")[0]["timezone"], settings.TIME_ZONE)

    def test_override_for_another_zone_is_the_same_instant(self):
        self.client.force_authenticate(user=self.patient)
        zurich = self.slots(timezone="Asia/Kolkata")[0]
        india = self.slots(timezone="Asia/Kolkata", tz_override="1")[0]
        self.assertEqual(self.instant(zurich), self.instant(india))
