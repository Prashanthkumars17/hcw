"""Guest booking: short-lived slot reservations for patients without an account.

A patient who has not signed in is offered the same appointment as a signed-in
one. The slot they pick is held for five minutes while they enter their details,
and the hold is what keeps a slot from being handed to two people at once.

The pieces:

- `create_slot_reservation` takes the hold, under a row lock on the practitioner.
- `release_expired_reservations` lets stale holds go.
- `complete_guest_booking` turns a live hold into an `HCW Request`, creating a
  temporary user for the guest at that moment and nowhere else.

Everything here reuses the HCW objects that already carry this meaning —
`Request`, `Reason`, `Appointment`, `User` — so no parallel booking model is
introduced.
"""

from __future__ import annotations

import secrets
from datetime import datetime, timedelta, time as dt_time, timezone as _timezone
from zoneinfo import available_timezones

from django.db import transaction
from django.utils import timezone

from users.models import CommunicationMethod, User

from .booking_lock import lock_practitioner
from .models import (
    Appointment,
    AppointmentStatus,
    Reason,
    Request,
    RequestStatus,
    SlotReservation,
)

# Matches SlotReservation.RESERVATION_MINUTES; a module constant keeps the model
# free of import-time dependencies while the business rule stays in one place.
RESERVATION_MINUTES = 5

# Contact channels a second-opinion guest may be reached on.
GUEST_CONTACT_METHODS = (
    CommunicationMethod.email,
    CommunicationMethod.whatsapp,
    CommunicationMethod.sms,
)


class SlotUnavailable(Exception):
    """The slot is already booked or still held by someone else."""


class GuestContactUnavailable(Exception):
    """The contact details the guest gave belong to an existing account."""


class BookingDetailsMismatch(Exception):
    """The token was already used, for a different booking."""


def _slot_end(expected_at: datetime, slot_date, end_time: dt_time, tz) -> datetime:
    """Instant the reserved slot finishes.

    Built from the slot's own end time so a reservation never has to trust the
    reason's duration for its own bounds. A slot that ends at or before it starts
    is treated as crossing midnight, which a normal calendar never does.

    `tz` is the zone the patient was browsing in, passed in explicitly: calling
    `astimezone()` with no argument would convert to the *server's* zone and put
    the finish in the wrong place.
    """
    local = expected_at.astimezone(tz)
    end_local = datetime.combine(local.date(), end_time, tzinfo=tz)
    if end_local <= local:
        end_local += timedelta(days=1)
    return end_local.astimezone(_timezone.utc)


def _live_holds(practitioner_id: int, ignore_reservation_id: int | None = None):
    """Holds that are still inside their window for this practitioner."""
    held = SlotReservation.objects.filter(
        expected_with_id=practitioner_id,
        status=SlotReservation.Status.active,
        expires_at__gt=timezone.now(),
    )
    if ignore_reservation_id is not None:
        held = held.exclude(pk=ignore_reservation_id)
    return held


def _hold_overlaps(reservation: "SlotReservation", start: datetime, end: datetime) -> bool:
    """True when a held slot overlaps the window, on both sides.

    A hold that ends at 09:30 does not overlap a 09:30 booking, so the comparison
    has to be two-sided rather than "starts before the end".
    """
    return reservation.expected_at < end and reservation.expected_end_at > start


def _slot_is_free(
    practitioner_id: int,
    start: datetime,
    end: datetime,
    ignore_reservation_id: int | None = None,
) -> bool:
    """True when nothing occupies the slot between `start` and `end`.

    `ignore_reservation_id` leaves out a hold that is being consumed, so
    completing a guest booking is not refused by its own reservation.
    """
    taken = Appointment.objects.filter(
        consultation__owned_by_id=practitioner_id,
        scheduled_at__lt=end,
        end_expected_at__gt=start,
        status=AppointmentStatus.scheduled,
    ).exists()

    if taken:
        return False

    return not any(
        _hold_overlaps(held, start, end)
        for held in _live_holds(practitioner_id, ignore_reservation_id)
    )


def release_expired_reservations(expected_with_id: int | None = None) -> int:
    """Mark lapsed holds as expired so the slot they covered is free again.

    Expiry is authoritative in the queries — a hold is only ever considered live
    while `expires_at` is in the future — so sweeping is housekeeping, never the
    thing that makes a slot available. That also means a hold can never outlive
    its window if no worker ever runs.
    """
    stale = SlotReservation.objects.filter(
        status=SlotReservation.Status.active, expires_at__lte=timezone.now()
    )
    if expected_with_id is not None:
        stale = stale.filter(expected_with_id=expected_with_id)

    return stale.update(status=SlotReservation.Status.expired)


def expected_at_from_client(*, slot_date, start_time, timezone_offset: int):
    """The instant a slot starts, and the zone the patient was browsing in.

    The frontend sends the date and time together with the browser's UTC offset
    for that date, which is the only unambiguous way to name an instant without
    assuming anything about the server's zone or the patient's stored one.

    Both are returned because the slot's *end* is a wall-clock time too: keeping
    the zone lets it be worked out in the zone the patient saw, rather than in
    UTC, where it would land an hour out.
    """
    import datetime as _dt

    naive = _dt.datetime.combine(slot_date, start_time)
    offset = _dt.timedelta(minutes=timezone_offset)
    patient_tz = _dt.timezone(offset)
    # The patient is at local = utc - offset, so utc = local + offset.
    expected_at = naive.replace(tzinfo=patient_tz).astimezone(_dt.timezone.utc)
    return expected_at, patient_tz


def create_slot_reservation(
    *,
    doctor_id: int,
    reason_id: int,
    expected_at: datetime,
    slot_date,
    start_time,
    end_time,
    token: str | None = None,
    patient_tz=None,
) -> SlotReservation:
    """Claim one practitioner slot, or refuse it.

    Row lock on the practitioner: every claim and appointment for that doctor
    therefore serialises, which is what makes the check-below-followed-by-the-
    insert safe. Two simultaneous claimants for the same slot get one claim and
    one 409.

    `token` lets the caller name the claim, which is what makes a booking that
    presents the same token twice return the request it already created.
    """
    reason = Reason.objects.filter(id=reason_id, is_active=True).first()
    if reason is None:
        raise SlotUnavailable("This consultation reason is no longer available.")

    # A claim left active is released on its own after this window, so a booking
    # that crashed mid-transaction cannot hold a slot for ever.
    expires_at = timezone.now() + timedelta(minutes=RESERVATION_MINUTES)
    # The zone the slot was offered in: without it, the wall-clock end time would
    # be read as UTC and the appointment would end an hour out.
    patient_tz = patient_tz or expected_at.tzinfo or _timezone.utc
    expected_end_at = _slot_end(expected_at, slot_date, end_time, patient_tz)

    with transaction.atomic():
        # The booking lock first, then the practitioner row lock: this is the
        # order every booking path takes, so they cannot deadlock against each
        # other. The booking lock is shared with the assignment manager, so a
        # reservation and an appointment for the same slot cannot interleave.
        lock_practitioner(doctor_id)
        # Locks the practitioner row for the duration of the check and the insert.
        User.objects.select_for_update().get(pk=doctor_id, is_practitioner=True)

        # Take the chance to let anything already lapsed go.
        release_expired_reservations(expected_with_id=doctor_id)

        if not _slot_is_free(doctor_id, expected_at, expected_end_at):
            raise SlotUnavailable(
                "This time is no longer available. Please choose another slot."
            )

        return SlotReservation.objects.create(
            token=token or secrets.token_urlsafe(32),
            expected_with_id=doctor_id,
            reason=reason,
            expected_at=expected_at,
            expected_end_at=expected_end_at,
            expires_at=expires_at,
            slot_date=slot_date,
            start_time=start_time,
            end_time=end_time,
            status=SlotReservation.Status.active,
        )


def create_guest_user(*, guest: dict, guest_timezone: str | None = None) -> User:
    """Create the temporary HCW user a guest booking is attributed to.

    Two rules keep this from touching anybody's real account:

    - A *new* user is always created. `get_or_create_by_email` is deliberately
      not used: reusing an existing account would pull a guest's booking into
      somebody's history, which must not happen.
    - The email and phone number are claimed exclusively, so if either already
      belongs to an account the request is refused instead of silently reusing it.

    The user has no usable password and is not active, so guest booking never
    produces an account anybody can sign in to.
    """
    email = (guest.get("email") or "").strip().lower()
    phone = (guest.get("phone_number") or "").strip()

    if User.objects.filter(email__iexact=email).exists():
        raise GuestContactUnavailable(
            "An account already exists for this email address. Please sign in to continue."
        )
    if User.objects.filter(mobile_phone_number=phone).exists():
        raise GuestContactUnavailable(
            "An account already exists for this phone number. Please sign in to continue."
        )

    method = guest.get("communication_method") or CommunicationMethod.whatsapp
    if method not in GUEST_CONTACT_METHODS:
        method = CommunicationMethod.whatsapp

    user = User(
        email=email,
        first_name=(guest.get("first_name") or "").strip(),
        last_name=(guest.get("last_name") or "").strip(),
        mobile_phone_number=phone,
        country=(guest.get("country") or "").strip() or None,
        city=(guest.get("city") or "").strip() or None,
        communication_method=method,
        is_practitioner=False,
        # A temporary, inactive user: bookable through the guest flow only.
        temporary=True,
        is_active=False,
    )
    # No credential of any kind: an empty password would still count as usable.
    user.set_unusable_password()
    # Only the zone the guest chose while booking, and only when it is a real one:
    # anything else keeps the model default. This user exists for one booking, so
    # its zone is what that booking's emails are rendered in; no account's own
    # timezone is involved.
    chosen_timezone = (guest_timezone or "").strip()
    if chosen_timezone in available_timezones():
        user.timezone = chosen_timezone
    user.save()
    return user


def _assert_same_booking(
    reservation,
    *,
    expected_at: datetime,
    doctor_id: int,
    reason_id: int,
    slot_date,
    start_time,
    end_time,
    guest: dict,
) -> None:
    """Check a replay is asking for the booking its token already produced.

    The claim records every coordinate of the booking it became — practitioner,
    reason, date, start, end and the instant they resolve to — and the request
    records the guest identity it was made for. Comparing against those is what
    makes a token unusable for anything but the one booking it belongs to, so a
    token cannot be replayed to answer a different request.

    Nothing is compared that would make an honest retry fail: a corrected name or
    city still matches, because neither is part of the booking the slot was
    claimed for.
    """
    booking = reservation.request
    guest_email = (guest.get("email") or "").strip().lower()
    booked_email = (booking.created_by.email or "").strip().lower()
    guest_phone = (guest.get("phone_number") or "").strip()
    booked_phone = (booking.created_by.mobile_phone_number or "").strip()

    same = (
        reservation.expected_with_id == doctor_id
        and reservation.reason_id == reason_id
        and reservation.slot_date == slot_date
        and reservation.start_time == start_time
        and reservation.end_time == end_time
        and reservation.expected_at == expected_at
        and booked_email == guest_email
        and booked_phone == guest_phone
    )

    if not same:
        raise BookingDetailsMismatch(
            "This booking request was already used for another appointment. "
            "Please start a new booking."
        )


def complete_guest_booking(
    *,
    booking_token: str,
    guest: dict,
    doctor_id: int,
    reason_id: int,
    slot_date,
    start_time,
    end_time,
    timezone_offset: int,
    guest_timezone: str | None = None,
) -> Request:
    """Claim a slot and book it in one atomic step, for a patient without an account.

    There is no separate hold: the availability check and the booking happen
    together under the practitioner's lock, so a guest learns the slot is gone at
    the moment they try to take it instead of being asked to reserve it first.
    The claim is still recorded, because that is what shows the slot was taken
    rather than silently disappearing, and because it is what an idempotent retry
    is matched against.

    `booking_token` makes the call idempotent: repeating it returns the request it
    already created rather than a second one, which is what keeps an accidental
    double submission from becoming a double booking.
    """
    expected_at, patient_tz = expected_at_from_client(
        slot_date=slot_date,
        start_time=start_time,
        timezone_offset=timezone_offset,
    )

    with transaction.atomic():
        # Idempotency first: a client that retried with the same token must not
        # end up with two bookings.
        existing = SlotReservation.objects.filter(token=booking_token).first()
        if existing is not None:
            if existing.request_id is not None:
                # A replay. It only gets the booking it already made if it is
                # asking for that same booking: a token reused for a different
                # practitioner, time or guest is refused rather than answered
                # with somebody else's.
                _assert_same_booking(
                    existing,
                    expected_at=expected_at,
                    doctor_id=doctor_id,
                    reason_id=reason_id,
                    slot_date=slot_date,
                    start_time=start_time,
                    end_time=end_time,
                    guest=guest,
                )
                return existing.request
            # A token claimed but never finished counts as spent, so a retry
            # starts over rather than reusing half of a claim.
            raise SlotUnavailable(
                "This booking was already started. Please choose your time again."
            )

        # The claim itself: availability is decided and the slot is taken under
        # one lock, so two simultaneous guests cannot both pass.
        reservation = create_slot_reservation(
            doctor_id=doctor_id,
            reason_id=reason_id,
            expected_at=expected_at,
            slot_date=slot_date,
            start_time=start_time,
            end_time=end_time,
            token=booking_token,
            patient_tz=patient_tz,
        )

        guest_user = create_guest_user(guest=guest, guest_timezone=guest_timezone)

        booking_request = Request.objects.create(
            created_by=guest_user,
            beneficiary=guest_user,
            expected_with=reservation.expected_with,
            expected_at=reservation.expected_at,
            reason_id=reason_id,
            comment=(guest.get("comment") or "").strip() or None,
            status=RequestStatus.requested,
        )

        # The claim is spent the instant the booking exists: marking it completed
        # is what stops it blocking the appointment it just earned.
        reservation.status = SlotReservation.Status.completed
        reservation.request = booking_request
        reservation.save(update_fields=["status", "request", "updated_at"])

        return booking_request


def reservation_for_token(token: str) -> SlotReservation | None:
    """Look up a reservation, releasing it first if it has lapsed."""
    reservation = SlotReservation.objects.filter(token=token).first()
    if reservation is None:
        return None

    if reservation.status == SlotReservation.Status.active and not reservation.is_usable:
        release_expired_reservations(expected_with_id=reservation.expected_with_id)
        reservation.refresh_from_db()

    return reservation


def reservation_blocks_appointment(
    practitioner_id: int,
    start: datetime,
    end: datetime,
    ignore_reservation_id: int | None = None,
) -> bool:
    """True when a live guest hold overlaps the window.

    Used by the assignment manager so an authenticated booking cannot be laid
    over a slot a guest is being given five minutes to complete.

    `ignore_reservation_id` leaves out the hold a booking came from: by the time
    the assignment manager runs, that hold has been consumed and must not block
    the very appointment it produced.
    """
    return any(
        _hold_overlaps(held, start, end)
        for held in _live_holds(practitioner_id, ignore_reservation_id)
    )
