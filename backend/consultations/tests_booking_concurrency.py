"""Competing bookings for the same practitioner must not overlap.

Availability is decided by a SELECT and acted on by an INSERT, so a regression
here is a race that only appears under real concurrency. A sequential test cannot
expose it: each one commits before the next starts, so the second always sees the
first's appointment.

These tests therefore run bookings in parallel, each on its own database
connection, against a real Postgres. They use ``TransactionTestCase`` rather than
``TestCase`` on purpose: ``TestCase`` wraps each test in a transaction that is
rolled back, so a fixture written on the main connection is invisible to a worker
connection, and an availability check would see no booking slot at all and refuse
every booking for the wrong reason.
"""

import secrets
import threading
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from django.contrib.auth import get_user_model
from django.db import OperationalError, connection
from django.test import TransactionTestCase
from django.utils import timezone
from django_tenants.utils import get_tenant_domain_model, get_tenant_model

from users.models import Organisation, Speciality

from .assignments import AssignmentManager, AssignmentException
from .booking_lock import advisory_key, lock_practitioner
from .guest_booking import (
    SlotUnavailable,
    complete_guest_booking,
    create_slot_reservation,
)
from .models import (
    Appointment,
    AppointmentStatus,
    BookingSlot,
    Reason,
    Request,
    SlotReservation,
    RequestStatus,
)

# How long a worker waits for the practitioner lock before giving up. A bug that
# never releases the lock then fails the test instead of hanging it.
LOCK_TIMEOUT_MS = 15_000

# How many bookings compete in the concurrency test.
COMPETING_BOOKINGS = 6

# A Monday inside the availability window the worker uses.
SLOT_START = datetime(2026, 3, 16, 9, 0, 0, tzinfo=ZoneInfo("Europe/Zurich"))

GUEST_DETAILS = {
    "first_name": "Jane",
    "last_name": "Doe",
    "email": "guest@example.com",
    "country": "Switzerland",
    "city": "Geneva",
    "phone_number": "+41791234567",
    "communication_method": "whatsapp",
    "comment": "",
}


def make_practitioner(organisation, email, speciality):
    practitioner = get_user_model().objects.create_user(
        email=email,
        timezone="Europe/Zurich",
        main_organisation=organisation,
        is_practitioner=True,
    )
    practitioner.specialities.add(speciality)
    return practitioner


def working_window_for(practitioner):
    return BookingSlot.objects.create(
        created_by=practitioner,
        user=practitioner,
        start_time=datetime(2026, 1, 1, 8, 0).time(),
        end_time=datetime(2026, 1, 1, 12, 0).time(),
        monday=True,
        tuesday=True,
        wednesday=True,
        thursday=True,
        friday=True,
        saturday=False,
        sunday=False,
        start_break=None,
        end_break=None,
    )


def run_isolated(run):
    """Run `run` on this thread's own connection, then close it.

    Django gives every thread its own connection, and a session left open keeps
    the test database alive, so teardown would fail with "database is being
    accessed by other users".
    """
    try:
        return run()
    finally:
        connection.close()


def prepare_worker_connection(test_case) -> None:
    """Put a worker thread's connection on the tenant schema, with a lock timeout.

    Django's connection is thread-local, so a worker starts with a fresh one
    whose schema defaults to `public`, where none of the fixtures exist.
    """
    connection.set_tenant(test_case.tenant)
    with connection.cursor() as cursor:
        cursor.execute("SET lock_timeout = %s", [LOCK_TIMEOUT_MS])


class TenantTransactionTestCase(TransactionTestCase):
    """A transaction-real test case inside a tenant schema.

    ``django_tenants`` ships only ``TestCase``-based variants, neither of which
    commits, so a parallel worker would run in a transaction of its own against a
    database that cannot see the fixtures.
    """

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.tenant = get_tenant_model()(schema_name=cls.get_test_schema_name())
        cls.tenant.save()
        cls.domain = get_tenant_domain_model()(
            tenant=cls.tenant, domain=cls.get_test_tenant_domain()
        )
        cls.domain.save()
        connection.set_tenant(cls.tenant)

    @classmethod
    def tearDownClass(cls):
        connection.set_schema_to_public()
        cls.domain.delete()
        cls.tenant.delete(force_drop=True)
        super().tearDownClass()

    @classmethod
    def get_test_schema_name(cls):
        return "test_concurrency"

    @classmethod
    def get_test_tenant_domain(cls):
        return "concurrency.test.local"


class BookingConcurrencyTestCase(TenantTransactionTestCase):
    """Shared fixtures: one practitioner, one reason, one working window."""

    def setUp(self):
        super().setUp()
        self.organisation = Organisation.objects.create(name="Concurrency Org")
        self.speciality = Speciality.objects.create(name="Cardiology")
        self.reason = Reason.objects.create(
            name="Second opinion",
            speciality=self.speciality,
            is_active=True,
            duration=30,
            assignment_method="appointment",
        )
        self.doctor = make_practitioner(
            self.organisation, "concurrent.doctor@example.com", self.speciality
        )
        working_window_for(self.doctor)

    def competing_request(self, index, slot_start=SLOT_START):
        patient = get_user_model().objects.create_user(
            email=f"patient.{index}@example.com",
            timezone="Europe/Zurich",
            main_organisation=self.organisation,
        )
        return Request.objects.create(
            created_by=patient,
            beneficiary=patient,
            expected_with=self.doctor,
            expected_at=slot_start,
            reason=self.reason,
            status=RequestStatus.requested,
        )

    # Failures the assignment handler itself raises when it cannot place the
    # booking. Every other failure is a defect and must reach the test.
    REFUSAL_MESSAGES = ("Unable to find doctor",)

    def process(self, booking_request):
        """Run the assignment manager the way the Celery worker does.

        The worker lets the handler's failure escape, after the manager has
        recorded the refusal, so the observable outcome is the request status.
        This helper returns that status and only swallows the handler's own
        refusals; anything else is re-raised so a real defect still fails.
        """
        try:
            with AssignmentManager(booking_request) as assignment:
                assignment.handler.process()
        except AssignmentException:
            pass
        except Exception as exc:
            if not any(message in str(exc) for message in self.REFUSAL_MESSAGES):
                raise
        return booking_request.status

    def scheduled_appointments(self):
        return Appointment.objects.filter(
            consultation__owned_by=self.doctor,
            status=AppointmentStatus.scheduled,
        )


class ConcurrentBookingTest(BookingConcurrencyTestCase):
    """Simultaneous bookings for one slot must not both succeed."""

    def _run_competing(self, requests):
        """Process every request in parallel, on its own connection."""
        outcomes = {}
        errors = {}
        barrier = threading.Barrier(len(requests))

        def worker(index):
            booking_request = requests[index]

            def run():
                prepare_worker_connection(self)
                # Release every worker at once so they genuinely contend.
                barrier.wait(timeout=LOCK_TIMEOUT_MS / 1000)
                return self.process(booking_request)

            outcomes[index] = run_isolated(run)

        threads = [threading.Thread(target=worker, args=(i,)) for i in range(len(requests))]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(timeout=LOCK_TIMEOUT_MS / 1000 * 3)

        for booking_request in requests:
            booking_request.refresh_from_db()

        return outcomes, errors

    def test_competing_bookings_produce_exactly_one_appointment(self):
        """The core regression: many simultaneous workers, one appointment."""
        requests = [self.competing_request(i) for i in range(COMPETING_BOOKINGS)]

        outcomes, errors = self._run_competing(requests)

        # Every loser fails with the handler's "no doctor available", which the
        # manager has already turned into a refusal.
        accepted = [r.pk for r in requests if r.status == RequestStatus.accepted]
        self.assertEqual(len(accepted), 1, f"expected one winner, got {accepted}")

        self.assertEqual(
            self.scheduled_appointments().filter(scheduled_at=SLOT_START).count(),
            1,
            "more than one appointment was created for the same slot",
        )

        # Every loser refused cleanly and left nothing behind.
        for booking_request in requests:
            if booking_request.pk in accepted:
                continue
            self.assertEqual(booking_request.status, RequestStatus.refused)
            self.assertIsNone(booking_request.appointment)
            self.assertIsNone(booking_request.consultation)

    def test_a_second_booking_after_commit_is_refused(self):
        """The sequential case, which the lock must also get right."""
        first = self.competing_request(0)
        self.process(first)
        first.refresh_from_db()
        self.assertEqual(first.status, RequestStatus.accepted)

        second = self.competing_request(1)
        self.process(second)

        second.refresh_from_db()
        self.assertEqual(second.status, RequestStatus.refused)
        self.assertEqual(self.scheduled_appointments().count(), 1)

    def test_non_overlapping_slots_for_the_same_doctor_still_book_concurrently(self):
        """The lock is per practitioner and per instant, not a global sequence."""
        # Half-hour spacing keeps every slot inside the 08:00-12:00 window.
        requests = [
            self.competing_request(i, SLOT_START + timedelta(minutes=30 * i))
            for i in range(COMPETING_BOOKINGS)
        ]

        outcomes, errors = self._run_competing(requests)

        accepted = [r for r in requests if r.status == RequestStatus.accepted]
        self.assertEqual(len(accepted), len(requests))
        self.assertEqual(self.scheduled_appointments().count(), len(requests))

    def test_the_lock_does_not_survive_the_transaction(self):
        """A later booking must still be able to take the same key."""
        first = self.competing_request(0)
        self.process(first)
        first.refresh_from_db()
        self.assertEqual(first.status, RequestStatus.accepted)

        second = self.competing_request(1, SLOT_START + timedelta(hours=1))
        self.process(second)

        second.refresh_from_db()
        self.assertEqual(second.status, RequestStatus.accepted)

    def test_the_booking_lock_excludes_a_second_worker(self):
        """Direct proof that the lock, not luck, is what excludes the second booking.

        A second database session holds the practitioner's advisory lock while
        still inside its transaction. The assignment manager must then be unable
        to proceed for that practitioner within the lock timeout, and must succeed
        once the other session commits.
        """
        import psycopg
        from django.conf import settings

        db = settings.DATABASES["default"]

        holder = psycopg.connect(
            host=db["HOST"],
            port=db["PORT"],
            dbname=db["NAME"],
            user=db["USER"],
            password=db["PASSWORD"],
        )
        try:
            with holder.cursor() as cursor:
                # set_config, not SET: Postgres takes no bind parameter in SET.
                cursor.execute(
                    "SELECT set_config('lock_timeout', %s, false)", [str(LOCK_TIMEOUT_MS)]
                )
                namespace, key = advisory_key(self.doctor.id)
                cursor.execute(
                    "SELECT pg_advisory_xact_lock(%s, %s)", [namespace, key]
                )

            booking_request = self.competing_request(0)
            prepare_worker_connection(self)

            with self.assertRaises(OperationalError):
                with AssignmentManager(booking_request) as assignment:
                    assignment.handler.process()

            booking_request.refresh_from_db()
            # A worker that cannot take the lock within the timeout could not
            # decide availability, and no retry is configured for this task, so it
            # records a refusal rather than leaving the request stuck.
            self.assertEqual(booking_request.status, RequestStatus.refused)
            self.assertIsNone(booking_request.appointment)
            self.assertEqual(self.scheduled_appointments().count(), 0)

            holder.commit()

            # With the holder gone the same request goes through.
            self.process(booking_request)
            booking_request.refresh_from_db()
            self.assertEqual(booking_request.status, RequestStatus.accepted)
            self.assertEqual(self.scheduled_appointments().count(), 1)
        finally:
            holder.close()


class GuestHoldConcurrencyTest(BookingConcurrencyTestCase):
    """Guest holds and authenticated bookings must not interleave."""

    def payload(self, **overrides):
        base = {
            "doctor_id": self.doctor.id,
            "reason_id": self.reason.id,
            "expected_at": SLOT_START,
            "slot_date": SLOT_START.date(),
            "start_time": SLOT_START.time(),
            "end_time": (SLOT_START + timedelta(minutes=30)).time(),
        }
        base.update(overrides)
        return base

    def booking_fields(self, email=GUEST_DETAILS["email"], phone=GUEST_DETAILS["phone_number"], hours=0, token=None):
        """The fields a guest booking carries, for a named slot and identity."""
        start = SLOT_START + timedelta(hours=hours)
        return {
            "booking_token": token or secrets.token_urlsafe(16),
            "guest": {**GUEST_DETAILS, "email": email, "phone_number": phone},
            "doctor_id": self.doctor.id,
            "reason_id": self.reason.id,
            "slot_date": start.date(),
            "start_time": start.time(),
            "end_time": (start + timedelta(minutes=30)).time(),
            "timezone_offset": 60,
        }

    def test_two_guests_cannot_hold_the_same_slot(self):
        create_slot_reservation(**self.payload())

        with self.assertRaises(SlotUnavailable):
            create_slot_reservation(**self.payload())

    def test_an_authenticated_booking_cannot_take_a_held_slot(self):
        """The hold a guest is given must be as binding as an appointment."""
        create_slot_reservation(**self.payload())

        booking_request = self.competing_request(0)
        self.process(booking_request)

        booking_request.refresh_from_db()
        self.assertEqual(booking_request.status, RequestStatus.refused)
        self.assertIsNone(booking_request.appointment)

    def test_a_guest_booking_does_not_conflict_with_its_own_hold(self):
        """Completing a booking must not be refused by the hold it consumed."""
        booking = complete_guest_booking(
            **self.booking_fields(token="own-claim")
        )

        booking.refresh_from_db()
        self.assertEqual(booking.status, RequestStatus.requested)
        self.assertEqual(booking.created_by.email, GUEST_DETAILS["email"])

        # The hold is spent, so the assignment manager is free to book it.
        self.process(booking)

        booking.refresh_from_db()
        self.assertEqual(booking.status, RequestStatus.accepted)
        self.assertIsNotNone(booking.appointment)

    def test_a_finished_hold_does_not_block_the_slot_by_itself(self):
        """A consumed hold must not be what refuses a later booking."""
        guest_booking = complete_guest_booking(
            **self.booking_fields(token="spent-claim")
        )

        # The Celery worker turns the guest booking into an appointment.
        self.process(guest_booking)
        guest_booking.refresh_from_db()
        self.assertEqual(guest_booking.status, RequestStatus.accepted)
        self.assertIsNotNone(guest_booking.appointment)

        # The claim is spent, so it is the appointment that occupies the slot now,
        # not a claim the next patient is being refused by.
        claim = SlotReservation.objects.get(token="spent-claim")
        self.assertEqual(claim.status, SlotReservation.Status.completed)

        rival = self.competing_request(0)
        self.process(rival)

        rival.refresh_from_db()
        self.assertEqual(rival.status, RequestStatus.refused)
        self.assertEqual(
            self.scheduled_appointments().filter(scheduled_at=SLOT_START).count(), 1
        )

    def test_independent_guest_bookings_of_different_slots(self):
        """Two guests on two slots must not block one another.

        Neither claim exists beforehand: each booking claims its own slot, so a
        slot held for one guest must not refuse a different guest's slot.
        """
        outcomes = {}
        errors = {}

        def complete(fields, index):
            def run():
                prepare_worker_connection(self)
                return complete_guest_booking(**fields)

            try:
                outcomes[index] = run_isolated(run)
            except Exception as exc:  # noqa: BLE001
                errors[index] = exc

        threads = [
            threading.Thread(
                target=complete,
                args=(self.booking_fields("one@example.com", "+41791110000"), 0),
            ),
            threading.Thread(
                target=complete,
                args=(self.booking_fields("two@example.com", "+41791110001", hours=1), 1),
            ),
        ]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(timeout=LOCK_TIMEOUT_MS / 1000 * 3)

        self.assertEqual(errors, {})
        self.assertEqual(outcomes[0].created_by.email, "one@example.com")
        self.assertEqual(outcomes[1].created_by.email, "two@example.com")

    def test_a_completed_token_cannot_produce_a_second_booking(self):
        """Duplicate submission must be a no-op, not a second request."""
        first = complete_guest_booking(**self.booking_fields(token="repeat-token"))
        second = complete_guest_booking(**self.booking_fields(token="repeat-token"))

        self.assertEqual(first.id, second.id)
        self.assertEqual(Request.objects.count(), 1)

    def test_guests_and_a_doctor_compete_for_one_slot(self):
        """A guest hold and an authenticated booking racing for the same instant."""
        import psycopg
        from django.conf import settings

        reservations = {}
        errors = {}
        barrier = threading.Barrier(2)

        def hold_slot():
            def run():
                prepare_worker_connection(self)
                barrier.wait(timeout=LOCK_TIMEOUT_MS / 1000)
                return create_slot_reservation(**self.payload())

            try:
                reservations[0] = run_isolated(run)
            except SlotUnavailable:
                reservations[0] = None
            except Exception as exc:  # noqa: BLE001
                errors[0] = exc

        def book_authenticated():
            def run():
                prepare_worker_connection(self)
                barrier.wait(timeout=LOCK_TIMEOUT_MS / 1000)
                booking_request = self.competing_request(0)
                status = self.process(booking_request)
                booking_request.refresh_from_db()
                return status

            reservations[1] = run_isolated(run)

        threads = [threading.Thread(target=hold_slot), threading.Thread(target=book_authenticated)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(timeout=LOCK_TIMEOUT_MS / 1000 * 3)


        # At most one of the two can own the slot: either the guest got the hold,
        # or the authenticated booking got the appointment — never both.
        held = reservations[0]
        booked = reservations[1]
        appointments = self.scheduled_appointments().filter(scheduled_at=SLOT_START).count()

        if held is not None:
            self.assertEqual(appointments, 0, "guest held a slot that was also booked")
        else:
            self.assertEqual(booked, RequestStatus.accepted)


class GuestIdempotencyUnderConcurrencyTest(GuestHoldConcurrencyTest):
    """The same booking token submitted twice at once must make one booking.

    These live here rather than with the endpoint tests because they need a
    transaction-real tenant: `TenantTestCase` wraps each test in a rolled-back
    transaction, so a submission on its own connection cannot see the fixtures,
    and the idempotency lookup would always find no existing claim.
    """

    def test_two_simultaneous_submissions_make_one_booking(self):
        results = {}
        errors = {}
        barrier = threading.Barrier(2)
        fields = self.booking_fields(token="same-token")

        def submit(index):
            def run():
                prepare_worker_connection(self)
                # The same token and the same details, released at once.
                barrier.wait(timeout=30)
                return complete_guest_booking(**fields)

            try:
                results[index] = run_isolated(run)
            except Exception as exc:  # noqa: BLE001
                errors[index] = exc

        threads = [threading.Thread(target=submit, args=(i,)) for i in range(2)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(timeout=LOCK_TIMEOUT_MS / 1000 * 3)

        # Exactly one booking, whichever submission won, and the loser was
        # refused by the lock rather than creating a second one.
        self.assertEqual(
            Request.objects.count(),
            1,
            f"results={results} errors={errors!r}",
        )
        self.assertEqual(SlotReservation.objects.count(), 1)
        self.assertEqual(len(results) + len(errors), 2)

    def test_a_replay_after_the_race_returns_the_single_booking(self):
        first = complete_guest_booking(**self.booking_fields(token="repeat-token"))

        # The claim exists and is spent, so the very same submission is answered
        # with the booking it already made.
        replay = complete_guest_booking(**self.booking_fields(token="repeat-token"))

        self.assertEqual(replay.id, first.id)
        self.assertEqual(Request.objects.count(), 1)

    def test_a_second_submission_of_a_spent_token_is_never_created(self):
        """The advisory lock must not let the loser through on a retry either."""
        self.booking_fields(token="spent-token")  # shape only
        complete_guest_booking(**self.booking_fields(token="spent-token"))
        complete_guest_booking(**self.booking_fields(token="spent-token"))
        complete_guest_booking(**self.booking_fields(token="spent-token"))

        self.assertEqual(Request.objects.count(), 1)
        self.assertEqual(SlotReservation.objects.count(), 1)
