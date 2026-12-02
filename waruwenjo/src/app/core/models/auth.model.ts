/**
 * Contracts of the HCW authentication API, as implemented by the backend.
 *
 * Every interface below mirrors an existing serializer or view:
 *   - LoginRequest / LoginResponse    backend/users/serializers.py (LoginSerializer)
 *                                     backend/api/urls.py (auth/login/)
 *   - RegisterRequest / RegisterResponse
 *                                     backend/users/serializers.py (RegisterSerializer)
 *                                     backend/users/views.py (RegisterView)
 *   - TokenAuthRequest / TokenAuthResponse
 *                                     backend/api/views.py (AnonymousTokenAuthView)
 *                                     backend/api/urls.py (auth/token/)
 *   - TokenRefreshRequest / TokenRefreshResponse
 *                                     rest_framework_simplejwt (TokenRefreshSerializer)
 *                                     backend/api/urls.py (auth/token/refresh/)
 *   - LogoutRequest / LogoutResponse  dj_rest_auth (LogoutView)
 *                                     backend/api/urls.py (auth/logout/)
 *   - SendVerificationCodeRequest / SendVerificationCodeResponse
 *                                     backend/users/views.py (SendVerificationCodeView)
 *   - VerifyEmailResponse             backend/users/views.py (EmailVerifyView)
 *   - PasswordResetRequest / PasswordResetConfirmRequest / PasswordResetResponse
 *                                     backend/users/views.py (PasswordResetView,
 *                                     PasswordResetConfirmView)
 *   - AuthUser                        backend/users/serializers.py (UserDetailsSerializer),
 *                                     exposed by auth/user/ and embedded in the login response
 *
 * No field is invented: optional marks what the corresponding view may omit or
 * only returns on some status codes. The client is expected to send
 * `Authorization: Bearer <access>` on every authenticated call.
 */

/** `POST /api/auth/login/` — `LoginSerializer` (email + password). */
export interface LoginRequest {
  email: string;
  password: string;
}

/**
 * Login response, as shaped by dj_rest_auth's `JWTSerializer`. `refresh` is only
 * sent because `REST_AUTH.JWT_AUTH_HTTPONLY` is False
 * (backend/core/settings.py); the backend also sets the `_auth`/`_refresh`
 * cookies, which this frontend does not rely on.
 */
export interface LoginResponse {
  access: string;
  refresh: string;
  user: AuthUser;
}

/** `POST /api/auth/registration/` — `RegisterSerializer`. */
export interface RegisterRequest {
  email: string;
  password1: string;
  password2: string;
  first_name?: string;
  last_name?: string;
}

/**
 * `POST /api/auth/registration/` — `RegisterSerializer` / `RegisterView`.
 *
 * A genuinely new registration returns the same shape as login
 * (`access`, `refresh`, `user`) and signs the patient in. A duplicate email
 * returns only `detail` and never issues tokens.
 */
export interface RegisterResponse {
  detail?: string;
  access?: string;
  refresh?: string;
  user?: AuthUser;
}

/**
 * `POST /api/auth/token/` — passwordless login with the `auth_token` returned by
 * `send-verification-code/`. `verification_code` is required once the grace
 * period has expired.
 */
export interface TokenAuthRequest {
  auth_token: string;
  verification_code?: string;
}

/**
 * Anonymous token authentication outcome. The view answers 200 with the tokens,
 * 202 when a verification code was just sent, and 4xx with an `error` message.
 */
export interface TokenAuthResponse {
  access?: string;
  refresh?: string;
  user_id?: number;
  tenant_id?: number;
  requires_verification?: boolean;
  message?: string;
  error?: string;
}

/** `POST /api/auth/token/refresh/` — simplejwt, with rotation enabled. */
export interface TokenRefreshRequest {
  refresh: string;
}

/** `refresh` is present because `ROTATE_REFRESH_TOKENS` is True. */
export interface TokenRefreshResponse {
  access: string;
  refresh: string;
}

/**
 * `POST /api/auth/logout/`. The refresh token is passed in the body because
 * `REST_AUTH.JWT_AUTH_HTTPONLY` is False. Note that the backend has no
 * `token_blacklist` app installed, so this only clears the cookies.
 */
export interface LogoutRequest {
  refresh: string;
}

export interface LogoutResponse {
  detail: string;
}

/** `POST /api/auth/send-verification-code/` — `{ email }`. */
export interface SendVerificationCodeRequest {
  email: string;
}

/** `auth_token` is returned by the view and must be kept for `TokenAuthRequest`. */
export interface SendVerificationCodeResponse {
  detail: string;
  auth_token?: string;
}

/** `GET /api/auth/verify-email/?token=...` — `EmailVerifyView`. */
export interface VerifyEmailResponse {
  detail: string;
}

/** `POST /api/auth/password/reset/` — dj_rest_auth `PasswordResetSerializer`. */
export interface PasswordResetRequest {
  email: string;
}

/** `POST /api/auth/password/reset/confirm/` — dj_rest_auth reset confirm. */
export interface PasswordResetConfirmRequest {
  uid: string;
  token: string;
  new_password1: string;
  new_password2: string;
}

/** Password reset and reset-confirm both answer with a detail message. */
export interface PasswordResetResponse {
  detail: string;
}

/**
 * Patient identity, as returned by `GET /api/auth/user/` (`UserDetailsSerializer`)
 * and embedded in the login response. This is the subset WaruWenJo needs to
 * recognise the signed-in patient and prefill the booking details form; the
 * serializer exposes more fields, none of which are invented here.
 */
export interface AuthUser {
  pk: number;
  email: string;
  first_name?: string;
  last_name?: string;
  picture?: string | null;
  mobile_phone_number?: string | null;
  date_of_birth?: string | null;
  gender?: string | null;
  timezone?: string | null;
  communication_method?: 'email' | 'sms' | 'whatsapp' | 'push' | 'manual';
  preferred_language?: string | null;
  temporary?: boolean;
  is_practitioner?: boolean;
}

/**
 * Authentication flags published by `GET /api/config/` (`AppConfigView`) that
 * drive which login and registration options WaruWenJo may offer.
 */
export interface AuthConfig {
  /** `constance.enable_registration`: false hides the registration form. */
  registration_enabled: boolean;
  /** `constance.disable_password_login`: practitioners are pushed to SSO. */
  disable_password_login: boolean;
  /** `constance.enable_patient_password_login`: false means email/SMS code only. */
  enable_patient_password_login: boolean;
  /** `constance.force_temporary_patients`: true disables permanent accounts. */
  force_temporary_patients: boolean;
}
