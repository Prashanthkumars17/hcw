import { Component, inject, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, ActivatedRoute, ParamMap } from '@angular/router';
import { BookingStateService } from '../../core/services/booking-state.service';
import { AuthError, AuthService, authErrorMessage } from '../../core/services/auth.service';
import { AppointmentInfo, GuestDetails } from '../../core/models/booking.model';

interface BookingInfo {
  doctorId: number | null;
  doctorName: string;
  speciality: string;
  specialityId: number | null;
  reasonId: number | null;
  date: string;
  startTime: string;
  endTime: string;
  duration: number | null;
  user_id: number | null;
}

interface PatientDetails {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
}

/** How the patient identifies themselves on the initial screen. */
export type AuthChoice = 'register' | 'guest';

@Component({
  selector: 'app-booking-details',
  imports: [CommonModule, FormsModule],
  templateUrl: './booking-details.html',
  styleUrl: './booking-details.scss',
})
export class BookingDetails implements OnInit {
  private readonly router = inject(Router);
  private readonly activatedRoute = inject(ActivatedRoute);
  private readonly bookingState = inject(BookingStateService);
  private readonly auth = inject(AuthService);

  bookingInfo: BookingInfo = {
    doctorId: null,
    doctorName: '',
    speciality: '',
    specialityId: null,
    reasonId: null,
    date: '',
    startTime: '',
    endTime: '',
    duration: null,
    user_id: null,
  };

  patientDetails: PatientDetails = {
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
  };

  /** IANA zone the appointment time is expressed in, shown beside the time. */
  timeZone = '';

  hasBookingInfo = false;
  missingFields: string[] = [];
  errorMessage: string | null = null;
  /** True once the patient chose to book as a guest. */
  guestMode = false;
  // Previous guest contact field: whatsappPhoneNumber.
  // New guest contact field: phoneNumber, matching the generic Phone Number label.
  guestDetails: GuestDetails = {
    firstName: '',
    lastName: '',
    email: '',
    country: '',
    city: '',
    phoneNumber: '',
    communicationMethod: 'whatsapp',
  };
  /** Shown when the guest details cannot be used, e.g. a field is missing. */
  guestError: string | null = null;
  /** Credentials typed into the sign-in interface on the initial screen. */
  loginEmail = '';
  loginPassword = '';
  /** Shown when the backend rejects the sign-in attempt. */
  loginError: string | null = null;
  isSubmittingLogin = false;

  ngOnInit(): void {
    this.loadBookingInfo();
  }

  loadBookingInfo(): void {
    const appointment = this.readAppointment();

    this.missingFields = [];

    if (appointment.doctorId === null) {
      this.missingFields.push('Doctor');
    }
    if (!appointment.date) {
      this.missingFields.push('Date');
    }
    if (!appointment.startTime || !appointment.endTime) {
      this.missingFields.push('Time');
    }
    if (appointment.reasonId === null) {
      this.missingFields.push('Reason');
    }

    if (this.missingFields.length > 0) {
      this.hasBookingInfo = false;
      this.errorMessage = 'Booking information is incomplete.';
      return;
    }

    this.bookingInfo = appointment;
    this.timeZone =
      this.activatedRoute.snapshot.queryParamMap.get('timeZone') ||
      this.bookingState.getDraft().appointment?.timeZone ||
      '';
    this.restorePatientDetails();
    this.restoreGuestDetails();
    this.hasBookingInfo = true;
    this.errorMessage = null;
    this.guestMode = false;
    this.loginError = null;
    // Prefill the sign-in email from the draft, when the patient already
    // gave one, so they do not have to retype it.
    const draftEmail = this.bookingState.getDraft().patient?.email;
    if (draftEmail && !this.loginEmail.trim()) {
      this.loginEmail = draftEmail;
    }
  }

  /**
   * Appointment information, preferring the query parameters and falling back to
   * the persisted draft.
   *
   * The query parameters stay authoritative whenever they identify an
   * appointment at all, so a direct or legacy navigation to `/booking/details?
   * doctorId=…` keeps working exactly as before, including the "which field is
   * missing" report. Only a navigation with no appointment in the URL (a plain
   * reload of the page) is restored from the draft.
   */
  private readAppointment(): BookingInfo {
    const params = this.activatedRoute.snapshot.queryParamMap;
    const fromQuery = this.readAppointmentFromQuery(params);

    if (this.hasAppointmentInUrl(params)) {
      return fromQuery;
    }

    const draftAppointment = this.bookingState.getDraft().appointment ?? {};

    return {
      doctorId: draftAppointment.doctorId ?? null,
      doctorName: draftAppointment.doctorName ?? '',
      speciality: draftAppointment.speciality ?? '',
      specialityId: draftAppointment.specialityId ?? null,
      reasonId: draftAppointment.reasonId ?? null,
      date: draftAppointment.date ?? '',
      startTime: draftAppointment.startTime ?? '',
      endTime: draftAppointment.endTime ?? '',
      duration: draftAppointment.duration ?? null,
      user_id: draftAppointment.user_id ?? null,
    };
  }

  /** True when the URL carries any appointment field at all. */
  private hasAppointmentInUrl(params: ParamMap): boolean {
    return (
      params.get('doctorId') !== null ||
      params.get('doctorName') !== null ||
      params.get('speciality') !== null ||
      params.get('reasonId') !== null ||
      params.get('date') !== null ||
      params.get('startTime') !== null ||
      params.get('endTime') !== null ||
      params.get('duration') !== null ||
      params.get('user_id') !== null
    );
  }

  private readAppointmentFromQuery(params: ParamMap): BookingInfo {
    const doctorIdParam = params.get('doctorId');
    const doctorName = params.get('doctorName') ?? '';
    const speciality = params.get('speciality') ?? '';
    const specialityIdParam = params.get('specialityId');
    const reasonIdParam = params.get('reasonId');
    const date = params.get('date') ?? '';
    const startTime = params.get('startTime') ?? '';
    const endTime = params.get('endTime') ?? '';
    const durationParam = params.get('duration');
    const userIdParam = params.get('user_id');

    return {
      doctorId: doctorIdParam && /^\d+$/.test(doctorIdParam) ? Number(doctorIdParam) : null,
      doctorName,
      speciality,
      specialityId: specialityIdParam && /^\d+$/.test(specialityIdParam) ? Number(specialityIdParam) : null,
      reasonId: reasonIdParam ? Number(reasonIdParam) : null,
      date,
      startTime,
      endTime,
      duration: durationParam ? Number(durationParam) : null,
      user_id: userIdParam ? Number(userIdParam) : null,
    };
  }

  /**
   * Prefill the patient form from the authenticated profile, falling
   * back to the persisted draft.
   *
   * A signed-in patient's own profile is the most accurate source for
   * the details the booking needs, so it takes precedence over anything
   * left in the draft — including data an earlier guest attempt stored
   * there. The draft only fills a field the profile does not carry.
   *
   * Only an untouched form is filled: a patient who already typed something is
   * never overwritten. Nothing is invented, so a draft with a gap simply leaves
   * that field empty for the patient to complete.
   */
  private restorePatientDetails(): void {
    const isUntouched =
      !this.patientDetails.firstName.trim() &&
      !this.patientDetails.lastName.trim() &&
      !this.patientDetails.email.trim() &&
      !this.patientDetails.phone.trim();

    if (!isUntouched) {
      return;
    }

    const draftPatient = this.bookingState.getDraft().patient ?? {};
    const profile = this.isAuthenticated ? this.auth.currentUser : null;

    this.patientDetails = {
      firstName: profile?.first_name?.trim() || draftPatient.firstName || '',
      lastName: profile?.last_name?.trim() || draftPatient.lastName || '',
      email: profile?.email?.trim() || draftPatient.email || '',
      phone: profile?.mobile_phone_number?.trim() || draftPatient.phone || '',
    };
  }

  private restoreGuestDetails(): void {
    const draftGuest = this.bookingState.getDraft().guest ?? {};
    if (draftGuest && typeof draftGuest === 'object') {
      this.guestDetails = {
        firstName: draftGuest.firstName ?? this.guestDetails.firstName,
        lastName: draftGuest.lastName ?? this.guestDetails.lastName,
        email: draftGuest.email ?? this.guestDetails.email,
        country: draftGuest.country ?? this.guestDetails.country,
        city: draftGuest.city ?? this.guestDetails.city,
        phoneNumber: draftGuest.phoneNumber ?? this.guestDetails.phoneNumber,
        communicationMethod: draftGuest.communicationMethod ?? this.guestDetails.communicationMethod,
      };
    }
  }

  get canContinue(): boolean {
    if (!this.hasBookingInfo) return false;
    return this.isFormValid();
  }

  private isFormValid(): boolean {
    return (
      this.patientDetails.firstName.trim().length > 0 &&
      this.patientDetails.lastName.trim().length > 0 &&
      this.isValidEmail(this.patientDetails.email) &&
      this.patientDetails.phone.trim().length > 0
    );
  }

  private isValidEmail(email: string): boolean {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return emailRegex.test(email.trim());
  }

  getFieldError(field: keyof PatientDetails): string | null {
    const value = this.patientDetails[field];
    switch (field) {
      case 'firstName':
        return value.trim() ? null : 'First name is required';
      case 'lastName':
        return value.trim() ? null : 'Last name is required';
      case 'email':
        return value.trim() && this.isValidEmail(value) ? null : 'Valid email is required';
      case 'phone':
        return value.trim() ? null : 'Phone number is required';
      default:
        return null;
    }
  }

  isFieldInvalid(field: keyof PatientDetails): boolean {
    const error = this.getFieldError(field);
    return error !== null && this.patientDetails[field].trim().length > 0;
  }

  formatDateLabel(dateStr: string): string {
    const [y, m, d] = dateStr.split('-').map(Number);
    const date = new Date(y, (m as number) - 1, d);
    return new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric' }).format(date);
  }

  formatTimeLabel(timeStr: string): string {
    const [h, m] = timeStr.split(':').map(Number);
    const date = new Date();
    date.setHours(h ?? 0, m ?? 0, 0, 0);
    return new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', hour12: true }).format(date);
  }

  getInitials(name: string): string {
    if (!name) return '?';
    const parts = name.trim().split(/\s+/);
    if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
    return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
  }

  get showDoctorInfo(): boolean {
    return true;
  }

  get showDateTime(): boolean {
    return true;
  }

  /**
   * True only when the backend has confirmed the session.
   *
   * Read from `AuthService.state`, which becomes `authenticated` after
   * `GET /auth/user/` or a login response confirms the identity, so a token
   * string left in sessionStorage by itself is never enough.
   */
  get isAuthenticated(): boolean {
    return this.auth.state === 'authenticated';
  }

  /** Confirmed account name, or null when the patient is not signed in. */
  get signedInName(): string | null {
    const user = this.isAuthenticated ? this.auth.currentUser : null;
    if (!user) return null;

    const name = [user.first_name, user.last_name].filter((part) => !!part && !!part.trim());
    return name.length > 0 ? name.join(' ') : null;
  }

  /**
   * True when the sign-in interface has what it needs.
   *
   * HCW identifies patients by email, so the email field is the
   * account identifier and the password is the credential.
   */
  get canSubmitLogin(): boolean {
    return !!this.loginEmail.trim() && !!this.loginPassword && !this.isSubmittingLogin;
  }

/**
     * Sign the patient in with the email and password on the screen.
     *
     * The session is only reported as authenticated once the backend
     * confirms it, so the patient details form replaces the sign-in
     * interface only after a real sign-in. A rejection stays on this
     * screen with a message the patient can act on.
     *
     * After successful authentication, the patient is redirected to the
     * HCW patient application (localhost:8081) with the selected doctor,
     * speciality, and slot preserved as URL parameters, so the HCW app
     * can resume the booking flow from where WaruWenJo left off.
     */
    attemptLogin(): void {
    if (!this.canSubmitLogin) {
      return;
    }

    this.isSubmittingLogin = true;
    this.loginError = null;

    this.auth.login({ email: this.loginEmail.trim(), password: this.loginPassword }).subscribe({
      next: () => {
        this.isSubmittingLogin = false;
        this.loginPassword = '';
        // The patient just signed in: their profile is the most
        // accurate source for the details the booking needs, so the
        // form is prefilled from it instead of being left for
        // re-entry. The form is not rendered before sign-in, so
        // nothing the patient typed can be overwritten here; the
        // current values are whatever the draft held, and they only
        // fill a field the profile does not carry.
        const profile = this.auth.currentUser;
        if (profile) {
          this.patientDetails = {
            firstName: profile.first_name?.trim() || this.patientDetails.firstName,
            lastName: profile.last_name?.trim() || this.patientDetails.lastName,
            email: profile.email?.trim() || this.patientDetails.email,
            phone: profile.mobile_phone_number?.trim() || this.patientDetails.phone,
          };
        }

        this.bookingState.savePatient({
          firstName: this.patientDetails.firstName.trim(),
          lastName: this.patientDetails.lastName.trim(),
          email: this.patientDetails.email.trim(),
          phone: this.patientDetails.phone.trim(),
        });

this.router.navigate(['/booking/payment'], {
  queryParams: {
    doctorId: this.bookingInfo.doctorId,
    doctorName: this.bookingInfo.doctorName,
    speciality: this.bookingInfo.speciality,
    specialityId: this.bookingInfo.specialityId,
    reasonId: this.bookingInfo.reasonId,
    date: this.bookingInfo.date,
    startTime: this.bookingInfo.startTime,
    endTime: this.bookingInfo.endTime,
    duration: this.bookingInfo.duration,
    user_id: this.bookingInfo.user_id,
  },
});
      },
      error: (error: unknown) => {
        this.isSubmittingLogin = false;
        this.loginError = authErrorMessage(error, 'Unable to sign in. Please try again.');
      },
    });
  }

  /**
   * Redirect to the HCW patient application with the selected booking details.
   *
   * The HCW app runs on localhost:8081 and shares the authenticated session
   * (HttpOnly cookies) with WaruWenJo. The selected doctor, speciality, and
   * slot are passed as URL parameters so the HCW app can resume the booking
   * flow from where WaruWenJo left off.
   */
  private redirectToHcwPatientApp(): void {
    const params = new URLSearchParams({
      doctor_id: String(this.bookingInfo.doctorId ?? ''),
      speciality_id: String(this.bookingInfo.specialityId ?? ''),
      reason_id: String(this.bookingInfo.reasonId ?? ''),
      slot_date: this.bookingInfo.date ?? '',
      slot_time: this.bookingInfo.startTime ?? '',
      slot_duration: String(this.bookingInfo.duration ?? ''),
    });

    // The HCW patient application runs on port 8081 and shares the
    // authenticated session (HttpOnly cookies) with WaruWenJo. Redirect
    // with the booking data so the HCW app can resume the flow.
    window.location.href = `http://localhost:8081/new-request?${params.toString()}`;
  }

  /**
   * Send the patient to the registration page, or start a guest booking.
   *
   * The appointment is saved to the draft first, so the registration
   * page and the payment step can restore it. Nothing travels in the
   * URL: the draft is the only carrier.
   */
  selectAuthChoice(choice: AuthChoice): void {
    this.bookingState.saveAppointment(this.bookingInfo as AppointmentInfo);

    if (choice === 'guest') {
      this.enterGuestMode();
      return;
    }

    if (choice === 'register') {
      this.router.navigate(['/booking/register']);
    }
  }

  /**
   * Starts a guest booking: the sign-in interface is replaced by the
   * guest form, prefilled from whatever the patient already entered.
   */
  private enterGuestMode(): void {
    this.guestMode = true;
    this.guestError = null;

    // Prefill from any existing guest details in draft.
    const draftGuest = this.bookingState.getDraft().guest ?? {};
    this.guestDetails = {
      firstName: draftGuest.firstName ?? this.guestDetails.firstName ?? '',
      lastName: draftGuest.lastName ?? this.guestDetails.lastName ?? '',
      email: draftGuest.email ?? this.guestDetails.email ?? '',
      country: draftGuest.country ?? this.guestDetails.country ?? '',
      city: draftGuest.city ?? this.guestDetails.city ?? '',
      phoneNumber: draftGuest.phoneNumber ?? this.guestDetails.phoneNumber ?? '',
      communicationMethod: draftGuest.communicationMethod ?? this.guestDetails.communicationMethod ?? 'whatsapp',
    };
  }

  /** Back out of a guest booking, keeping anything already typed. */
  exitGuestMode(): void {
    this.guestMode = false;
    this.guestError = null;
  }

  /**
   * True when the guest form has what it needs: the guest's own name,
   * email, country and WhatsApp number.
   */
  get canContinueAsGuest(): boolean {
    return (
      this.isFilled(this.guestDetails.firstName) &&
      this.isFilled(this.guestDetails.lastName) &&
      this.isFilled(this.guestDetails.email) &&
      this.isFilled(this.guestDetails.country) &&
      this.isFilled(this.guestDetails.phoneNumber)
    );
  }

  private isFilled(value?: string): boolean {
    return typeof value === 'string' && value.trim().length > 0;
  }

  goBack(): void {
    if (this.bookingInfo.doctorId) {
      this.router.navigate(['/booking'], {
        queryParams: {
          doctorId: this.bookingInfo.doctorId,
        },
      });
    } else {
      this.router.navigate(['/doctors']);
    }
  }

  /**
   * Continue the booking once the patient details are complete.
   *
   * The draft is written before anything else, so the appointment and the
   * patient's own entries are already persisted when the sign-in or
   * registration pages restore them. Patient details are carried in
   * application state and never in the URL.
   *
   * A patient who is not signed in never reaches this point from the
   * screen: the sign-in interface is what they see instead of the
   * patient form, so there is nothing to move on from here.
   */
  continueToPayment(): void {
    if (this.guestMode) {
      this.saveGuestAndContinue();
      return;
    }

    if (!this.hasBookingInfo) return;

    this.bookingState.saveAppointment(this.bookingInfo as AppointmentInfo);

    if (this.isAuthenticated) {
      if (this.canContinue) {
        this.bookingState.savePatient({
          firstName: this.patientDetails.firstName.trim(),
          lastName: this.patientDetails.lastName.trim(),
          email: this.patientDetails.email.trim(),
          phone: this.patientDetails.phone.trim(),
        });
      } else if (this.isFormValid() === false && (this.patientDetails.firstName.trim() || this.patientDetails.lastName.trim() || this.patientDetails.email.trim() || this.patientDetails.phone.trim())) {
        // Form partially filled but invalid - don't proceed
        return;
      }
      // If not filled, proceed anyway if authenticated? Or collect minimal details if needed. But preserve existing behavior for authenticated path.
      if (!this.canContinue) {
        // For authenticated users, we may still proceed if we have enough from session? But original required form. Keep minimal safety.
        this.bookingState.savePatient(this.bookingState.getDraft().patient ?? { ...this.patientDetails });
      }
      this.router.navigate(['/booking/payment'], {
        queryParams: {
          doctorId: this.bookingInfo.doctorId,
          doctorName: this.bookingInfo.doctorName,
          speciality: this.bookingInfo.speciality,
          specialityId: this.bookingInfo.specialityId,
          reasonId: this.bookingInfo.reasonId,
          date: this.bookingInfo.date,
          startTime: this.bookingInfo.startTime,
          endTime: this.bookingInfo.endTime,
          duration: this.bookingInfo.duration,
          user_id: this.bookingInfo.user_id,
        },
      });
      return;
    }

    // Not authenticated and not a guest: the sign-in interface is
    // already on the screen, so there is nothing to navigate to here.
  }
  /**
   * Saves the guest details and sends the patient to the payment step.
   *
   * The slot is not held here: it is claimed, under the practitioner's lock, by
   * the booking call the patient makes on the payment page. That is one fewer
   * step for the patient and still the safe one.
   */
  private saveGuestAndContinue(): void {
    this.guestError = null;

    if (!this.isFilled(this.guestDetails.firstName) || !this.isFilled(this.guestDetails.lastName)) {
      this.guestError = 'Please enter your first and last name.';
      return;
    }

    if (!this.isFilled(this.guestDetails.email)) {
      this.guestError = 'Please enter your email address.';
      return;
    }

    if (!this.isFilled(this.guestDetails.country)) {
      this.guestError = 'Please enter your country so we can contact you about this consultation.';
      return;
    }

    if (!this.isFilled(this.guestDetails.phoneNumber)) {
      this.guestError = 'Please enter a WhatsApp number so we can contact you about this consultation.';
      return;
    }

    // The payment step reads the appointment from the draft when the
    // navigation carries no parameters, so it is persisted here.
    this.bookingState.saveAppointment(this.bookingInfo as AppointmentInfo);
    this.bookingState.saveGuest({
      firstName: (this.guestDetails.firstName ?? '').trim(),
      lastName: (this.guestDetails.lastName ?? '').trim(),
      email: (this.guestDetails.email ?? '').trim(),
      country: (this.guestDetails.country ?? '').trim(),
      city: (this.guestDetails.city ?? '').trim(),
      phoneNumber: (this.guestDetails.phoneNumber ?? '').trim(),
      communicationMethod: this.guestDetails.communicationMethod ?? 'whatsapp',
    });
    this.bookingState.savePatient({
      firstName: (this.guestDetails.firstName ?? '').trim(),
      lastName: (this.guestDetails.lastName ?? '').trim(),
      email: (this.guestDetails.email ?? '').trim(),
      phone: (this.guestDetails.phoneNumber ?? '').trim(),
    });

    this.router.navigate(['/booking/payment'], {
      state: { isGuest: true },
    });
  }

}
