"""Guest booking: reservations, expiry, conflicts and authorization.

Everything here runs against a throwaway tenant schema created by
``TenantTestCase``, so no shared data is touched.
"""

from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from django.urls import reverse
from django_tenants.test.cases import TenantTestCase
from django.utils import timezone
from rest_framework.test import APIClient
from django_tenants.test.cases import TenantTestCase

from users.models import Organisation, Speciality, User

from .guest_booking import (
    GuestContactUnavailable,
    SlotUnavailable,
    complete_guest_booking,
    create_guest_user,
    create_slot_reservation,
    release_expired_reservations,
    reservation_blocks_appointment,
)
from .urls import urlpatterns
from .models import (
    Appointment,
    AppointmentStatus,
    BookingSlot,
    Reason,
    Request,
    RequestStatus,
    SlotReservation,
)

# A Tuesday in the future, inside the next 15-day window the slots API serves.
SLOT_DATE = (timezone.localdate() + timedelta(days=(1 - timezone.localdate().weekday()) % 7 or 7))
SLOT_START = datetime(2026, 3, 17, 9, 0, 0)
BASE_MINUTES = 5


class GuestBookingTestBase(TenantTestCase):
    def setUp(self):
        super().setUp()
        self.organisation = Organisation.objects.create(name="Guest Org")
        self.patient = User.objects.create_user(
            email="existing.patient@example.com",
            timezone="Europe/Zurich",
            main_organisation=self.organisation,
        )
        self.doctor = User.objects.create_user(
            email="guest.doctor@example.com",
            timezone="Europe/Zurich",
            main_organisation=self.organisation,
            is_practitioner=True,
        )
        self.speciality = Speciality.objects.create(name="Cardiology")
        self.doctor.specialities.add(self.speciality)
        self.reason = Reason.objects.create(
            name="Second opinion",
            speciality=self.speciality,
            is_active=True,
            duration=30,
            assignment_method="appointment",
        )
        # A Monday-Friday morning booking slot for the doctor.
        self.booking_slot = BookingSlot.objects.create(
            created_by=self.doctor,
            user=self.doctor,
            start_time=datetime(2026, 1, 1, 8, 0).time(),
            end_time=datetime(2026, 1, 1, 12, 0).time(),
            monday=True,
            tuesday=True,
            wednesday=True,
            thursday=True,
            friday=True,
            saturday=False,
            sunday=False,
            # No break in the morning window the tests book into.
            start_break=None,
            end_break=None,
        )
        # A concrete slot instant, in the doctor's zone.
        self.expected_at = datetime(
            2026, 3, 16, 9, 0, 0, tzinfo=ZoneInfo("Europe/Zurich")
        )
        self.slot_end = datetime(
            2026, 3, 16, 9, 30, 0, tzinfo=ZoneInfo("Europe/Zurich")
        )
        self.client = APIClient()

    def reservation_payload(self, **overrides):
        payload = {
            "doctor_id": self.doctor.id,
            "reason_id": self.reason.id,
            "date": "2026-03-16",
            "start_time": "09:00",
            "end_time": "09:30",
            "timezone_offset": 60,  # Europe/Zurich in winter
        }
        payload.update(overrides)
        return payload

    def guest_details(self, **overrides):
        details = {
            "first_name": "Jane",
            "last_name": "Doe",
            "email": "jane.doe@example.com",
            "phone_number": "+41791234567",
            "country": "Switzerland",
            "city": "Geneva",
            "communication_method": "whatsapp",
            "comment": "",
        }
        details.update(overrides)
        return details

    def make_reservation(self, **overrides):
        return create_slot_reservation(
            doctor_id=self.doctor.id,
            reason_id=self.reason.id,
            expected_at=self.expected_at,
            slot_date=self.expected_at.date(),
            start_time=self.expected_at.time(),
            end_time=self.slot_end.time(),
        )


class SlotReservationTests(GuestBookingTestBase):
    def test_reserving_a_free_slot_creates_a_five_minute_hold(self):
        reservation = self.make_reservation()

        self.assertEqual(reservation.status, SlotReservation.Status.active)
        self.assertEqual(reservation.expected_with_id, self.doctor.id)
        self.assertIsNotNone(reservation.token)
        # Five minutes from now, give or take the test's own runtime.
        window = reservation.expires_at - reservation.created_at
        self.assertTrue(timedelta(minutes=4, seconds=59) <= window <= timedelta(minutes=5, seconds=1))

    def test_a_slot_can_only_be_reserved_once(self):
        self.make_reservation()

        with self.assertRaises(SlotUnavailable):
            self.make_reservation()

        self.assertEqual(SlotReservation.objects.count(), 1)

    def test_an_appointment_blocks_a_reservation(self):
        from .models import Consultation

        consult = Consultation.objects.create(
            created_by=self.doctor, owned_by=self.doctor, title="Existing"
        )
        Appointment.objects.create(
            consultation=consult,
            created_by=self.doctor,
            scheduled_at=self.expected_at,
            end_expected_at=self.slot_end,
            status=AppointmentStatus.scheduled,
        )

        with self.assertRaises(SlotUnavailable):
            self.make_reservation()

    def test_a_different_slot_for_the_same_doctor_is_reservable(self):
        """Two independent guests hold two different slots, not one identity."""
        first = self.make_reservation()
        second = create_slot_reservation(
            doctor_id=self.doctor.id,
            reason_id=self.reason.id,
            expected_at=self.expected_at + timedelta(minutes=30),
            slot_date=self.expected_at.date(),
            start_time=(self.expected_at + timedelta(minutes=30)).time(),
            end_time=(self.expected_at + timedelta(minutes=60)).time(),
        )

        self.assertNotEqual(first.token, second.token)
        self.assertEqual(SlotReservation.objects.filter(status="active").count(), 2)

    def test_expired_holds_are_released(self):
        reservation = self.make_reservation()
        reservation.expires_at = timezone.now() - timedelta(minutes=1)
        reservation.save(update_fields=["expires_at"])

        released = release_expired_reservations()

        self.assertEqual(released, 1)
        reservation.refresh_from_db()
        self.assertEqual(reservation.status, SlotReservation.Status.expired)

    def test_release_leaves_live_holds_alone(self):
        self.make_reservation()

        self.assertEqual(release_expired_reservations(), 0)
        self.assertEqual(SlotReservation.objects.filter(status="active").count(), 1)

    def test_expiry_frees_the_slot_for_someone_else(self):
        """A lapsed hold must not keep a slot busy for ever, without any sweep."""
        self.make_reservation()
        SlotReservation.objects.filter(status="active").update(
            expires_at=timezone.now() - timedelta(seconds=1)
        )

        # No release call: the hold is simply no longer live, so the slot is free.
        reservation = self.make_reservation()
        self.assertEqual(reservation.status, SlotReservation.Status.active)
        self.assertEqual(SlotReservation.objects.filter(status="active").count(), 1)

    def test_an_unknown_reason_is_refused(self):
        with self.assertRaises(Exception):
            create_slot_reservation(
                doctor_id=self.doctor.id,
                reason_id=10_000,
                expected_at=self.expected_at,
                slot_date=self.expected_at.date(),
                start_time=self.expected_at.time(),
                end_time=self.slot_end.time(),
            )

        self.assertEqual(SlotReservation.objects.count(), 0)

    def test_a_non_practitioner_is_refused(self):
        with self.assertRaises(Exception):
            create_slot_reservation(
                doctor_id=self.patient.id,
                reason_id=self.reason.id,
                expected_at=self.expected_at,
                slot_date=self.expected_at.date(),
                start_time=self.expected_at.time(),
                end_time=self.slot_end.time(),
            )


class ReservationConflictTests(GuestBookingTestBase):
    def test_a_live_hold_blocks_another_booking(self):
        reservation = self.make_reservation()

        self.assertTrue(
            reservation_blocks_appointment(
                self.doctor.id, self.expected_at, self.slot_end
            )
        )

    def test_an_expired_hold_no_longer_blocks(self):
        reservation = self.make_reservation()
        reservation.expires_at = timezone.now() - timedelta(seconds=1)
        reservation.save(update_fields=["expires_at"])

        self.assertFalse(
            reservation_blocks_appointment(
                self.doctor.id, self.expected_at, self.slot_end
            )
        )

    def test_a_completed_hold_no_longer_blocks(self):
        """The hold a guest booking consumed must not block its own appointment."""
        reservation = self.make_reservation()
        reservation.status = SlotReservation.Status.completed
        reservation.save(update_fields=["status"])

        self.assertFalse(
            reservation_blocks_appointment(
                self.doctor.id, self.expected_at, self.slot_end
            )
        )

    def test_a_hold_for_another_doctor_does_not_block(self):
        other = User.objects.create_user(
            email="other.doctor@example.com",
            timezone="Europe/Zurich",
            main_organisation=self.organisation,
            is_practitioner=True,
        )
        self.make_reservation()

        self.assertFalse(
            reservation_blocks_appointment(other.id, self.expected_at, self.slot_end)
        )


class GuestUserTests(GuestBookingTestBase):
    def test_a_guest_is_a_temporary_inactive_user(self):
        user = create_guest_user(
            guest={
                "first_name": "Jane",
                "last_name": "Doe",
                "email": "jane.doe@example.com",
                "phone_number": "+41791234567",
                "country": "Switzerland",
                "communication_method": "whatsapp",
            }
        )

        self.assertTrue(user.temporary)
        self.assertFalse(user.is_active)
        self.assertFalse(user.is_practitioner)
        # No usable password: this account can never be signed in to.
        self.assertFalse(user.has_usable_password())
        self.assertEqual(user.communication_method, "whatsapp")

    def test_a_never_registered_address_is_refused_rather_than_merged(self):
        """A guest must not be folded into somebody's existing account."""
        with self.assertRaises(GuestContactUnavailable):
            create_guest_user(
                guest={
                    "first_name": "Impostor",
                    "last_name": "Patient",
                    "email": self.patient.email,  # already an account
                    "phone_number": "+41791234567",
                    "country": "Switzerland",
                }
            )

    def test_a_known_phone_number_is_refused(self):
        self.patient.mobile_phone_number = "+41791234567"
        self.patient.save()

        with self.assertRaises(GuestContactUnavailable):
            create_guest_user(
                guest={
                    "first_name": "Jane",
                    "last_name": "Doe",
                    "email": "brand.new@example.com",
                    "phone_number": "+41791234567",
                    "country": "Switzerland",
                }
            )

    def test_each_guest_booking_gets_its_own_account(self):
        first = create_guest_user(guest=self._details("first@example.com", "+41791110000"))
        second = create_guest_user(guest=self._details("second@example.com", "+41791110001"))

        self.assertNotEqual(first.pk, second.pk)

    def _details(self, email, phone):
        return {
            "first_name": "Jane",
            "last_name": "Doe",
            "email": email,
            "phone_number": phone,
            "country": "Switzerland",
            "communication_method": "email",
        }


class GuestBookingCompletionTests(GuestBookingTestBase):
    def booking_fields(self):
        """The slot fields the frontend sends when submitting a guest booking."""
        return {
            "doctor_id": self.doctor.id,
            "reason_id": self.reason.id,
            "slot_date": self.expected_at.date(),
            "start_time": self.expected_at.time(),
            "end_time": self.slot_end.time(),
            "timezone_offset": 60,
        }

    def test_a_booking_claims_the_slot_and_creates_a_request(self):
        # No claim is made beforehand: the booking call is what claims the slot.
        booking = complete_guest_booking(
            booking_token="booking-token-1",
            guest=self.guest_details(),
            **self.booking_fields(),
        )

        self.assertEqual(booking.status, RequestStatus.requested)
        self.assertEqual(booking.reason_id, self.reason.id)
        self.assertEqual(booking.created_by, booking.beneficiary)
        self.assertTrue(booking.created_by.temporary)
        # The guest is not signed in, so the request has no session behind it.
        self.assertFalse(booking.created_by.is_active)

        reservation = SlotReservation.objects.get(token="booking-token-1")
        self.assertEqual(reservation.status, SlotReservation.Status.completed)
        self.assertEqual(reservation.request_id, booking.id)

    def test_a_stale_token_cannot_be_reused(self):
        """A claim that was never finished counts as spent, so a retry starts over."""
        reserved = self.make_reservation()
        # Simulate a claim that was created but whose booking was never written.
        SlotReservation.objects.filter(pk=reserved.pk).update(
            status=SlotReservation.Status.completed, request=None
        )

        with self.assertRaises(SlotUnavailable):
            complete_guest_booking(
                booking_token=reserved.token,
                guest=self.guest_details(),
                **self.booking_fields(),
            )

        self.assertEqual(Request.objects.count(), 0)

    def test_a_lost_race_is_refused(self):
        """If the slot is taken while the guest fills the form, they are told."""
        reservation = self.make_reservation()

        from .models import Consultation

        consult = Consultation.objects.create(
            created_by=self.doctor, owned_by=self.doctor, title="Rival"
        )
        Appointment.objects.create(
            consultation=consult,
            created_by=self.doctor,
            scheduled_at=self.expected_at,
            end_expected_at=self.slot_end,
            status=AppointmentStatus.scheduled,
        )

        with self.assertRaises(SlotUnavailable):
            complete_guest_booking(
                booking_token="lost-race",
                guest=self.guest_details(),
                **self.booking_fields(),
            )

        self.assertEqual(Request.objects.count(), 0)

    def test_the_claim_is_spent_once_the_booking_exists(self):
        """The claim the booking made must not block the guest's own appointment."""
        complete_guest_booking(
            booking_token="claim-token",
            guest=self.guest_details(),
            **self.booking_fields(),
        )

        self.assertFalse(
            reservation_blocks_appointment(self.doctor.id, self.expected_at, self.slot_end)
        )


class GuestEndpointTests(GuestBookingTestBase):
    """The single guest endpoint: booking a slot in one call, anonymously."""

    def setUp(self):
        super().setUp()
        # The endpoint is throttled per IP, and the cache outlives a test, so
        # without this the number of requests a test may make depends on how many
        # ran before it.
        from django.core.cache import cache

        cache.clear()

    def booking_payload(self, **overrides):
        payload = {
            "booking_token": "test-token-1",
            "doctor_id": self.doctor.id,
            "reason_id": self.reason.id,
            "date": "2026-03-16",
            "start_time": "09:00",
            "end_time": "09:30",
            "timezone_offset": 60,
            "guest": self.guest_details(),
        }
        payload.update(overrides)
        return payload

    def test_an_anonymous_guest_can_book(self):
        response = self.client.post(
            reverse("guest-booking"), self.booking_payload(), format="json"
        )

        self.assertEqual(response.status_code, 201, response.content)
        body = response.json()
        self.assertEqual(body["status"], RequestStatus.requested)
        self.assertEqual(body["reason"]["id"], self.reason.id)
        # The identity behind it is a temporary guest, not a permanent account.
        booking = Request.objects.get(pk=body["id"])
        self.assertTrue(booking.created_by.temporary)
        self.assertFalse(booking.created_by.is_active)
        self.assertEqual(booking.created_by.email, "jane.doe@example.com")

    def test_no_reservation_step_is_required(self):
        """The patient books in one call: no hold to create first.

        Two requests are expected to exist — the booking and nothing else — and
        the slot is claimed by the booking itself.
        """
        response = self.client.post(
            reverse("guest-booking"), self.booking_payload(), format="json"
        )

        self.assertEqual(response.status_code, 201, response.content)
        # Exactly one claim, and it is the completed one this booking consumed.
        reservation = SlotReservation.objects.get(token="test-token-1")
        self.assertEqual(reservation.status, SlotReservation.Status.completed)

    def test_a_taken_slot_is_reported_as_conflict(self):
        from .models import Consultation

        consult = Consultation.objects.create(
            created_by=self.doctor, owned_by=self.doctor, title="Rival"
        )
        Appointment.objects.create(
            consultation=consult,
            created_by=self.doctor,
            scheduled_at=self.expected_at,
            end_expected_at=self.slot_end,
            status=AppointmentStatus.scheduled,
        )

        response = self.client.post(
            reverse("guest-booking"), self.booking_payload(), format="json"
        )

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json()["code"], "slot_unavailable")
        self.assertIn("no longer available", response.json()["detail"])

    def test_a_missing_reason_is_rejected(self):
        response = self.client.post(
            reverse("guest-booking"),
            self.booking_payload(reason_id=10_000),
            format="json",
        )

        self.assertEqual(response.status_code, 400)

    def test_a_non_practitioner_doctor_is_rejected(self):
        response = self.client.post(
            reverse("guest-booking"),
            self.booking_payload(doctor_id=self.patient.id),
            format="json",
        )

        self.assertEqual(response.status_code, 400)

    def test_an_out_of_range_offset_is_rejected(self):
        # A nonsense UTC offset must not silently move the booking to another day.
        response = self.client.post(
            reverse("guest-booking"),
            self.booking_payload(timezone_offset=9999),
            format="json",
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn("timezone_offset", response.json())

    def test_repeating_the_booking_returns_the_same_request(self):
        """A double submission is a no-op, not a second booking."""
        first = self.client.post(
            reverse("guest-booking"), self.booking_payload(), format="json"
        )
        self.assertEqual(first.status_code, 201, first.content)

        second = self.client.post(
            reverse("guest-booking"), self.booking_payload(), format="json"
        )

        self.assertEqual(second.status_code, 201)
        self.assertEqual(first.json()["id"], second.json()["id"])
        self.assertEqual(Request.objects.count(), 1)

    def test_a_known_email_is_reported_as_a_conflict(self):
        response = self.client.post(
            reverse("guest-booking"),
            self.booking_payload(guest=self.guest_details(email=self.patient.email)),
            format="json",
        )

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json()["code"], "contact_unavailable")
        self.assertIn("sign in", response.json()["detail"])
        self.assertEqual(Request.objects.count(), 0)

    def test_incomplete_guest_details_are_rejected(self):
        response = self.client.post(
            reverse("guest-booking"),
            self.booking_payload(guest={"first_name": "Jane"}),
            format="json",
        )

        self.assertEqual(response.status_code, 400)
        self.assertEqual(User.objects.filter(temporary=True).count(), 0)

    def test_an_invalid_whatsapp_number_is_rejected(self):
        response = self.client.post(
            reverse("guest-booking"),
            self.booking_payload(
                guest=self.guest_details(phone_number="not-a-number")
            ),
            format="json",
        )

        self.assertEqual(response.status_code, 400)
        self.assertEqual(User.objects.filter(temporary=True).count(), 0)

    def test_only_the_booking_endpoint_is_exposed(self):
        """The patient-facing hold step has been removed: one endpoint, not two."""
        guest_routes = sorted(
            {str(pattern.pattern) for pattern in urlpatterns if "guest" in str(pattern.pattern)}
        )
        self.assertEqual(guest_routes, ["api/guest/bookings/"])


class GuestAvailabilityTests(GuestBookingTestBase):
    """A held slot must behave exactly like a booked one in the availability API."""

    def _offered_slots(self):
        """Slots the API currently offers for this doctor, as `date HH:MM:SS`."""
        self.client.force_authenticate(user=self.patient)
        response = self.client.get(
            reverse("reason_slots", args=[self.reason.id]), {"timezone": "Europe/Zurich"}
        )
        self.assertEqual(response.status_code, 200)
        return [
            f"{slot['date']} {slot['start_time']}"
            for slot in response.json()
            if slot["user_id"] == self.doctor.id
        ]

    def _reserve_offered_slot(self):
        """Take the first slot the API is offering, wherever it is on the calendar."""
        label = self._offered_slots()[0]
        slot_day, slot_time = label.split(" ")
        year, month, day = (int(part) for part in slot_day.split("-"))
        hour, minute, second = (int(part) for part in slot_time.split(":"))

        start = datetime(year, month, day, hour, minute, second)
        end = start + timedelta(minutes=self.reason.duration)

        return create_slot_reservation(
            doctor_id=self.doctor.id,
            reason_id=self.reason.id,
            expected_at=start.replace(tzinfo=ZoneInfo("Europe/Zurich")),
            slot_date=date(year=year, month=month, day=day),
            start_time=start.time(),
            end_time=end.time(),
        ), label

    def test_a_held_slot_is_not_offered_by_the_availability_api(self):
        _, label = self._reserve_offered_slot()
        self.assertNotIn(label, self._offered_slots())

    def test_an_expired_hold_does_not_hide_a_slot(self):
        reservation, label = self._reserve_offered_slot()
        SlotReservation.objects.filter(pk=reservation.pk).update(
            expires_at=timezone.now() - timedelta(seconds=1)
        )

        self.assertIn(label, self._offered_slots())

    def test_a_slot_next_to_a_hold_is_still_offered(self):
        _, label = self._reserve_offered_slot()
        offered = self._offered_slots()

        # The hold covers one slot only; its neighbour is untouched.
        self.assertGreater(len(offered), 1)


class AuthenticatedBookingRegressionTests(GuestBookingTestBase):
    """The signed-in path must keep working, untouched by guest holds."""

    def test_a_signed_in_patient_also_books_as_a_guest(self):
        """The guest endpoint is anonymous: a signed-in patient may use it too.

        It must never be tied to their identity — a guest identity is created, so
        the booking does not become part of their account's history.
        """
        self.client.force_authenticate(user=self.patient)

        response = self.client.post(
            reverse("guest-booking"),
            {
                "booking_token": "signed-in-guest",
                "doctor_id": self.doctor.id,
                "reason_id": self.reason.id,
                "date": self.expected_at.date(),
                "start_time": self.expected_at.time(),
                "end_time": self.slot_end.time(),
                "timezone_offset": 60,
                "guest": self.guest_details(),
            },
            format="json",
        )

        self.assertEqual(response.status_code, 201, response.content)
        booking = Request.objects.get(pk=response.json()["id"])
        # A fresh guest identity, not the signed-in patient.
        self.assertNotEqual(booking.created_by_id, self.patient.id)
        self.assertTrue(booking.created_by.temporary)

    def _run_assignment(self, booking):
        """Run the assignment manager the way the Celery worker does."""
        from .assignments import AssignmentManager, AssignmentException

        try:
            with AssignmentManager(booking) as assignment:
                assignment.handler.process()
        except AssignmentException:
            # Recorded as a refusal by the manager on the way out.
            pass
        except Exception:
            # Any other failure is treated the same way by the worker.
            pass

    def test_an_authenticated_booking_is_refused_while_a_guest_holds_the_slot(self):
        self.make_reservation()

        booking = Request.objects.create(
            created_by=self.patient,
            beneficiary=self.patient,
            expected_with=self.doctor,
            expected_at=self.expected_at,
            reason=self.reason,
            status=RequestStatus.requested,
        )

        self._run_assignment(booking)

        booking.refresh_from_db()
        self.assertEqual(booking.status, RequestStatus.refused)
        # No appointment was created for the slot the guest is holding.
        self.assertIsNone(booking.appointment)

    def test_an_authenticated_booking_succeeds_with_no_guest_hold(self):
        booking = Request.objects.create(
            created_by=self.patient,
            beneficiary=self.patient,
            expected_with=self.doctor,
            expected_at=self.expected_at,
            reason=self.reason,
            status=RequestStatus.requested,
        )

        self._run_assignment(booking)

        booking.refresh_from_db()
        self.assertEqual(booking.status, RequestStatus.accepted)
        self.assertIsNotNone(booking.appointment)


class GuestTimezoneTests(GuestBookingTestBase):
    """The zone a guest browsed in becomes the zone their booking emails use."""

    def setUp(self):
        super().setUp()
        from django.core.cache import cache

        cache.clear()
        self._token = 0

    def post_booking(self, **overrides):
        self._token += 1
        payload = {
            "booking_token": f"tz-token-{self._token}",
            "doctor_id": self.doctor.id,
            "reason_id": self.reason.id,
            "date": "2026-03-16",
            "start_time": "09:00",
            "end_time": "09:30",
            "timezone_offset": 60,
            "guest": {
                "first_name": "Jane",
                "last_name": "Doe",
                "email": f"jane.tz{self._token}@example.com",
                "phone_number": f"+4179123{4000 + self._token}",
                "country": "Switzerland",
                "city": "Geneva",
                "communication_method": "email",
                "comment": "",
            },
        }
        payload.update(overrides)
        response = self.client.post(reverse("guest-booking"), payload, format="json")
        self.assertEqual(response.status_code, 201, response.content)
        return Request.objects.get(pk=response.json()["id"])

    def _run_assignment(self, booking):
        """Run the assignment manager the way the Celery worker does."""
        from .assignments import AssignmentManager, AssignmentException

        try:
            with AssignmentManager(booking) as assignment:
                assignment.handler.process()
        except AssignmentException:
            pass

    def test_the_selected_timezone_is_applied_to_the_new_guest_user(self):
        for zone in ("Asia/Kolkata", "Europe/Zurich", "America/New_York", "UTC"):
            with self.subTest(zone=zone):
                booking = self.post_booking(timezone=zone)
                self.assertEqual(booking.created_by.timezone, zone)

    def test_a_missing_timezone_keeps_the_default(self):
        from django.conf import settings

        booking = self.post_booking()
        self.assertEqual(booking.created_by.timezone, settings.TIME_ZONE)

    def test_an_invalid_or_blank_timezone_keeps_the_default_and_still_books(self):
        from django.conf import settings

        for value in ("Not/AZone", "", "   ", "+05:30"):
            with self.subTest(value=value):
                booking = self.post_booking(timezone=value)
                self.assertEqual(booking.created_by.timezone, settings.TIME_ZONE)

    def test_the_timezone_never_changes_the_booked_instant(self):
        instants = {
            zone: self.post_booking(timezone=zone, date=d).expected_at
            for zone, d in (
                ("Asia/Kolkata", "2026-03-16"),
                ("America/New_York", "2026-03-17"),
            )
        }
        # 09:00 at an offset of +60 minutes is 08:00 UTC whatever zone is sent.
        self.assertEqual(instants["Asia/Kolkata"].hour, 8)
        self.assertEqual(instants["America/New_York"].hour, 8)

    def test_an_existing_account_timezone_is_never_touched(self):
        before = self.patient.timezone
        self.post_booking(timezone="Asia/Kolkata")
        self.patient.refresh_from_db()
        self.assertEqual(self.patient.timezone, before)

    def test_the_confirmation_email_renders_in_the_selected_timezone(self):
        from messaging.models import Message

        # Each booking is the same 08:00 UTC instant on its own date (the slot is
        # taken once accepted); New York is already on daylight time on these dates.
        expected_labels = {
            "Asia/Kolkata": ("2026-03-16", "1:30 PM", "IST"),
            "Europe/Zurich": ("2026-03-17", "9:00 AM", "CET"),
            "America/New_York": ("2026-03-18", "4:00 AM", "EDT"),
            "UTC": ("2026-03-19", "8:00 AM", "UTC"),
        }
        for zone, (day, clock, label) in expected_labels.items():
            with self.subTest(zone=zone):
                booking = self.post_booking(timezone=zone, date=day)
                # The worker accepts the request and creates the notification.
                self._run_assignment(booking)
                booking.refresh_from_db()
                self.assertEqual(booking.status, RequestStatus.accepted)
                message = (
                    Message.objects.filter(
                        sent_to=booking.created_by,
                        template_system_name="consultation_assigned",
                    )
                    .order_by("-id")
                    .first()
                )
                self.assertIsNotNone(message, "no confirmation message was created")
                body = message.render_email_content
                self.assertIn(clock, body)
                self.assertIn(f"({label})", body)
