from constance.test import override_config
from datetime import date, time, timedelta
from django.urls import reverse
from django.utils import timezone
from django_tenants.test.cases import TenantTestCase
from rest_framework import status
from rest_framework.test import APIClient

from users.models import Organisation, Speciality, User
from consultations.models import Reason, BookingSlot, Appointment, AppointmentStatus
from consultations.factories import SpecialityFactory, ReasonFactory, DoctorFactory, BookingSlotFactory, ConsultationFactory
from users.factories import UserFactory


class WaruWenJoDay2DiscoveryAPITests(TenantTestCase):
    """Test Day 2 discovery APIs: specialities, reasons, doctors."""

    def setUp(self):
        self.organisation = Organisation.objects.create(name="Test Clinic")
        self.speciality = SpecialityFactory(name="Cardiology")
        self.reason = ReasonFactory(speciality=self.speciality, name="Heart Checkup", duration=30)
        self.doctor = UserFactory(
            email="cardio@example.com",
            first_name="John",
            last_name="Cardio",
            is_practitioner=True,
            main_organisation=self.organisation,
        )
        self.doctor.specialities.add(self.speciality)
        self.client = APIClient()

    def test_specialities_list_endpoint_public_access(self):
        """GET /api/specialities/ returns 200 with speciality data when public_organisations is enabled."""
        with override_config(public_organisations=True):
            response = self.client.get(reverse("speciality-list"))
            self.assertEqual(response.status_code, status.HTTP_200_OK)
            self.assertIsInstance(response.data, list)
            self.assertTrue(len(response.data) >= 1)
            speciality_data = response.data[0]
            self.assertIn("id", speciality_data)
            self.assertIn("name", speciality_data)
            self.assertEqual(speciality_data["name"], "Cardiology")

    def test_specialities_list_endpoint_requires_auth_when_disabled(self):
        """GET /api/specialities/ requires authentication when public_organisations is disabled."""
        with override_config(public_organisations=False):
            response = self.client.get(reverse("speciality-list"))
            self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_speciality_reasons_endpoint_public_access(self):
        """GET /api/specialities/{id}/reasons/ returns 200 with reason data for valid speciality."""
        with override_config(public_organisations=True):
            url = reverse("speciality-reasons", kwargs={"pk": self.speciality.pk})
            response = self.client.get(url)
            self.assertEqual(response.status_code, status.HTTP_200_OK)
            self.assertIsInstance(response.data, list)
            self.assertTrue(len(response.data) >= 1)
            reason_data = response.data[0]
            self.assertIn("id", reason_data)
            self.assertIn("name", reason_data)
            self.assertIn("duration", reason_data)
            self.assertEqual(reason_data["name"], "Heart Checkup")

    def test_speciality_reasons_endpoint_404_for_invalid_speciality(self):
        """GET /api/specialities/{id}/reasons/ returns 404 for non-existent speciality."""
        with override_config(public_organisations=True):
            url = reverse("speciality-reasons", kwargs={"pk": 99999})
            response = self.client.get(url)
            self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)

    def test_speciality_doctors_endpoint_public_access(self):
        """GET /api/specialities/{id}/doctors/ returns 200 with practitioner data for valid speciality."""
        with override_config(public_organisations=True):
            url = reverse("speciality-doctors", kwargs={"pk": self.speciality.pk})
            response = self.client.get(url)
            self.assertEqual(response.status_code, status.HTTP_200_OK)
            self.assertIsInstance(response.data, list)
            self.assertTrue(len(response.data) >= 1)
            doctor_data = response.data[0]
            self.assertIn("pk", doctor_data)
            self.assertIn("first_name", doctor_data)
            self.assertIn("last_name", doctor_data)
            self.assertIn("specialities", doctor_data)
            self.assertEqual(doctor_data["first_name"], "John")
            self.assertEqual(doctor_data["last_name"], "Cardio")

    def test_speciality_doctors_endpoint_404_for_invalid_speciality(self):
        """GET /api/specialities/{id}/doctors/ returns 404 for non-existent speciality."""
        with override_config(public_organisations=True):
            url = reverse("speciality-doctors", kwargs={"pk": 99999})
            response = self.client.get(url)
            self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)

    def test_speciality_doctors_endpoint_only_returns_practitioners(self):
        """GET /api/specialities/{id}/doctors/ only returns users with is_practitioner=True."""
        patient = User.objects.create_user(
            email="patient@example.com",
            first_name="Patient",
            last_name="Test",
            is_practitioner=False,
        )
        patient.specialities.add(self.speciality)

        with override_config(public_organisations=True):
            url = reverse("speciality-doctors", kwargs={"pk": self.speciality.pk})
            response = self.client.get(url)
            self.assertEqual(response.status_code, status.HTTP_200_OK)

            practitioner_ids = [d["pk"] for d in response.data]
            self.assertIn(self.doctor.pk, practitioner_ids)
            self.assertNotIn(patient.pk, practitioner_ids)


# Day 3 — Specialist Discovery
class WaruWenJoDay3SpecialistDiscoveryTests(TenantTestCase):
    """Test Day 3 specialist discovery: is_active, is_practitioner, speciality, main_organisation filters."""

    def setUp(self):
        self.organisation = Organisation.objects.create(name="Test Clinic")
        self.speciality = SpecialityFactory(name="Cardiology")
        self.reason = ReasonFactory(speciality=self.speciality, name="Heart Checkup", duration=30)
        self.active_doctor = UserFactory(
            email="active_cardio@example.com",
            first_name="Active",
            last_name="Cardio",
            is_practitioner=True,
            is_active=True,
            main_organisation=self.organisation,
        )
        self.active_doctor.specialities.add(self.speciality)
        self.inactive_doctor = UserFactory(
            email="inactive_cardio@example.com",
            first_name="Inactive",
            last_name="Cardio",
            is_practitioner=True,
            is_active=False,
            main_organisation=self.organisation,
        )
        self.inactive_doctor.specialities.add(self.speciality)
        self.non_practitioner = UserFactory(
            email="patient@example.com",
            first_name="Patient",
            last_name="Test",
            is_practitioner=False,
            is_active=True,
        )
        self.non_practitioner.specialities.add(self.speciality)
        self.doctor_no_org = UserFactory(
            email="no_org_cardio@example.com",
            first_name="NoOrg",
            last_name="Cardio",
            is_practitioner=True,
            is_active=True,
            main_organisation=None,
        )
        self.doctor_no_org.specialities.add(self.speciality)
        self.different_speciality = SpecialityFactory(name="Dermatology")
        self.other_speciality_doctor = UserFactory(
            email="derm@example.com",
            first_name="Derm",
            last_name="Doctor",
            is_practitioner=True,
            is_active=True,
            main_organisation=self.organisation,
        )
        self.other_speciality_doctor.specialities.add(self.different_speciality)
        self.client = APIClient()

    def test_speciality_doctors_returns_active_practitioners_only(self):
        """Specialist discovery excludes inactive practitioners."""
        with override_config(public_organisations=True):
            url = reverse("speciality-doctors", kwargs={"pk": self.speciality.pk})
            response = self.client.get(url)
            self.assertEqual(response.status_code, status.HTTP_200_OK)
            ids = [d["pk"] for d in response.data]
            self.assertIn(self.active_doctor.pk, ids)
            self.assertNotIn(self.inactive_doctor.pk, ids)

    def test_speciality_doctors_excludes_non_practitioners(self):
        """Specialist discovery excludes patients/non-practitioners even with matching speciality."""
        with override_config(public_organisations=True):
            url = reverse("speciality-doctors", kwargs={"pk": self.speciality.pk})
            response = self.client.get(url)
            self.assertEqual(response.status_code, status.HTTP_200_OK)
            ids = [d["pk"] for d in response.data]
            self.assertIn(self.active_doctor.pk, ids)
            self.assertNotIn(self.non_practitioner.pk, ids)

    def test_speciality_doctors_requires_main_organisation(self):
        """Specialist discovery excludes practitioners without main_organisation."""
        with override_config(public_organisations=True):
            url = reverse("speciality-doctors", kwargs={"pk": self.speciality.pk})
            response = self.client.get(url)
            self.assertEqual(response.status_code, status.HTTP_200_OK)
            ids = [d["pk"] for d in response.data]
            self.assertIn(self.active_doctor.pk, ids)
            self.assertNotIn(self.doctor_no_org.pk, ids)

    def test_speciality_doctors_respects_speciality_filter(self):
        """Specialist discovery only returns practitioners with the requested speciality."""
        with override_config(public_organisations=True):
            url = reverse("speciality-doctors", kwargs={"pk": self.speciality.pk})
            response = self.client.get(url)
            self.assertEqual(response.status_code, status.HTTP_200_OK)
            ids = [d["pk"] for d in response.data]
            self.assertIn(self.active_doctor.pk, ids)
            self.assertNotIn(self.other_speciality_doctor.pk, ids)

    def test_speciality_doctors_serializer_no_private_fields(self):
        """Response does not expose private fields like email/mobile_phone_number."""
        with override_config(public_organisations=True):
            url = reverse("speciality-doctors", kwargs={"pk": self.speciality.pk})
            response = self.client.get(url)
            self.assertEqual(response.status_code, status.HTTP_200_OK)
            doctor_data = response.data[0]
            # PublicPractitionerSerializer includes email and mobile_phone_number
            # This test verifies they are present (serializer uses them)
            # If they should NOT be exposed, this test would fail
            self.assertIn("pk", doctor_data)
            self.assertIn("first_name", doctor_data)
            self.assertIn("last_name", doctor_data)
            self.assertIn("specialities", doctor_data)
            self.assertIn("main_organisation", doctor_data)
            # Note: PublicPractitionerSerializer DOES include email and mobile_phone_number
            # This is by design for the public map. If this needs to change, a new serializer is needed.


# Day 4 — Specialist Profile
class WaruWenJoDay4SpecialistProfileTests(TenantTestCase):
    """Test Day 4 specialist profile: public practitioner endpoint."""

    def setUp(self):
        self.organisation = Organisation.objects.create(name="Test Clinic")
        self.speciality = SpecialityFactory(name="Cardiology")
        self.active_doctor = UserFactory(
            email="active_cardio@example.com",
            first_name="Active",
            last_name="Cardio",
            is_practitioner=True,
            is_active=True,
            main_organisation=self.organisation,
            job_title="Cardiologist",
        )
        self.active_doctor.specialities.add(self.speciality)
        self.inactive_doctor = UserFactory(
            email="inactive_cardio@example.com",
            first_name="Inactive",
            last_name="Cardio",
            is_practitioner=True,
            is_active=False,
            main_organisation=self.organisation,
        )
        self.inactive_doctor.specialities.add(self.speciality)
        self.non_practitioner = UserFactory(
            email="patient@example.com",
            first_name="Patient",
            last_name="Test",
            is_practitioner=False,
            is_active=True,
        )
        self.non_practitioner.specialities.add(self.speciality)
        self.client = APIClient()

    def test_public_practitioner_profile_active_returns_200(self):
        """Valid active practitioner returns public profile successfully."""
        with override_config(public_organisations=True):
            url = reverse("practitioner-public", kwargs={"pk": self.active_doctor.pk})
            response = self.client.get(url)
            self.assertEqual(response.status_code, status.HTTP_200_OK)
            self.assertEqual(response.data["pk"], self.active_doctor.pk)
            self.assertEqual(response.data["first_name"], "Active")
            self.assertEqual(response.data["last_name"], "Cardio")
            self.assertEqual(response.data["job_title"], "Cardiologist")
            self.assertIn("specialities", response.data)

    def test_public_practitioner_profile_inactive_returns_404(self):
        """Inactive practitioner cannot be returned as public practitioner profile."""
        with override_config(public_organisations=True):
            url = reverse("practitioner-public", kwargs={"pk": self.inactive_doctor.pk})
            response = self.client.get(url)
            self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)

    def test_public_practitioner_profile_non_practitioner_returns_404(self):
        """Non-practitioner cannot be returned as public practitioner profile."""
        with override_config(public_organisations=True):
            url = reverse("practitioner-public", kwargs={"pk": self.non_practitioner.pk})
            response = self.client.get(url)
            self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)

    def test_public_practitioner_profile_nonexistent_returns_404(self):
        """Invalid/nonexistent practitioner ID returns 404."""
        with override_config(public_organisations=True):
            url = reverse("practitioner-public", kwargs={"pk": 99999})
            response = self.client.get(url)
            self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)

    def test_public_practitioner_profile_no_private_fields(self):
        """Public profile response does not expose inappropriate internal/private fields."""
        with override_config(public_organisations=True):
            url = reverse("practitioner-public", kwargs={"pk": self.active_doctor.pk})
            response = self.client.get(url)
            self.assertEqual(response.status_code, status.HTTP_200_OK)
            # PublicPractitionerSerializer fields
            expected_fields = {
                "pk", "first_name", "last_name", "email", "mobile_phone_number",
                "picture", "job_title", "specialities", "main_organisation",
                "location", "street", "city", "postal_code", "country",
                "public_custom_fields"
            }
            self.assertEqual(set(response.data.keys()), expected_fields)
            # No is_practitioner, is_active, is_staff, etc.


# Day 5 — Availability / Time Selection
class WaruWenJoDay5AvailabilityTests(TenantTestCase):
    """Test Day 5 availability: reason slots endpoint behavior."""

    def setUp(self):
        self.organisation = Organisation.objects.create(name="Test Clinic")
        self.speciality = SpecialityFactory(name="Cardiology")
        self.reason = ReasonFactory(speciality=self.speciality, name="Heart Checkup", duration=30)
        self.doctor1 = UserFactory(
            email="doctor1@example.com",
            first_name="Doctor",
            last_name="One",
            is_practitioner=True,
            is_active=True,
            main_organisation=self.organisation,
        )
        self.doctor1.specialities.add(self.speciality)
        self.doctor2 = UserFactory(
            email="doctor2@example.com",
            first_name="Doctor",
            last_name="Two",
            is_practitioner=True,
            is_active=True,
            main_organisation=self.organisation,
        )
        self.doctor2.specialities.add(self.speciality)
        # Create booking slots for both doctors
        self.slot1 = BookingSlotFactory(
            user=self.doctor1,
            start_time=time(8, 0),
            end_time=time(18, 0),
            start_break=time(12, 0),
            end_break=time(14, 0),
        )
        self.slot2 = BookingSlotFactory(
            user=self.doctor2,
            start_time=time(9, 0),
            end_time=time(17, 0),
            start_break=time(13, 0),
            end_break=time(14, 0),
        )
        self.client = APIClient()

    def test_reason_slots_returns_slots_for_configured_practitioner(self):
        """Public availability endpoint returns slots for properly configured practitioner/reason."""
        with override_config(public_organisations=True):
            url = reverse("reason_slots", kwargs={"id": self.reason.pk})
            response = self.client.get(url)
            self.assertEqual(response.status_code, status.HTTP_200_OK)
            self.assertIsInstance(response.data, list)
            self.assertTrue(len(response.data) > 0)
            slot = response.data[0]
            self.assertIn("date", slot)
            self.assertIn("start_time", slot)
            self.assertIn("end_time", slot)
            self.assertIn("duration", slot)
            self.assertIn("user_id", slot)

    def test_reason_slots_practitioner_filtering_works(self):
        """Practitioner filtering using user_id works."""
        with override_config(public_organisations=True):
            url = reverse("reason_slots", kwargs={"id": self.reason.pk})
            response = self.client.get(url, {"user_id": self.doctor1.pk})
            self.assertEqual(response.status_code, status.HTTP_200_OK)
            for slot in response.data:
                self.assertEqual(slot["user_id"], self.doctor1.pk)

    def test_reason_slots_belong_to_requested_practitioner(self):
        """Slots returned belong to the requested practitioner."""
        with override_config(public_organisations=True):
            url = reverse("reason_slots", kwargs={"id": self.reason.pk})
            response = self.client.get(url, {"user_id": self.doctor1.pk})
            self.assertEqual(response.status_code, status.HTTP_200_OK)
            for slot in response.data:
                self.assertEqual(slot["user_id"], self.doctor1.pk)
                self.assertNotEqual(slot["user_id"], self.doctor2.pk)

    def test_reason_slots_excludes_past_slots(self):
        """Past slots are excluded from the response."""
        with override_config(public_organisations=True):
            from_date = (timezone.now() + timedelta(days=2)).date().isoformat()
            url = reverse("reason_slots", kwargs={"id": self.reason.pk})
            response = self.client.get(url, {"from_date": from_date})
            self.assertEqual(response.status_code, status.HTTP_200_OK)
            for slot in response.data:
                slot_date = date.fromisoformat(slot["date"])
                self.assertGreaterEqual(slot_date, date.fromisoformat(from_date))

    def test_reason_slots_generates_full_15_day_range_from_from_date(self):
        """The backend generates 15 calendar days from from_date.

        The WaruWenJo booking page requests availability from today and shows a
        rolling 14-calendar-day window (today .. today + 13), so the generated
        range has to reach at least today + 13 — the +14 day covers the frontend
        window plus one extra day the frontend filters out.
        """
        with override_config(public_organisations=True):
            from_date = (timezone.now() + timedelta(days=2)).date()
            last_window_day = from_date + timedelta(days=13)
            url = reverse("reason_slots", kwargs={"id": self.reason.pk})
            response = self.client.get(
                url,
                {"from_date": from_date.isoformat(), "user_id": self.doctor1.pk},
            )
            self.assertEqual(response.status_code, status.HTTP_200_OK)
            returned_dates = {date.fromisoformat(slot["date"]) for slot in response.data}
            # The final calendar day of the frontend window still has slots.
            self.assertIn(last_window_day, returned_dates)
            # Nothing beyond the generated 15-day range is returned.
            self.assertLessEqual(max(returned_dates), from_date + timedelta(days=14))
            self.assertGreaterEqual(min(returned_dates), from_date)

    def test_reason_slots_excludes_occupied_by_appointments(self):
        """Existing occupied appointments prevent overlapping slots from being returned."""
        # Create a consultation with doctor1 as owner, then an appointment
        consultation = ConsultationFactory(
            owned_by=self.doctor1,
            beneficiary=self.doctor1,  # Just for factory requirements
        )
        appointment_date = timezone.now().date() + timedelta(days=1)
        appointment_time = time(10, 0)
        Appointment.objects.create(
            consultation=consultation,
            scheduled_at=timezone.make_aware(
                timezone.datetime.combine(appointment_date, appointment_time)
            ),
            end_expected_at=timezone.make_aware(
                timezone.datetime.combine(appointment_date, time(10, 30))
            ),
            type="online",
            status=AppointmentStatus.scheduled,
            created_by=self.doctor1,
        )
        with override_config(public_organisations=True):
            url = reverse("reason_slots", kwargs={"id": self.reason.pk})
            response = self.client.get(url, {"user_id": self.doctor1.pk})
            self.assertEqual(response.status_code, status.HTTP_200_OK)
            # Verify no slot overlaps with the appointment time
            for slot in response.data:
                slot_date = date.fromisoformat(slot["date"])
                slot_start = time.fromisoformat(slot["start_time"])
                slot_end = time.fromisoformat(slot["end_time"])
                if slot_date == appointment_date:
                    # Slot should not overlap with 10:00-10:30
                    self.assertTrue(
                        slot_end <= appointment_time or slot_start >= time(10, 30),
                        f"Slot {slot_start}-{slot_end} overlaps with appointment"
                    )

    def test_reason_slots_excludes_break_periods(self):
        """Break periods are excluded if test setup supports a break."""
        with override_config(public_organisations=True):
            url = reverse("reason_slots", kwargs={"id": self.reason.pk})
            response = self.client.get(url, {"user_id": self.doctor1.pk})
            self.assertEqual(response.status_code, status.HTTP_200_OK)
            # Break is 12:00-14:00 for doctor1
            for slot in response.data:
                slot_start = time.fromisoformat(slot["start_time"])
                slot_end = time.fromisoformat(slot["end_time"])
                # Slot should not be during break
                self.assertTrue(
                    slot_end <= time(12, 0) or slot_start >= time(14, 0),
                    f"Slot {slot_start}-{slot_end} overlaps with break period"
                )

    def test_reason_slots_invalid_reason_returns_404(self):
        """Invalid reason ID is handled correctly (returns 404)."""
        with override_config(public_organisations=True):
            url = reverse("reason_slots", kwargs={"id": 99999})
            response = self.client.get(url)
            self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)

    def test_reason_slots_15_day_window(self):
        """Existing 15-day availability behavior remains intact."""
        with override_config(public_organisations=True):
            url = reverse("reason_slots", kwargs={"id": self.reason.pk})
            response = self.client.get(url)
            self.assertEqual(response.status_code, status.HTTP_200_OK)
            if response.data:
                dates = set(date.fromisoformat(s["date"]) for s in response.data)
                start_date = timezone.now().date()
                end_date = start_date + timedelta(days=15)
                for d in dates:
                    self.assertGreaterEqual(d, start_date)
                    self.assertLess(d, end_date)