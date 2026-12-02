"""Serialisation of the availability check and the appointment creation.

Availability is decided by a SELECT and acted on by an INSERT. Without anything
between them, two workers handling different requests for the same practitioner
and an overlapping interval both read "free" and both insert, producing two
scheduled appointments for one slot.

A Postgres transaction-scoped advisory lock closes that window: it is held until
the surrounding transaction ends, so whoever takes it next waits for the
previous holder to commit — and therefore sees the appointment that was created.
It needs no schema, no migration and no denormalised column, and it is scoped to
a single practitioner rather than a global sequence of bookings.

Why advisory rather than a row lock on the practitioner: the booking critical
section is not a write to that user's row, and a row lock would interfere with
unrelated updates of the same user elsewhere in HCW. The advisory lock is
invisible to every other statement.
"""

from __future__ import annotations

# Arbitrary, stable namespace, kept small enough to stay inside Postgres' 32-bit
# advisory key space. Advisory locks are keyspaced per database, so this keeps the
# booking lock distinct from any other advisory use in HCW.
ADVISORY_NAMESPACE = 7_316_098

# Postgres advisory keys are 32-bit pairs; the wide two-argument form takes the
# namespace as one key and the practitioner as the other, and needs no bigint
# arithmetic that could overflow.
_ADVISORY_KEY_MAX = 2_147_483_647


def advisory_key(practitioner_id: int):
    """The (namespace, key) pair identifying one practitioner."""
    return (ADVISORY_NAMESPACE, int(practitioner_id) % _ADVISORY_KEY_MAX)


def lock_practitioner(practitioner_id: int) -> None:
    """Hold the practitioner's booking critical section until this transaction ends.

    Re-entrant within a transaction, so a caller that already locked the same
    practitioner may lock it again without blocking.
    """
    from django.db import connection

    with connection.cursor() as cursor:
        # The key must be typed explicitly: a Python int of this size is sent as
        # `numeric`, and Postgres has no advisory-lock overload for that.
        namespace, key = advisory_key(practitioner_id)
        cursor.execute("SELECT pg_advisory_xact_lock(%s, %s)", [namespace, key])


def lock_practitioners(practitioner_ids) -> None:
    """Hold several practitioners' critical sections, in ascending id order.

    Locking in a deterministic order is what keeps two concurrent scans from
    each holding one lock the other needs.
    """
    for practitioner_id in sorted({int(pk) for pk in practitioner_ids}):
        lock_practitioner(practitioner_id)
