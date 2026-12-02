"""Registration against a temporary guest account.

A guest booking is attributed to a one-off `temporary` user. Registering with
that address must not adopt the account, because doing so would hand the
registrant a consultation history whose owner has not proved they control the
address. These tests pin that behaviour, and pin that legitimate duplicate
registration, and the guest's own records, are untouched.
"""

import uuid

from constance.test import override_config
from django.contrib.auth import get_user_model
from django.urls import reverse
from django.utils import timezone
from django_tenants.test.cases import TenantTestCase
from rest_framework.test import APIClient

from users.models import Organisation, Speciality

from consultations.models import Consultation, Request, RequestStatus

REGISTER_URL = reverse("rest_register")
VERIFY_URL = reverse("email_verify")


class GuestIdentityTestBase(TenantTestCase):
    def setUp(self):
        super().setUp()
        self.organisation = Organisation.objects.create(name="Identity Org")
        self.patient = get_user_model().objects.create_user(
            email="registered.patient@example.com",
            main_organisation=self.organisation,
        )
        self.speciality = Speciality.objects.create(name="Cardiology")

    def credentials(self, email, password="patient-password"):
        return {
            "email": email,
            "password1": password,
            "password2": password,
            "first_name": "Jane",
            "last_name": "Doe",
        }

    def make_guest(self, email="guest.patient@example.com"):
        """The identity a guest booking is attributed to, with its history."""
        guest = get_user_model().objects.create(
            email=email,
            first_name="Guest",
            last_name="Patient",
            mobile_phone_number="+41791234567",
            country="Switzerland",
            communication_method="whatsapp",
            is_practitioner=False,
            temporary=True,
            is_active=False,
        )
        # No credential of any kind, exactly as guest booking leaves it.
        guest.set_unusable_password()
        guest.save()
        return guest

    def give_the_guest_a_history(self, guest):
        consultation = Consultation.objects.create(
            created_by=guest,
            owned_by=guest,
            beneficiary=guest,
            title="Consultation for Second opinion",
        )
        booking = Request.objects.create(
            created_by=guest,
            beneficiary=guest,
            expected_at=timezone.now() + timezone.timedelta(days=3),
            comment="guest booking",
            status=RequestStatus.requested,
        )
        return consultation, booking


@override_config(enable_registration=True)
class RegisteringWithAGuestEmailTest(GuestIdentityTestBase):
    def test_a_temporary_account_is_not_adopted(self):
        guest = self.make_guest()

        response = self.client.post(REGISTER_URL, self.credentials(guest.email), format="json")

        self.assertEqual(response.status_code, 400, response.content)
        self.assertIn("cannot be used to create an account", str(response.json()["email"]))

    def test_the_guest_account_and_its_history_are_untouched(self):
        guest = self.make_guest()
        consultation, booking = self.give_the_guest_a_history(guest)
        guest_password_before = guest.password

        self.client.post(REGISTER_URL, self.credentials(guest.email), format="json")

        guest.refresh_from_db()
        booking.refresh_from_db()
        consultation.refresh_from_db()

        # The account keeps the identity the guest booking was made under.
        self.assertTrue(guest.temporary)
        self.assertFalse(guest.is_active)
        self.assertFalse(guest.email_verified)
        self.assertEqual(guest.password, guest_password_before)
        # Its history still belongs to it, unmerged.
        self.assertEqual(booking.created_by_id, guest.pk)
        self.assertEqual(booking.beneficiary_id, guest.pk)
        self.assertEqual(consultation.created_by_id, guest.pk)
        self.assertEqual(consultation.beneficiary_id, guest.pk)

    def test_no_second_account_is_created_for_the_address(self):
        guest = self.make_guest()

        self.client.post(REGISTER_URL, self.credentials(guest.email), format="json")

        self.assertEqual(
            get_user_model().objects.filter(email__iexact=guest.email).count(), 1
        )

    def test_no_verification_email_is_sent_for_a_refused_registration(self):
        """A refused registration must not mint a token for the guest account."""
        guest = self.make_guest()

        self.client.post(REGISTER_URL, self.credentials(guest.email), format="json")

        guest.refresh_from_db()
        self.assertIn(guest.email_verification_token, (None, ""))


@override_config(enable_registration=True)
class RegisteringWithANewEmailTest(GuestIdentityTestBase):
    def test_a_new_registration_is_accepted(self):
        response = self.client.post(
            REGISTER_URL, self.credentials("brand.new@example.com"), format="json"
        )

        self.assertEqual(response.status_code, 201, response.content)
        user = get_user_model().objects.get(email="brand.new@example.com")
        # New accounts are created active so they can be used without email
        # verification. The address remains unverified, and the verify endpoint
        # is still available for anyone who wants to confirm it later.
        self.assertTrue(user.is_active)
        self.assertFalse(user.email_verified)
        self.assertEqual(user.first_name, "Jane")

    def test_a_new_registration_is_not_temporary(self):
        self.client.post(
            REGISTER_URL, self.credentials("brand.new@example.com"), format="json"
        )

        user = get_user_model().objects.get(email="brand.new@example.com")
        self.assertFalse(user.temporary)

    def test_a_new_registration_does_not_send_a_verification_email(self):
        self.client.post(
            REGISTER_URL, self.credentials("no.verify@example.com"), format="json"
        )

        user = get_user_model().objects.get(email="no.verify@example.com")
        self.assertIn(user.email_verification_token, (None, ""))
        self.assertFalse(
            user.received_messages.filter(
                template_system_name="email_verification"
            ).exists()
        )

    def test_a_new_registration_returns_an_authenticated_session(self):
        response = self.client.post(
            REGISTER_URL, self.credentials("auto.login@example.com"), format="json"
        )

        self.assertEqual(response.status_code, 201, response.content)
        body = response.json()
        self.assertIn("access", body)
        self.assertIn("refresh", body)
        self.assertIn("user", body)
        self.assertEqual(body["user"]["email"], "auto.login@example.com")

    @override_config(enable_patient_password_login=True)
    def test_a_new_account_can_sign_in_without_verification(self):
        self.client.post(
            REGISTER_URL, self.credentials("sign.in.now@example.com"), format="json"
        )

        response = self.client.post(
            reverse("rest_login"),
            {"email": "sign.in.now@example.com", "password": "patient-password"},
            format="json",
        )

        self.assertEqual(response.status_code, 200, response.content)


@override_config(enable_registration=True)
class RegisteringWithARegisteredEmailTest(GuestIdentityTestBase):
    """Duplicate registration for a real account keeps its existing behaviour."""

    def test_duplicate_registration_returns_the_existing_account(self):
        response = self.client.post(
            REGISTER_URL, self.credentials(self.patient.email), format="json"
        )

        # Silently accepted, as before, to avoid leaking account existence.
        self.assertEqual(response.status_code, 201, response.content)
        self.assertEqual(
            get_user_model().objects.filter(email__iexact=self.patient.email).count(), 1
        )

    def test_duplicate_registration_does_not_touch_the_account(self):
        original_password = self.patient.password

        self.client.post(REGISTER_URL, self.credentials(self.patient.email), format="json")

        self.patient.refresh_from_db()
        self.assertEqual(self.patient.password, original_password)
        self.assertTrue(self.patient.is_active)
        self.assertFalse(self.patient.temporary)

    def test_duplicate_registration_does_not_activate_an_inactive_account(self):
        inactive = get_user_model().objects.create_user(
            email="inactive.patient@example.com", main_organisation=self.organisation
        )
        inactive.is_active = False
        inactive.save(update_fields=["is_active"])

        self.client.post(REGISTER_URL, self.credentials(inactive.email), format="json")

        inactive.refresh_from_db()
        self.assertFalse(inactive.is_active)
        self.assertFalse(inactive.email_verified)

    def test_duplicate_registration_returns_no_authentication_tokens(self):
        response = self.client.post(
            REGISTER_URL, self.credentials(self.patient.email), format="json"
        )

        self.assertEqual(response.status_code, 201, response.content)
        self.assertNotIn("access", response.json())
        self.assertNotIn("refresh", response.json())


@override_config(enable_registration=True)
class VerificationAndActivationTest(GuestIdentityTestBase):
    def test_verifying_activates_the_account(self):
        user = get_user_model().objects.create_user(
            email="to.verify@example.com", main_organisation=self.organisation
        )
        # A registered account stays inactive until its email is verified.
        user.is_active = False
        user.save(update_fields=["is_active"])
        self.assertFalse(user.is_active)

        token = str(uuid.uuid4())
        user.email_verification_token = token
        user.save(update_fields=["email_verification_token"])

        response = self.client.get(VERIFY_URL, {"token": token})

        self.assertEqual(response.status_code, 200, response.content)
        user.refresh_from_db()
        self.assertTrue(user.email_verified)
        self.assertTrue(user.is_active)
        self.assertIsNone(user.email_verification_token)

    @override_config(enable_patient_password_login=True)
    def test_a_registered_account_can_sign_in_after_verifying(self):
        self.client.post(
            REGISTER_URL, self.credentials("verified.later@example.com"), format="json"
        )
        user = get_user_model().objects.get(email="verified.later@example.com")
        user.email_verification_token = str(uuid.uuid4())
        user.save(update_fields=["email_verification_token"])
        self.client.get(VERIFY_URL, {"token": user.email_verification_token})
        user.refresh_from_db()

        response = self.client.post(
            reverse("rest_login"),
            {"email": "verified.later@example.com", "password": "patient-password"},
            format="json",
        )

        self.assertEqual(response.status_code, 200, response.content)

    def test_an_unknown_verification_token_is_rejected(self):
        response = self.client.get(VERIFY_URL, {"token": "nope"})

        self.assertEqual(response.status_code, 400)
