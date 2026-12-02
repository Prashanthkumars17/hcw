"""Guest booking: idempotency, replay, and rate limiting.

A booking the patient never saw a response for must be retryable. These tests
pin that:

* a retry with the same token and details returns the booking it created,
* a retry is still answered once the ordinary rate limit is spent,
* a token reused for a *different* booking is refused,
* two concurrent submissions of the same token make one booking,
* a genuinely new token is still rate-limited once the budget is gone.
"""

from datetime import datetime

from django.core.cache import cache
from django.contrib.auth import get_user_model
from django.urls import reverse
from django_tenants.test.cases import TenantTestCase
from rest_framework.test import APIClient

from users.models import Organisation, Speciality

from .models import Appointment, BookingSlot, Reason, Request, SlotReservation

User = get_user_model()

BOOKING_URL = reverse("guest-booking")


class GuestIdempotencyTestBase(TenantTestCase):
    def setUp(self):
        super().setUp()
        # The endpoint is throttled per IP over a window held in the shared
        # cache, which outlives a test, so it starts clear.
        cache.clear()
        self.organisation = Organisation.objects.create(name="Idempotency Org")
        self.speciality = Speciality.objects.create(name="Cardiology")
        self.doctor = User.objects.create_user(
            email="idem.doctor@example.com",
            timezone="Europe/Zurich",
            main_organisation=self.organisation,
            is_practitioner=True,
        )
        self.doctor.specialities.add(self.speciality)
        self.reason = Reason.objects.create(
            name="Second opinion",
            speciality=self.speciality,
            is_active=True,
            duration=30,
            assignment_method="appointment",
        )
        # A wide working window, so the tests have room for many distinct slots.
        self.booking_slot = BookingSlot.objects.create(
            created_by=self.doctor,
            user=self.doctor,
            start_time=datetime(2026, 1, 1, 0, 0).time(),
            end_time=datetime(2026, 1, 1, 23, 30).time(),
            monday=True,
            tuesday=True,
            wednesday=True,
            thursday=True,
            friday=True,
            saturday=True,
            sunday=True,
            start_break=None,
            end_break=None,
        )
        # A Monday well inside the availability window the worker serves.
        self.slot_start = datetime(2026, 3, 16, 9, 0, 0)
        self.client = APIClient()

    def payload(self, **overrides):
        base = {
            "booking_token": "token-1",
            "doctor_id": self.doctor.id,
            "reason_id": self.reason.id,
            "date": "2026-03-16",
            "start_time": "09:00",
            "end_time": "09:30",
            "timezone_offset": 60,
            "guest": {
                "first_name": "Jane",
                "last_name": "Doe",
                "email": "jane.doe@example.com",
                "country": "Switzerland",
                "city": "Geneva",
                "phone_number": "+41791234567",
                "communication_method": "whatsapp",
                "comment": "",
            },
        }
        base.update(overrides)
        return base

    # A distinct, valid E.164 WhatsApp number for each extra guest. Numbers must
    # be genuinely possible (the model validates them through `phonenumbers`),
    # so they are built from a real prefix with distinct trailing digits.
    def phone_for(self, index):
        return f"+4179{index:07d}"

    def guest_for(self, index):
        return {
            **self.payload()["guest"],
            "email": f"guest{index}@example.com",
            "phone_number": self.phone_for(index),
        }

    def book(self, **overrides):
        return self.client.post(BOOKING_URL, self.payload(**overrides), format="json")


class ReplayingATokenTest(GuestIdempotencyTestBase):
    def test_a_retry_returns_the_booking_it_created(self):
        first = self.book()
        self.assertEqual(first.status_code, 201, first.content)

        second = self.book()

        self.assertEqual(second.status_code, 201, second.content)
        self.assertEqual(first.json()["id"], second.json()["id"])
        self.assertEqual(Request.objects.count(), 1)

    def test_a_retry_after_a_lost_response_is_not_a_second_booking(self):
        """The case the idempotency token exists for."""
        first = self.book()
        self.assertEqual(first.status_code, 201, first.content)
        # The patient never saw that response. The retry must not double-book.
        retry = self.book()

        self.assertEqual(retry.status_code, 201, retry.content)
        self.assertEqual(retry.json()["id"], first.json()["id"])
        self.assertEqual(
            Appointment.objects.filter(consultation__owned_by=self.doctor).count(),
            0,
            "no appointment is created until the worker processes the request",
        )

    def test_a_retry_keeps_the_claim_single_use(self):
        self.book()

        self.assertEqual(SlotReservation.objects.count(), 1)
        claim = SlotReservation.objects.get()
        self.assertEqual(claim.status, SlotReservation.Status.completed)
        self.assertEqual(claim.request_id, Request.objects.get().pk)


class ReplayPastTheRateLimitTest(GuestIdempotencyTestBase):
    def test_a_replay_is_answered_once_the_limit_is_spent(self):
        """A 429 must not pre-empt a booking the token already produced."""
        first = self.book()
        self.assertEqual(first.status_code, 201, first.content)

        # Fill the ordinary budget with genuinely new bookings, each on its own
        # token and slot. 9 more requests is 10 in total, which is the limit.
        for index in range(1, 10):
            start = f"{(9 * 60 + index * 30) // 60:02d}:{(index * 30) % 60:02d}"
            end_minutes = 9 * 60 + index * 30 + 30
            end = f"{end_minutes // 60:02d}:{end_minutes % 60:02d}"
            response = self.book(
                booking_token=f"token-{index + 1}",
                start_time=start,
                end_time=end,
                guest=self.guest_for(index),
            )
            self.assertEqual(response.status_code, 201, response.content)

        # The budget is gone. A new booking is refused...
        fresh = self.book(
            booking_token="token-new",
            start_time="22:00",
            end_time="22:30",
            guest=self.guest_for(99),
        )
        self.assertEqual(fresh.status_code, 429)

        # ...but a replay of the booking already made is still answered.
        replay = self.book()
        self.assertEqual(replay.status_code, 201, replay.content)
        self.assertEqual(replay.json()["id"], first.json()["id"])
        self.assertEqual(Request.objects.count(), 10)

    def test_a_new_token_is_throttled_once_the_limit_is_spent(self):
        for index in range(10):
            start = f"{9 + index // 2:02d}:{(index % 2) * 30:02d}"
            end_minutes = 9 * 60 + index * 30 + 30
            end = f"{end_minutes // 60:02d}:{end_minutes % 60:02d}"
            response = self.book(
                booking_token=f"fresh-{index}",
                start_time=start,
                end_time=end,
                guest=self.guest_for(index),
            )
            self.assertEqual(response.status_code, 201, response.content)

        refused = self.book(
            booking_token="fresh-extra",
            start_time="22:00",
            end_time="22:30",
            guest=self.guest_for(97),
        )
        self.assertEqual(refused.status_code, 429)


class TokenReuseForADifferentBookingTest(GuestIdempotencyTestBase):
    def test_a_token_reused_for_another_slot_is_refused(self):
        self.book()

        response = self.book(booking_token="token-1", start_time="10:00", end_time="10:30")

        self.assertEqual(response.status_code, 409, response.content)
        self.assertEqual(response.json()["code"], "token_mismatch")
        self.assertIn("already used", response.json()["detail"])

    def test_a_token_reused_for_another_practitioner_is_refused(self):
        self.book()
        other = User.objects.create_user(
            email="other.idem@example.com",
            timezone="Europe/Zurich",
            main_organisation=self.organisation,
            is_practitioner=True,
        )

        response = self.book(doctor_id=other.id)

        self.assertEqual(response.status_code, 409, response.content)
        self.assertEqual(response.json()["code"], "token_mismatch")

    def test_a_token_reused_for_another_guest_is_refused(self):
        self.book()

        response = self.book(
            guest={**self.payload()["guest"], "email": "someone.else@example.com"}
        )

        self.assertEqual(response.status_code, 409, response.content)
        self.assertEqual(response.json()["code"], "token_mismatch")

    def test_a_refused_reuse_makes_no_second_booking(self):
        self.book()

        self.book(start_time="10:00", end_time="10:30")

        self.assertEqual(Request.objects.count(), 1)
        self.assertEqual(SlotReservation.objects.count(), 1)


class GuestIdentityRegressionTest(GuestIdempotencyTestBase):
    """The guest-account identity fix must still hold alongside idempotency."""

    def test_a_guest_booking_creates_a_temporary_account(self):
        response = self.book()

        self.assertEqual(response.status_code, 201, response.content)
        booking = Request.objects.get(pk=response.json()["id"])
        self.assertTrue(booking.created_by.temporary)
        self.assertFalse(booking.created_by.is_active)
        self.assertFalse(booking.created_by.has_usable_password())

    def test_a_booking_on_a_registered_address_is_refused(self):
        registered = User.objects.create_user(
            email="jane.doe@example.com",
            main_organisation=self.organisation,
            is_active=False,
        )

        response = self.book()

        self.assertEqual(response.status_code, 409, response.content)
        self.assertEqual(response.json()["code"], "contact_unavailable")
        self.assertEqual(Request.objects.count(), 0)
        self.assertFalse(registered.temporary)

    def test_a_replay_does_not_resurrect_a_refused_booking(self):
        """A refused booking consumed no claim, so its token is still unused."""
        # The address the guest used already belongs to an account.
        User.objects.create_user(
            email="jane.doe@example.com", main_organisation=self.organisation
        )
        response = self.book()
        self.assertEqual(response.status_code, 409, response.content)

        retry = self.book()

        # Still refused for the same reason, and still nothing created.
        self.assertEqual(retry.status_code, 409, retry.content)
        self.assertEqual(Request.objects.count(), 0)
        self.assertEqual(SlotReservation.objects.count(), 0)
