import { Component, inject, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';

import { AuthError, AuthService, authErrorMessage } from '../../core/services/auth.service';
import { BookingStateService } from '../../core/services/booking-state.service';

/**
 * How the patient signs in:
 * - `password`: the backend's `/auth/login/`, offered only when
 *   `enable_patient_password_login` is on. It is off by default, so this is not
 *   the primary path.
 * - `code`: the email or SMS verification-code flow
 *   (`/auth/send-verification-code/` then `/auth/token/`), which the backend
 *   supports for every patient account.
 */
export type LoginMode = 'password' | 'code';

@Component({
  selector: 'app-booking-login',
  imports: [CommonModule, FormsModule],
  templateUrl: './booking-login.html',
  styleUrl: './booking-login.scss',
})
export class BookingLogin implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  /** Read only, to prefill the account the booking is for. Never written to. */
  private readonly bookingState = inject(BookingStateService);

  mode: LoginMode = 'code';
  configLoaded = false;
  registrationEnabled = false;

  email = '';
  password = '';
  codeSent = false;
  verificationCode = '';
  /**
   * Handle issued by `send-verification-code/`. It is not a credential on its
   * own: the backend only accepts it together with the code that was sent, so it
   * is safe to hold in memory for the life of this page and never persisted.
   */
  private authToken = '';

  isSubmitting = false;
  errorMessage: string | null = null;
  notice: string | null = null;

  get isPasswordMode(): boolean {
    return this.mode === 'password';
  }

  get canSubmitPassword(): boolean {
    return !!this.email.trim() && !!this.password && !this.isSubmitting;
  }

  get canRequestCode(): boolean {
    return !!this.email.trim() && !this.isSubmitting;
  }

  get canSubmitCode(): boolean {
    return this.codeSent && !!this.verificationCode.trim() && !this.isSubmitting;
  }

  ngOnInit(): void {
    this.auth.getAuthConfig().subscribe({
      next: (config) => {
        this.configLoaded = true;
        this.registrationEnabled = config.registration_enabled && !config.force_temporary_patients;
        this.mode = config.enable_patient_password_login ? 'password' : 'code';
        this.prefillFromDraft();
      },
      error: () => {
        // The config decides which sign-in option to offer. When it cannot be
        // read, fall back to the verification-code path, which works for every
        // patient account rather than assuming password login is available.
        this.configLoaded = true;
        this.mode = 'code';
        this.prefillFromDraft();
      },
    });
  }

  /** Prefill the account the booking is being made for, when known. */
  private prefillFromDraft(): void {
    const draftEmail = this.bookingState.getDraft().patient?.email;
    if (draftEmail && !this.email) {
      this.email = draftEmail;
    }
  }

  switchMode(mode: LoginMode): void {
    if (this.mode === mode) return;
    this.mode = mode;
    this.codeSent = false;
    this.authToken = '';
    this.verificationCode = '';
    this.errorMessage = null;
    this.notice = null;
  }

  /** Start over on the code step: a fresh handle is needed for a new code. */
  resetVerificationCode(): void {
    this.codeSent = false;
    this.authToken = '';
    this.verificationCode = '';
    this.errorMessage = null;
    this.notice = null;
  }

  submitPassword(): void {
    if (!this.canSubmitPassword) return;

    this.isSubmitting = true;
    this.errorMessage = null;
    this.notice = null;

    this.auth
      .login({ email: this.email.trim(), password: this.password })
      .subscribe({
        next: () => this.onSignedIn(),
        error: (error) => this.onFailure('Unable to sign in. Please try again.', error),
      });
  }

  requestVerificationCode(): void {
    if (!this.canRequestCode) return;

    this.isSubmitting = true;
    this.errorMessage = null;
    this.notice = null;

    this.auth.sendVerificationCode(this.email.trim()).subscribe({
      next: (response) => {
        this.isSubmitting = false;

        // The backend answers the same 200 for an unknown address, without an
        // auth_token, so an unusable address only surfaces on the next step.
        if (!response.auth_token) {
          this.codeSent = false;
          this.errorMessage =
            'We could not send a code to that address. Please check the email and try again.';
          return;
        }

        this.codeSent = true;
        this.authToken = response.auth_token ?? '';
        this.notice = `We sent a code to ${this.email.trim()}. Enter it below to sign in.`;
      },
      error: (error) => this.onFailure('Unable to send a code. Please try again.', error),
    });
  }

  submitVerificationCode(): void {
    if (!this.canSubmitCode) return;

    this.isSubmitting = true;
    this.errorMessage = null;
    this.notice = null;

    this.auth
      .loginWithCode({
        auth_token: this.authToken,
        verification_code: this.verificationCode.trim(),
      })
      .subscribe({
        next: (outcome) => {
          if (outcome.status === 'authenticated') {
            this.onSignedIn();
            return;
          }

          // The view asked for a code that was not supplied or was wrong; the
          // patient must request a fresh one rather than keep guessing.
          this.isSubmitting = false;
          this.codeSent = false;
          this.verificationCode = '';
          this.errorMessage =
            'That code did not work. Please request a new one.';
        },
        error: (error) => this.onFailure('Unable to sign in. Please try again.', error),
      });
  }

  goBackToPayment(): void {
    // The appointment and patient details are in the booking draft, so returning
    // to the payment step needs no parameters.
    this.router.navigate(['/booking/payment']);
  }

  goToRegister(): void {
    this.router.navigate(['/booking/register']);
  }

  /**
   * Continue the booking journey once the identity is confirmed.
   *
   * The session is only reported as authenticated after the backend has
   * confirmed it, so a navigation here always follows a real sign-in.
   */
  private onSignedIn(): void {
    this.isSubmitting = false;
    this.password = '';
    this.verificationCode = '';
    this.errorMessage = null;
    this.router.navigate(['/booking/payment']);
  }

  private onFailure(fallback: string, error: unknown): void {
    this.isSubmitting = false;
    this.errorMessage = authErrorMessage(error, fallback);

    // When the backend rejects the auth token itself it is dead, so the code step
    // is useless and the patient has to request a fresh one. A merely wrong code
    // leaves the token valid, so the code is kept so it can be retyped.
    if (error instanceof AuthError && error.reason === 'invalid_auth_token') {
      this.resetVerificationCode();
    }
  }
}
