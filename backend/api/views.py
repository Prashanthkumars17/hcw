import hashlib
import secrets
from datetime import timedelta

from constance import config
from consultations.models import Participant
from dj_rest_auth.jwt_auth import set_jwt_cookies
from django.conf import settings as django_settings
from django.core.cache import cache
from django.contrib.contenttypes.models import ContentType
from django.shortcuts import render
from django.utils import timezone
from drf_spectacular.utils import extend_schema
from messaging.models import Message
from rest_framework import status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from core.authentication import TenantRefreshToken
from core.throttling import AnonymousTokenRateThrottle, AuthHandoffRateThrottle
from users.models import User

MAX_VERIFICATION_ATTEMPTS = getattr(django_settings, "MAX_VERIFICATION_ATTEMPTS", 3)
TOKEN_GRACE_PERIOD = timedelta(
    minutes=getattr(django_settings, "TOKEN_GRACE_PERIOD_MINUTES", 5)
)

# Cross-application sign-in hand-off (WaruWenJo -> patient app).
AUTH_HANDOFF_TTL_SECONDS = getattr(django_settings, "AUTH_HANDOFF_TTL_SECONDS", 60)


def _handoff_cache_key(code):
    """Cache key for a hand-off code. Only a digest is stored, never the code,
    and the tenant schema is part of the key (django_tenants.cache.make_key)."""
    return "auth-handoff:" + hashlib.sha256(code.encode()).hexdigest()


class IdentityView(APIView):
    """
    Public, unauthenticated endpoint that identifies the backend as a genuine
    HCW instance. Used by native apps to validate a deeplink host before
    trusting it (and before sending any credentials).
    """

    permission_classes = [AllowAny]
    authentication_classes = []

    @extend_schema(
        summary="Backend identity probe",
        description="Returns a known marker proving the host is a HCW backend.",
        responses={
            200: {
                "description": "Identity payload",
                "content": {
                    "application/json": {
                        "example": {
                            "product": "hcw",
                             "product_name": "WaruWenJo",
                        }
                    }
                },
            },
        },
    )
    def get(self, request):
        from users.models import Organisation  # local import to avoid cycles

        main_org = Organisation.objects.filter(is_main=True).first()
        return Response(
            {
                "product": "hcw",
                "product_name": "WaruWenJo",
                "instance_name": main_org.name if main_org else None,
                # JSON blob signed by Iabsis: {"host","exp","sig"}. Empty if not set.
                "signature": config.instance_signature or None,
            }
        )


class AnonymousTokenAuthView(APIView):
    """
    Authenticate using auth_token and return JWT token.
    Within 5 minutes of token creation, no verification code is needed.
    After 5 minutes, a verification code is sent by email and must be provided.
    """

    permission_classes = [AllowAny]
    throttle_classes = [AnonymousTokenRateThrottle]

    @extend_schema(
        summary="Anonymous Token Authentication",
        description="Authenticate using auth_token and return JWT token. Within 5 minutes of token creation, direct access is granted. After that, a verification code is required.",
        request={
            "application/json": {
                "type": "object",
                "properties": {
                    "auth_token": {
                        "type": "string",
                        "description": "Authentication token from participant",
                        "example": "550e8400-e29b-41d4-a716-446655440000",
                    },
                    "verification_code": {
                        "type": "string",
                        "description": "6-digit verification code (required if token grace period has expired)",
                        "example": "123456",
                        "minLength": 6,
                        "maxLength": 6,
                    },
                },
                "required": ["auth_token"],
            }
        },
        responses={
            200: {
                "description": "Authentication successful",
                "content": {
                    "application/json": {
                        "example": {
                            "access": "<access-jwt-token>",
                            "refresh": "<refresh-jwt-token>",
                            "user_id": 123,
                        }
                    }
                },
            },
            202: {
                "description": "Verification code sent",
                "content": {
                    "application/json": {
                        "example": {
                            "requires_verification": True,
                            "message": "Verification code sent. Please provide verification_code in next request.",
                        }
                    }
                },
            },
            400: {
                "description": "Bad request",
                "content": {
                    "application/json": {
                        "examples": {
                            "missing_token": {
                                "summary": "Missing auth token",
                                "value": {"error": "auth_token is required"},
                            },
                        }
                    }
                },
            },
            401: {
                "description": "Unauthorized",
                "content": {
                    "application/json": {
                        "examples": {
                            "invalid_token": {
                                "summary": "Invalid auth token",
                                "value": {"error": "Invalid auth_token"},
                            },
                            "invalid_code": {
                                "summary": "Invalid verification code",
                                "value": {"error": "Invalid verification_code"},
                            },
                        }
                    }
                },
            },
            429: {
                "description": "Too many attempts",
                "content": {
                    "application/json": {
                        "example": {
                            "error": "Too many verification attempts. Please request a new code."
                        }
                    }
                },
            },
        },
    )
    def post(self, request):
        auth_token = request.data.get("auth_token")
        verification_code = request.data.get("verification_code")

        if not auth_token:
            return Response(
                {"error": "auth_token is required"}, status=status.HTTP_400_BAD_REQUEST
            )

        try:
            user = User.objects.get(one_time_auth_token=auth_token)

            now = timezone.now()

            # Users without an email cannot receive a verification code (the
            # code flow is email-only on the patient side), so they always
            # authenticate via the magic-link token alone. Same for users
            # explicitly configured with `manual` communication.
            is_manual_access = (
                not user.email
                or user.communication_method == "manual"
            )

            if is_manual_access:
                # For temporary users without contact info, use longer expiry period
                token_expiry = timedelta(hours=config.temporary_participant_token_expiry_hours)
                token_valid = (
                    user.verification_code_created_at
                    and (now - user.verification_code_created_at) < token_expiry
                )

                if not token_valid:
                    return Response(
                        {"error": "Token expired. Please request a new access link."},
                        status=status.HTTP_401_UNAUTHORIZED,
                    )

                # Token is valid, authenticate directly
                user.verification_code_created_at = now
                user.save(update_fields=["verification_code_created_at"])
            else:
                # For regular users, use grace period + verification code flow
                token_within_grace = (
                    user.verification_code_created_at
                    and (now - user.verification_code_created_at) < TOKEN_GRACE_PERIOD
                )

                if token_within_grace:
                    # Within grace period: direct authentication
                    user.verification_code_created_at = now
                    user.save(update_fields=["verification_code_created_at"])
                else:
                    # Grace period expired: verification code required
                    if not verification_code:
                        user.verification_code = 100000 + secrets.randbelow(900000)
                        user.verification_attempts = 0
                        user.save(
                            update_fields=["verification_code", "verification_attempts"]
                        )

                        Message.objects.create(
                            sent_to=user,
                            template_system_name="your_authentication_code",
                            content_type=ContentType.objects.get_for_model(user),
                            object_id=user.pk,
                        )

                        return Response(
                            {
                                "requires_verification": True,
                                "message": "Verification code sent. Please provide verification_code in next request.",
                            },
                            status=status.HTTP_202_ACCEPTED,
                        )

                    if user.verification_attempts >= MAX_VERIFICATION_ATTEMPTS:
                        user.verification_code = None

                        user.received_messages.filter(
                            template_system_name='your_authentication_code').delete()

                        user.verification_attempts = 0
                        user.save(
                            update_fields=["verification_code", "verification_attempts"]
                        )
                        return Response(
                            {
                                "error": "Too many verification attempts. Please request a new code."
                            },
                            status=status.HTTP_429_TOO_MANY_REQUESTS,
                        )

                    if str(user.verification_code).zfill(6) != str(verification_code).zfill(
                        6
                    ):
                        user.verification_attempts += 1
                        user.save(update_fields=["verification_attempts"])
                        return Response(
                            {"error": "Invalid verification_code"},
                            status=status.HTTP_401_UNAUTHORIZED,
                        )

                    # Successful verification: reset and start new grace period
                    user.verification_code = None

                    user.received_messages.filter(
                        template_system_name='your_authentication_code').delete()
                    
                    user.verification_attempts = 0
                    user.verification_code_created_at = now
                    user.save(
                        update_fields=[
                            "verification_code",
                            "verification_attempts",
                            "verification_code_created_at",
                        ]
                    )

            # A temporary guest has no usable password, so it starts inactive to
            # keep it out of password login. Once it has proven possession of its
            # one-time auth token, activate it so the JWT issued here can be used
            # for protected endpoints (consultation access, status retrieval).
            if user.temporary and not user.is_active:
                user.is_active = True
                user.save(update_fields=["is_active"])

            refresh = TenantRefreshToken.for_user(user)

            return Response(
                {
                    "access": str(refresh.access_token),
                    "refresh": str(refresh),
                    "user_id": user.id,
                    "tenant_id": refresh['tenant_id'],
                },
                status=status.HTTP_200_OK,
            )

        except User.DoesNotExist:
            return Response(
                {"error": "Invalid auth_token"}, status=status.HTTP_401_UNAUTHORIZED
            )


class AuthHandoffCreateView(APIView):
    """
    Issue a short-lived, single-use code that lets another front-end of this
    instance (the patient app) open a session for the user making this call.

    The code is opaque and random, bound server-side to the authenticated user
    and the tenant, valid for ``AUTH_HANDOFF_TTL_SECONDS`` and redeemable once.
    It is not a token and carries no identity; the caller's identity comes only
    from the credentials on this request.
    """

    permission_classes = [IsAuthenticated]
    throttle_classes = [AuthHandoffRateThrottle]

    @extend_schema(
        summary="Create a sign-in hand-off code",
        description="Returns a one-time code, valid for a short time, that "
        "POST /auth/handoff/redeem/ exchanges for a session of this same user.",
        request=None,
        responses={200: {"type": "object", "properties": {
            "code": {"type": "string"}, "expires_in": {"type": "integer"}}}},
    )
    def post(self, request):
        code = secrets.token_urlsafe(32)
        cache.set(
            _handoff_cache_key(code),
            {"user_id": request.user.pk},
            AUTH_HANDOFF_TTL_SECONDS,
        )
        response = Response({"code": code, "expires_in": AUTH_HANDOFF_TTL_SECONDS})
        response["Cache-Control"] = "no-store"
        return response


class AuthHandoffRedeemView(APIView):
    """
    Exchange a hand-off code for a session of the user it was issued to.

    Deliberately ignores any credentials already on the request
    (``authentication_classes = []``): a stale or expired token from an earlier
    session must neither authorise nor break the exchange, and never decides
    whose session is returned. The code alone does, and it works once.
    Every failure is the same 401, so nothing is revealed about why.
    """

    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [AuthHandoffRateThrottle]

    def post(self, request):
        invalid = Response(
            {"detail": "Invalid or expired hand-off code.", "code": "handoff_invalid"},
            status=status.HTTP_401_UNAUTHORIZED,
        )
        invalid["Cache-Control"] = "no-store"

        code = request.data.get("code") if hasattr(request.data, "get") else None
        if not isinstance(code, str) or not 20 <= len(code) <= 200:
            return invalid

        key = _handoff_cache_key(code)
        payload = cache.get(key)
        # delete() reports whether this caller removed the key, so of two
        # concurrent redemptions only one can win.
        if not payload or not cache.delete(key):
            return invalid

        user = User.objects.filter(pk=payload["user_id"], is_active=True).first()
        if user is None:
            return invalid

        refresh = TenantRefreshToken.for_user(user)
        access = str(refresh.access_token)
        response = Response({"access": access, "refresh": str(refresh)})
        # Same cookies a normal login sets, so the patient app's cookie state
        # matches the session it was just given.
        set_jwt_cookies(response, access, str(refresh))
        response["Cache-Control"] = "no-store"
        return response
