import { Component, inject, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';

import { AuthService, authErrorMessage } from '../../core/services/auth.service';
import { BookingStateService } from '../../core/services/booking-state.service';
import { RegisterResponse } from '../../core/models/auth.model';

@Component({
  selector: 'app-booking-register',
  imports: [CommonModule, FormsModule],
  templateUrl: './booking-register.html',
  styleUrl: './booking-register.scss',
})
export class BookingRegister implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly bookingState = inject(BookingStateService);

  firstName = '';
  lastName = '';
  email = '';
  password = '';
  confirmPassword = '';

  configLoaded = false;

  isSubmitting = false;
  errorMessage: string | null = null;

  ngOnInit(): void {
    this.auth.getAuthConfig().subscribe({
      next: () => {
        this.configLoaded = true;
      },
      error: () => {
        // Without the config, still offer the form: a disabled setup is answered
        // by the backend with a clear message, which is more informative than a
        // blank page.
        this.configLoaded = true;
      },
    });

    // The patient already gave their details on the booking-details step, so
    // reuse them instead of asking twice.
    const draftPatient = this.bookingState.getDraft().patient ?? {};
    this.firstName = draftPatient.firstName ?? '';
    this.lastName = draftPatient.lastName ?? '';
    this.email = draftPatient.email ?? '';
  }

  get canSubmit(): boolean {
    return (
      !!this.firstName.trim() &&
      !!this.lastName.trim() &&
      !!this.email.trim() &&
      this.password.length > 0 &&
      !!this.confirmPassword &&
      this.passwordsMatch &&
      !this.isSubmitting
    );
  }

  get passwordsMatch(): boolean {
    return this.password === this.confirmPassword;
  }

  submit(): void {
    if (!this.canSubmit) return;

    this.isSubmitting = true;
    this.errorMessage = null;

    this.auth
      .register({
        email: this.email.trim(),
        password1: this.password,
        password2: this.confirmPassword,
        first_name: this.firstName.trim(),
        last_name: this.lastName.trim(),
      })
      .subscribe({
        next: (response: RegisterResponse) => {
          this.isSubmitting = false;
          // Persist the patient identity so the payment step can show it.
          this.bookingState.savePatient({
            firstName: this.firstName.trim(),
            lastName: this.lastName.trim(),
            email: this.email.trim(),
          });
          // The credentials are dropped from memory once the account exists.
          this.password = '';
          this.confirmPassword = '';
          // A genuinely new account returns tokens, so continue straight to the
          // payment step; a duplicate email goes to sign-in instead.
          if (response?.access && response?.refresh) {
            this.router.navigate(['/booking/payment']);
          } else {
            this.router.navigate(['/booking/login']);
          }
        },
        error: (error) => {
          this.isSubmitting = false;
          this.errorMessage = authErrorMessage(
            error,
            'Unable to create your account. Please try again.',
          );
        },
      });
  }

  /**
   * Move to the sign-in page with the booking draft untouched.
   *
   * The appointment and patient details stay in the booking draft, so the patient
   * continues the same booking after signing in.
   */
  goToLogin(): void {
    this.router.navigate(['/booking/login']);
  }

  goBackToPayment(): void {
    this.router.navigate(['/booking/payment']);
  }
}
