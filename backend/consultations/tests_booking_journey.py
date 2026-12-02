"""The complete WaruWenJo booking path, through to the patient application.

This is the integration evidence for the flow the booking screens implement:
WaruWenJo posts `POST /api/requests/` as an authenticated patient, the Celery
worker turns the request into a consultation, appointment and participants, and
the existing patient application then shows it through
`GET /api/user/dashboard/`.

Two behaviours of the existing API are pinned here because they shape the flow:

* `POST /api/requests/` accepts the request unconditionally. Availability is
  decided later, by the Celery worker, which marks the request refused when the
  slot is gone. A rejection therefore reaches the patient as a refused request,
  not as a failed POST.
* The dashboard lists a request-derived appointment under `requests`, not under
  `appointments`: `appointments` deliberately excludes anything already carried
  by a request of the same user. `next_appointment` is what the patient
  application's banner reads.
"""

from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from constance.test import override_config
from django.contrib.auth import get_user_model
from django.urls import reverse
from django.utils import timezone
from django_tenants.test.cases import TenantTestCase
from rest_framework.test import APIClient

from users.models import Organisation, Speciality

from consultations.factories import (
    BookingSlotFactory,
    DoctorFactory,
    PatientFactory,
    ReasonFactory,
)
from consultations.models import (
    Appointment,
    AppointmentStatus,
    Consultation,
    Participant,
    Request,
    RequestStatus,
)
from consultations.tasks import handle_request

User = get_user_model()

# A slot WaruWenJo could pick: the next Monday, inside the availability window
# and inside the dashboard's "still active" window, so the patient application
# really shows it.
def _next_monday():
    today = timezone.localdate()
    days_ahead = (0 - today.weekday()) % 7 or 7
    return today + timedelta(days=days_ahead)


SLOT_DATE = _next_monday()
SLOT = datetime(
    SLOT_DATE.year, SLOT_DATE.month, SLOT_DATE.day, 9, 0, 0, tzinfo=ZoneInfo("Europe/Zurich")
)

# A narrow working window, so a slot outside it is easy to name.
WINDOW_START = datetime(2026, 1, 1, 8, 0).time()
WINDOW_END = datetime(2026, 1, 1, 12, 0).time()


def wall_clock(value):
    """The wall-clock form the backend expects for `expected_at`."""
    return value.strftime("%Y-%m-%dT%H:%M:%S")


class BookingJourneyTestBase(TenantTestCase):
    def setUp(self):
        super().setUp()
        self.organisation = Organisation.objects.create(name="Integration Clinic")
        self.speciality = Speciality.objects.create(name="Cardiology")
        self.reason = ReasonFactory(
            speciality=self.speciality,
            name="Second Medical Opinion",
            duration=30,
            assignment_method="appointment",
            is_active=True,
        )
        self.doctor = DoctorFactory(
            email="cardiology@example.com",
            timezone="Europe/Zurich",
            main_organisation=self.organisation,
        )
        self.doctor.specialities.add(self.speciality)
        BookingSlotFactory(
            created_by=self.doctor,
            user=self.doctor,
            start_time=WINDOW_START,
            end_time=WINDOW_END,
            start_break=None,
            end_break=None,
            monday=True,
            saturday=True,
            sunday=True,
        )
        self.patient = PatientFactory(
            email="jane.patient@example.com",
            timezone="Europe/Zurich",
            main_organisation=self.organisation,
            is_active=True,
            communication_method="email",
        )
        self.other_patient = PatientFactory(
            email="other.patient@example.com",
            timezone="Europe/Zurich",
            main_organisation=self.organisation,
            is_active=True,
            communication_method="email",
        )
        self.client = APIClient()

    def wall_clock(self, value):
        return wall_clock(value)

    def slot_payload(self, start=None, doctor=None, reason=None):
        """What WaruWenJo actually posts, as the Angular service builds it."""
        return {
            "reason_id": (reason or self.reason).id,
            # The selected wall-clock, with no offset, exactly as the patient
            # application sends it. The backend reads it in the patient's own
            # timezone, which is also what makes it daylight-saving correct
            # without the client having to know the offset for that date.
            "expected_at": self.wall_clock(start or SLOT),
            "expected_with_id": (doctor or self.doctor).id,
        }

    def book(self, patient=None, payload=None):
        self.client.force_authenticate(user=patient or self.patient)
        return self.client.post(reverse("request-list"), payload or self.slot_payload(), format="json")

    def run_worker(self, booking):
        """Run the assignment pipeline the way the Celery worker does.

        The worker raises when it cannot place the booking, having already
        recorded the refusal, so that failure is tolerated here exactly as it is
        in the queue.
        """
        try:
            handle_request(booking.id)
        except Exception:
            pass
        booking.refresh_from_db()
        return booking

    def dashboard(self, patient):
        self.client.force_authenticate(user=patient)
        return self.client.get(reverse("user_dashboard"))


class RegisteredPatientBookingTest(BookingJourneyTestBase):
    @override_config(enable_patient_password_login=True)
    def test_the_booking_reaches_the_patient_dashboard(self):
        """The whole path, end to end, through the real patient API."""
        created = self.book()
        self.assertEqual(created.status_code, 201, created.content)
        booking = Request.objects.get(pk=created.json()["id"])

        # A submitted request, not yet an appointment.
        self.assertEqual(booking.status, RequestStatus.requested)
        self.assertIsNone(booking.appointment)

        # The worker runs asynchronously in production.
        booking = self.run_worker(booking)

        self.assertEqual(booking.status, RequestStatus.accepted)
        self.assertIsNotNone(booking.appointment)
        self.assertEqual(booking.appointment.status, AppointmentStatus.scheduled)
        self.assertEqual(booking.appointment.consultation.beneficiary, self.patient)

        # It is now visible through the existing patient application's API.
        response = self.dashboard(self.patient)
        self.assertEqual(response.status_code, 200, response.content)
        body = response.json()

        self.assertEqual(
            [item["id"] for item in body["requests"]],
            [booking.id],
            "the request must be listed for the patient who made it",
        )

        # A request carries its own appointment, so the dashboard does not list
        # it twice under `appointments`. The banner is what the page renders.
        self.assertEqual(
            [item["id"] for item in body["appointments"]],
            [],
            "an appointment already carried by a request is not listed twice",
        )
        self.assertIsNotNone(body["next_appointment"])
        self.assertEqual(body["next_appointment"]["id"], booking.appointment.id)

    def test_another_patient_cannot_see_the_booking(self):
        """The booking is scoped to the patient who made it."""
        created = self.book()
        self.run_worker(Request.objects.get(pk=created.json()["id"]))

        body = self.dashboard(self.other_patient).json()

        self.assertEqual(body["requests"], [])
        self.assertEqual(body["appointments"], [])
        self.assertIsNone(body["next_appointment"])

    def test_the_appointment_records_the_selected_slot(self):
        created = self.book()
        booking = self.run_worker(Request.objects.get(pk=created.json()["id"]))

        appointment = booking.appointment
        self.assertEqual(appointment.scheduled_at, SLOT)
        self.assertEqual(appointment.end_expected_at, SLOT + timedelta(minutes=30))
        # The patient is an active participant, which is what the dashboard reads.
        participant = Participant.objects.get(
            appointment=appointment, user=self.patient
        )
        self.assertTrue(participant.is_active)
        self.assertTrue(participant.is_confirmed)

    def test_the_patient_is_not_required_to_be_verified_to_book(self):
        """The existing authorization rules, unchanged: any authenticated user may book."""
        self.patient.email_verified = False
        self.patient.save(update_fields=["email_verified"])

        created = self.book()

        self.assertEqual(created.status_code, 201, created.content)


class UnavailableSlotTest(BookingJourneyTestBase):
    def test_a_taken_slot_is_refused_by_the_worker(self):
        """Availability is decided by the worker, so the patient is told by status."""
        consultation = Consultation.objects.create(
            created_by=self.doctor, owned_by=self.doctor, title="Rival"
        )
        Appointment.objects.create(
            consultation=consultation,
            created_by=self.doctor,
            scheduled_at=SLOT,
            end_expected_at=SLOT + timedelta(minutes=30),
            status=AppointmentStatus.scheduled,
        )

        created = self.book()
        self.assertEqual(created.status_code, 201, created.content)

        booking = self.run_worker(Request.objects.get(pk=created.json()["id"]))
        self.assertEqual(booking.status, RequestStatus.refused)
        self.assertIsNone(booking.appointment)

        # No appointment exists for this patient, and none is advertised.
        self.assertEqual(
            Appointment.objects.filter(
                consultation__owned_by=self.doctor, participant__user=self.patient
            ).count(),
            0,
        )
        self.assertIsNone(self.dashboard(self.patient).json()["next_appointment"])

    def test_a_refused_booking_reaches_the_patient_as_refused(self):
        """A refusal is visible as such, not as a booking the patient can join."""
        # Outside the practitioner's working window, so nothing can be placed.
        outside = SLOT + timedelta(hours=6)
        response = self.book(payload=self.slot_payload(start=outside))
        self.assertEqual(response.status_code, 201, response.content)

        booking = self.run_worker(Request.objects.get(pk=response.json()["id"]))
        self.assertEqual(booking.status, RequestStatus.refused)

        body = self.dashboard(self.patient).json()
        self.assertIn(booking.id, [item["id"] for item in body["requests"]])
        self.assertNotIn(booking.id, [item["id"] for item in body["appointments"]])
        self.assertIsNone(body["next_appointment"])


# The concurrent race itself is covered by `tests_booking_concurrency`, which
# runs on a transaction-real tenant: Django's `TestCase` wraps each test in a
# rolled-back transaction, so a worker on its own connection cannot see the
# fixtures and the race cannot be reproduced here. What this module adds beyond
# that is the dashboard consequence, asserted below and in
# RegisteredPatientBookingTest.


class DuplicateSubmissionTest(BookingJourneyTestBase):
    def test_repeated_submissions_do_not_create_a_second_appointment(self):
        """The authenticated endpoint has no idempotency token: it is the
        availability check, at placement time, that keeps a second appointment
        from being made."""
        created = self.book()
        first = self.run_worker(Request.objects.get(pk=created.json()["id"]))
        self.assertIsNotNone(first.appointment)

        again = self.book()
        self.assertEqual(again.status_code, 201, again.content)
        second = self.run_worker(Request.objects.get(pk=again.json()["id"]))

        self.assertEqual(Request.objects.count(), 2)
        self.assertEqual(
            Request.objects.filter(status=RequestStatus.accepted).count(),
            1,
        )
        self.assertIsNone(second.appointment)
        self.assertEqual(
            Appointment.objects.filter(
                consultation__owned_by=self.doctor, scheduled_at=SLOT
            ).count(),
            1,
        )

        # The patient application lists both submissions, one accepted and one
        # refused, and advertises only the accepted one's appointment.
        body = self.dashboard(self.patient).json()
        listed = {item["id"]: item["status"] for item in body["requests"]}
        self.assertEqual(listed[first.id], RequestStatus.accepted)
        self.assertEqual(listed[second.id], RequestStatus.refused)
        self.assertEqual(body["next_appointment"]["id"], first.appointment.id)
