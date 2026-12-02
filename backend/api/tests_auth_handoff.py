"""Sign-in hand-off between front-ends (WaruWenJo -> patient app).

The patient app must end up signed in as exactly the patient who authenticated
in the other front-end, whatever session an earlier visitor left in the
browser. These tests pin that the code is bound to the issuing identity,
single-use, short-lived, and that nothing on the redeeming request (a stale
token, another patient's credentials) can change whose session comes back.
"""

import time
from unittest import mock

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.urls import reverse
from django_tenants.test.cases import TenantTestCase
from rest_framework.test import APIClient

from core.authentication import TenantRefreshToken

CREATE_URL = reverse("auth_handoff_create")
REDEEM_URL = reverse("auth_handoff_redeem")
USER_URL = reverse("rest_user_details")


class AuthHandoffTests(TenantTestCase):
    def setUp(self):
        super().setUp()
        cache.clear()  # codes and rate-limit counters must not leak between tests
        self.client = APIClient(HTTP_HOST=self.domain.domain)
        users = get_user_model().objects
        self.patient_a = users.create_user(email="patient.a@example.com")
        self.patient_b = users.create_user(email="patient.b@example.com")

    def bearer(self, user):
        return {"HTTP_AUTHORIZATION": "Bearer " + str(TenantRefreshToken.for_user(user).access_token)}

    def issue_code(self, user):
        response = self.client.post(CREATE_URL, {}, format="json", **self.bearer(user))
        self.assertEqual(response.status_code, 200, response.content)
        return response.json()["code"]

    def redeem(self, code, **extra):
        return self.client.post(REDEEM_URL, {"code": code}, format="json", **extra)

    def identity_of(self, access):
        response = self.client.get(USER_URL, HTTP_AUTHORIZATION="Bearer " + access)
        self.assertEqual(response.status_code, 200)
        return response.json()["email"]

    def test_issuing_requires_authentication(self):
        self.assertEqual(self.client.post(CREATE_URL, {}, format="json").status_code, 401)

    def test_code_is_opaque_and_not_cacheable(self):
        response = self.client.post(CREATE_URL, {}, format="json", **self.bearer(self.patient_a))
        body = response.json()
        self.assertEqual(response["Cache-Control"], "no-store")
        self.assertGreaterEqual(len(body["code"]), 40)
        self.assertNotIn("a@example", body["code"])
        self.assertEqual(set(body), {"code", "expires_in"})

    def test_redeeming_returns_a_session_for_the_user_it_was_issued_to(self):
        response = self.redeem(self.issue_code(self.patient_a))
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.identity_of(response.json()["access"]), "patient.a@example.com")

    def test_redeeming_sets_the_same_cookies_as_a_login(self):
        response = self.redeem(self.issue_code(self.patient_a))
        self.assertIn("_auth", response.cookies)
        self.assertIn("_refresh", response.cookies)

    def test_code_works_only_once(self):
        code = self.issue_code(self.patient_a)
        self.assertEqual(self.redeem(code).status_code, 200)
        self.assertEqual(self.redeem(code).status_code, 401)

    def test_another_patients_session_on_the_request_does_not_change_the_result(self):
        """The stale HCW session of patient A must not decide who B becomes."""
        code = self.issue_code(self.patient_b)
        response = self.redeem(code, **self.bearer(self.patient_a))
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.identity_of(response.json()["access"]), "patient.b@example.com")

    def test_a_broken_or_expired_token_on_the_request_does_not_block_redeeming(self):
        code = self.issue_code(self.patient_a)
        response = self.redeem(code, HTTP_AUTHORIZATION="Bearer not.a.token")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.identity_of(response.json()["access"]), "patient.a@example.com")

    def test_each_code_is_bound_to_its_own_user(self):
        code_a = self.issue_code(self.patient_a)
        code_b = self.issue_code(self.patient_b)
        self.assertEqual(self.identity_of(self.redeem(code_b).json()["access"]), "patient.b@example.com")
        self.assertEqual(self.identity_of(self.redeem(code_a).json()["access"]), "patient.a@example.com")

    def test_tampered_or_malformed_codes_are_rejected_identically(self):
        code = self.issue_code(self.patient_a)
        tampered = code[:-1] + ("A" if code[-1] != "A" else "B")
        bodies = []
        for candidate in (tampered, "", "x", "x" * 43, None, 12345, ["list"]):
            response = self.redeem(candidate)
            self.assertEqual(response.status_code, 401, candidate)
            bodies.append(response.json())
        self.assertTrue(all(body == bodies[0] for body in bodies))
        # None of the failed attempts used up the real code.
        self.assertEqual(self.redeem(code).status_code, 200)

    def test_missing_code_field_is_rejected(self):
        self.assertEqual(self.client.post(REDEEM_URL, {}, format="json").status_code, 401)

    def test_expired_code_is_rejected(self):
        with mock.patch("api.views.AUTH_HANDOFF_TTL_SECONDS", 1):
            code = self.issue_code(self.patient_a)
        time.sleep(1.5)
        self.assertEqual(self.redeem(code).status_code, 401)

    def test_deactivated_user_cannot_be_signed_in_by_a_code(self):
        code = self.issue_code(self.patient_a)
        self.patient_a.is_active = False
        self.patient_a.save(update_fields=["is_active"])
        self.assertEqual(self.redeem(code).status_code, 401)

    def test_codes_are_not_stored_in_the_clear(self):
        code = self.issue_code(self.patient_a)
        self.assertIsNone(cache.get(code))
        self.assertIsNone(cache.get("auth-handoff:" + code))
