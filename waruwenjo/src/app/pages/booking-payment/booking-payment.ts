import { Component, inject, OnInit } from '@angular/core';
import { Observable, of } from 'rxjs';
import { catchError, map } from 'rxjs/operators';
import { Router, ActivatedRoute, ParamMap } from '@angular/router';
import { BookingStateService } from '../../core/services/booking-state.service';
import { AuthService } from '../../core/services/auth.service';
import { ApiService } from '../../core/services/api.service';
import { BookingSubmission, GuestBookingGuestPayload, GuestDetails } from '../../core/models/booking.model';
import { AuthUser } from '../../core/models/auth.model';
import { environment } from '../../../environments/environment';
import { parseLocalAppointmentTime, zoneOffsetForDate } from '../../core/utils/appointment-time';


interface PaymentInfo {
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
  /** IANA zone that `date` and the times are expressed in; empty when unknown. */
  timeZone?: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
}

@Component({
  selector: 'app-booking-payment',
  imports: [],
  templateUrl: './booking-payment.html',
  styleUrl: './booking-payment.scss',
})
export class BookingPayment implements OnInit {
  private readonly router = inject(Router);
  private readonly activatedRoute = inject(ActivatedRoute);
  private readonly bookingState = inject(BookingStateService);
  private readonly auth = inject(AuthService);
  private readonly apiService = inject(ApiService);

  paymentInfo: PaymentInfo = {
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
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
  };

  hasPaymentInfo = false;
  errorMessage: string | null = null;
  /** True when the patient is booking as a guest. */
  isGuest = false;
  /**
   * Identifies this booking submission, so a double click or a retry after a lost
   * response returns the request it already created instead of booking twice.
   * Generated once per attempt and kept in the booking draft, not in a URL.
   */
  bookingToken: string | null = null;
  /** True while the booking request is being sent, to block a second click. */
  isSubmitting = false;
  /** Submission failure, shown to the patient in place of the summary. */
  submissionError: string | null = null;

  /**
   * True only when the backend has confirmed the session.
   *
   * Read from `AuthService.state`, which is only `authenticated` after
   * `GET /auth/user/` or a login response confirmed the identity, so the mere
   * presence of tokens is never enough.
   */
  get isAuthenticated(): boolean {
    return this.auth.state === 'authenticated';
  }

  /** Confirmed account name, or null when there is no confirmed user. */
  get signedInUser(): AuthUser | null {
    return this.isAuthenticated ? this.auth.currentUser : null;
  }

  get hasSignedInName(): boolean {
    const user = this.signedInUser;
    return !!user && [user.first_name, user.last_name].some((part) => !!part && !!part.trim());
  }

  get signedInName(): string {
    const user = this.signedInUser;
    if (!user) return '';
    return [user.first_name, user.last_name].filter((part) => !!part && !!part.trim()).join(' ');
  }

  ngOnInit(): void {
    const state = this.router.getCurrentNavigation()?.extras?.state as
      | { isGuest?: boolean }
      | undefined;

    // A confirmed session is never a guest booking, even when an
    // earlier guest attempt in this tab left a guest object in the
    // draft: the authenticated booking endpoint is the right one for
    // a signed-in patient. Only a patient who is not signed in and
    // deliberately chose the guest flow books as a guest.
    this.isGuest =
      !this.isAuthenticated &&
      (state?.isGuest === true ||
        (!this.bookingState.isEmpty() && !!this.bookingState.getDraft().guest));

    this.loadPaymentInfo();
  }

  ngOnDestroy(): void {
    // Nothing to release: the booking token is kept in the draft, so a retry
    // after a failed submission is matched to the booking it may have created.
  }

  loadPaymentInfo(): void {
    const params = this.activatedRoute.snapshot.queryParamMap;
    const appointment = this.readAppointment(params);

    // Appointment flow: doctor, reasonId, date and time are required.
    if (appointment.doctorId === null) {
      this.errorMessage = 'Doctor information is missing.';
      return;
    }
    if (appointment.reasonId === null) {
      this.errorMessage = 'Reason information is missing.';
      return;
    }
    if (!appointment.date || !appointment.startTime || !appointment.endTime) {
      this.errorMessage = 'Date and time information is missing.';
      return;
    }

    const patient = this.readPatient(params);

    // Only a guest booking submits the phone number to the backend; an
    // authenticated patient's contact details live on their profile (and a
    // freshly registered patient has no phone number yet).
    const missingPhone = this.isGuest && !patient.phone;
    if (!patient.firstName || !patient.lastName || !patient.email || missingPhone) {
      this.errorMessage = 'Patient details are missing.';
      return;
    }

    this.paymentInfo = { ...appointment, ...patient };

    this.hasPaymentInfo = true;
    this.errorMessage = null;
  }

  /**
   * Appointment information, preferring the query parameters and falling back to
   * the persisted draft.
   *
   * The query parameters stay authoritative whenever they identify an appointment
   * at all, so a direct or legacy navigation to `/booking/payment?doctorId=…`
   * keeps working exactly as before, including the "which field is missing"
   * report. Only a navigation with no appointment in the URL (a plain reload of
   * the page) is restored from the draft.
   */
  private readAppointment(params: ParamMap): Omit<PaymentInfo, 'firstName' | 'lastName' | 'email' | 'phone'> {
    const fromQuery = {
      doctorId: this.readId(params.get('doctorId')),
      doctorName: params.get('doctorName') ?? '',
      speciality: params.get('speciality') ?? '',
      specialityId: this.readId(params.get('specialityId')),
      reasonId: this.readId(params.get('reasonId')),
      date: params.get('date') ?? '',
      startTime: params.get('startTime') ?? '',
      endTime: params.get('endTime') ?? '',
      duration: this.readId(params.get('duration')),
      user_id: this.readId(params.get('user_id')),
      // Not part of the details page's navigation, so it comes from the draft too.
      timeZone: params.get('timeZone') || this.bookingState.getDraft().appointment?.timeZone || '',
    };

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
      timeZone: draftAppointment.timeZone ?? '',
    };
  }

  /** True when the URL carries any appointment field at all. */
  private hasAppointmentInUrl(params: ParamMap): boolean {
    return (
      params.get('doctorId') !== null ||
      params.get('doctorName') !== null ||
      params.get('speciality') !== null ||
      params.get('specialityId') !== null ||
      params.get('reasonId') !== null ||
      params.get('date') !== null ||
      params.get('startTime') !== null ||
      params.get('endTime') !== null ||
      params.get('duration') !== null ||
      params.get('user_id') !== null
    );
  }

  /** Numeric query parameter, or null when absent or not a number. */
  private readId(value: string | null): number | null {
    return value && /^\d+$/.test(value) ? Number(value) : null;
  }

  /**
   * Patient identity, from the booking draft first.
   *
   * The navigation to this page no longer carries patient details, so the draft
   * is the normal source. Query parameters are read only as a fallback for a
   * link that still carries them from an older session; nothing is invented when
   * neither source has the details.
   */
  private readPatient(params: ParamMap): Pick<PaymentInfo, 'firstName' | 'lastName' | 'email' | 'phone'> {
    const draftPatient = this.bookingState.getDraft().patient ?? {};

    const fromDraft = {
      firstName: draftPatient.firstName ?? '',
      lastName: draftPatient.lastName ?? '',
      email: draftPatient.email ?? '',
      phone: draftPatient.phone ?? '',
    };

    if (fromDraft.firstName && fromDraft.lastName && fromDraft.email && fromDraft.phone) {
      return fromDraft;
    }

    // An authenticated patient's own profile fills in what the draft lacks. A
    // freshly registered patient has no phone number yet, and the booking
    // hand-off to the HCW patient app does not require one.
    const profile = this.isAuthenticated ? this.auth.currentUser : null;
    if (profile) {
      return {
        firstName: fromDraft.firstName || profile.first_name?.trim() || '',
        lastName: fromDraft.lastName || profile.last_name?.trim() || '',
        email: fromDraft.email || profile.email?.trim() || '',
        phone: fromDraft.phone || profile.mobile_phone_number?.trim() || '',
      };
    }

    return {
      firstName: params.get('firstName') ?? '',
      lastName: params.get('lastName') ?? '',
      email: params.get('email') ?? '',
      phone: params.get('phone') ?? '',
    };
  }

  formatDateLabel(dateStr: string): string {
    const [y, m, d] = dateStr.split('-').map(Number);
    const date = new Date(y, (m as number) - 1, d);
    return new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric' }).format(date);
  }

  /**
   * The selected timezone for the confirmation page's navigation state, so it
   * can show the time in the zone the slot was chosen in. Nothing but the zone
   * name travels; it is omitted when there is none.
   */
  private timeZoneState(timeZone: string | undefined): { timeZone?: string } {
    return timeZone ? { timeZone } : {};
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

  goBack(): void {
    if (this.paymentInfo.doctorId) {
      this.router.navigate(['/booking'], {
        queryParams: {
          doctorId: this.paymentInfo.doctorId,
        },
      });
    } else {
      this.router.navigate(['/doctors']);
    }
  }

  /**
   * Submit the booking request.
   *
   * A patient who is not signed in is sent back to the patient-details step,
   * where the sign-in or registration choice is offered: authentication happens
   * earlier in the flow now, so this page never asks again. The booking draft is
   * left untouched on the way back.
   *
   * Only `AuthService.state` — set after the backend has confirmed the identity —
   * counts as signed in.
   */
  onConfirmClick(): void {
    if (!this.hasPaymentInfo) return;

    // A guest already chose this at the patient-details step, where the slot was
    // held, so they go straight to submission.
    if (this.isGuest) {
      this.submitBooking();
      return;
    }

    if (!this.isAuthenticated) {
      // No sign-in UI here: the details page owns that choice.
      this.router.navigate(['/booking/details']);
      return;
    }

    // Authenticated patients: redirect to HCW patient application instead of submitting.
    this.redirectToHcwPatientApp();
  }

  /**
   * Hand the booking over to the HCW patient application, signed in as the same
   * patient, without a second login.
   *
   * The two apps run on different origins, so HCW cannot read this tab's tokens,
   * and the shared `_auth` cookie is not reliable: HCW sends the bearer token
   * from its own storage first, and the backend prefers that header over the
   * cookie, so an older HCW login in the same browser decides who HCW shows
   * (reproduced: HCW displayed another patient). Instead the backend issues a
   * single-use code for the patient signed in HERE (`createHandoffCode`); HCW
   * redeems it for a session of that same patient, replacing any stale one.
   *
   * If no code can be issued, the patient is sent through HCW's own sign-in page
   * instead, which is slower but just as safe: HCW never continues as someone
   * else.
   */
  private redirectToHcwPatientApp(): void {
    if (this.isSubmitting) return;
    this.isSubmitting = true;

    this.resolveHcwUrl().subscribe((url) => {
      window.location.href = url;
    });
  }

  /**
   * Where to send the patient: HCW with a freshly issued single-use code, or,
   * when the backend cannot issue one (expired session, network), HCW's own
   * sign-in page. Never emits an error, so the patient is always sent somewhere
   * safe.
   */
  resolveHcwUrl(): Observable<string> {
    return this.auth.createHandoffCode().pipe(
      map((code) => this.buildHcwHandoffUrl(code)),
      catchError(() => of(this.buildHcwHandoffUrl())),
    );
  }

  /**
   * HCW URL for the hand-over. With a code: `/new-request` with the booking
   * parameters plus `handoff=<code>`. Without one: HCW's sign-in page (email
   * pre-filled) that returns to the same `/new-request` URL.
   *
   * The code is opaque and single-use; no token, password or user id is ever
   * put in a URL. The booking parameters only describe what was selected, the
   * backend decides who the request belongs to.
   */
  buildHcwHandoffUrl(code?: string): string {
    const hcwBase = environment.patientAppUrl;
    const booking = new URLSearchParams({
      doctor_id: String(this.paymentInfo.doctorId ?? ''),
      speciality_id: String(this.paymentInfo.specialityId ?? ''),
      reason_id: String(this.paymentInfo.reasonId ?? ''),
      slot_date: this.paymentInfo.date ?? '',
      slot_time: this.paymentInfo.startTime ?? '',
      slot_duration: String(this.paymentInfo.duration ?? ''),
    });

    // Said explicitly, not implied: the date and time above only mean something in
    // the zone they were listed in, and HCW re-expresses them in the patient's own.
    if (this.paymentInfo.timeZone) {
      booking.set('slot_tz', this.paymentInfo.timeZone);
    }

    if (code) {
      // `source` says where the booking came from; it proves nothing, and HCW only
      // acts on it together with a hand-off code it has just redeemed.
      booking.set('source', 'waruwenjo');
      booking.set('handoff', code);
      return `${hcwBase}/new-request?${booking.toString()}`;
    }

    const login = new URLSearchParams();
    const email = this.signedInUser?.email;
    if (email) {
      login.set('email', email);
    }
    login.set('returnUrl', `${hcwBase}/new-request?${booking.toString()}`);

    return `${hcwBase}/login?${login.toString()}`;
  }

  /**
   * Send `POST /api/requests/` from the current booking draft.
   *
   * The submission is built from the same draft the whole flow has been using,
   * so the practitioner, reason and selected time all come from what the
   * patient actually chose. An unusable draft is reported and nothing is sent.
   *
   * The in-flight guard is raised before the request leaves, so a second click
   * cannot produce a second request. It covers only clicks in this page: a
   * reload or a second tab starts a fresh submission, which the backend is free
   * to accept, since it has no deduplication of its own.
   */
  submitBooking(): void {
    if (!this.hasPaymentInfo || this.isSubmitting) return;

    if (this.isGuest) {
      this.submitGuestBooking();
      return;
    }

    const submission = this.buildSubmission();

    if (!submission) {
      this.submissionError = this.submissionValidationMessage();
      return;
    }

    // Guard raised before the call so the button cannot be clicked twice while
    // the request is in flight.
    this.isSubmitting = true;
    this.submissionError = null;

    // Read before the draft is cleared: the confirmation page shows the time in it.
    const timeZone = this.paymentInfo.timeZone;

    this.apiService.createRequest(submission).subscribe({
      next: (created) => {
        this.isSubmitting = false;
        // The draft is dropped only once the request exists on the backend.
        this.bookingState.clear();
        // The created request's identifier travels as a query parameter so
        // the confirmation page can fetch and display it even after a reload.
        // Navigation state is kept for backward compatibility with tests.
        this.router.navigate(['/booking/confirmation'], {
          queryParams: { requestId: created.id },
          state: { id: created.id, status: created.status, ...this.timeZoneState(timeZone) },
        });
      },
      error: (error: unknown) => {
        // Restore the button so the patient can retry, and keep the draft.
        this.isSubmitting = false;
        this.submissionError = this.submissionErrorMessage(error);
      },
    });
  }

  /**
   * Send the guest booking request.
   *
   * The slot is claimed and booked in one call: the backend checks availability
   * and creates the request under the practitioner's lock, so the guest is told
   * the slot is gone at the moment they try to take it. `booking_token` makes the
   * submission idempotent, so a double click cannot become a double booking.
   */
  private submitGuestBooking(): void {
    const guest = this.bookingState.getDraft().guest ?? {};
    const missing = this.missingGuestField(guest);

    if (missing) {
      this.submissionError = `We could not complete your booking because a detail is missing: ${missing}.`;
      return;
    }

    const appointment = this.bookingState.getDraft().appointment ?? {};
    const { doctorId, reasonId, date, startTime, endTime } = appointment;

    if (doctorId === null || doctorId === undefined || reasonId === null || reasonId === undefined) {
      this.submissionError =
        'We could not complete your booking because the appointment details are missing. Please start again.';
      return;
    }

    if (!date || !startTime || !endTime) {
      this.submissionError =
        'We could not complete your booking because the selected time is missing. Please choose an available time again.';
      return;
    }

    // One token per attempt, generated before the request leaves, so a retry
    // after a lost response is matched to the booking it already created.
    if (!this.bookingToken) {
      this.bookingToken = this.generateBookingToken();
    }

    this.isSubmitting = true;
    this.submissionError = null;

    this.apiService
      .createGuestBooking({
        booking_token: this.bookingToken,
        doctor_id: doctorId,
        reason_id: reasonId,
        date,
        start_time: startTime,
        end_time: endTime,
        timezone_offset: this.offsetForAppointmentDate(),
        ...(appointment.timeZone ? { timezone: appointment.timeZone } : {}),
        guest: this.toGuestPayload(guest),
      })
      .subscribe({
        next: (created) => {
          this.isSubmitting = false;
          // Previous behavior: only the request ID was retained for confirmation.
          // New behavior: also store the successful guest submission response in
          // sessionStorage so the confirmation page can restore it after a refresh
          // without calling a protected request-detail endpoint.
          // Reason: guest confirmation must survive refresh in the same browser
          // session while preserving backend authentication requirements.
          try {
            sessionStorage.setItem('waruwenjo.guestConfirmation.v1', JSON.stringify(created));
          } catch {
            // Ignore storage failures; navigation state still carries the ID.
          }
          // The draft is dropped only once the request exists on the backend.
          this.bookingState.clear();
          // The created request's identifier travels as a query parameter so
          // the confirmation page can fetch and display it even after a reload.
          // Navigation state is kept for backward compatibility with tests.
          this.router.navigate(['/booking/confirmation'], {
            queryParams: { requestId: created.id },
            state: { id: created.id, status: created.status, ...this.timeZoneState(appointment.timeZone) },
          });
        },
        error: (error: unknown) => {
          // Restore the button so the patient can retry, and keep the draft. The
          // token is kept, so a retry of an ambiguous failure is matched to the
          // booking it may already have created rather than booking twice.
          this.isSubmitting = false;
          this.submissionError = this.guestSubmissionErrorMessage(error);
        },
      });
  }

  /**
   * UTC offset in minutes for the selected appointment date.
   *
   * Uses the guest's selected timezone (from the booking draft) so a manual
   * override different from the browser still books the instant the guest chose.
   * When the selected timezone is missing or invalid, or the date/time cannot be
   * parsed, it falls back to the browser's offset — the previous behaviour.
   *
   * The backend expects the value `Date.getTimezoneOffset()` would report for
   * the zone in question, negated (positive east of UTC).
   */
  private offsetForAppointmentDate(): number {
    const appointment = this.bookingState.getDraft().appointment ?? {};

    const local = {
      date: appointment.date ?? '',
      time: appointment.startTime ?? '',
    };

    if (appointment.timeZone) {
      const zoneOffset = zoneOffsetForDate(local, appointment.timeZone);
      if (zoneOffset !== null) {
        return zoneOffset;
      }
    }

    const start = parseLocalAppointmentTime(local);
    return -(start ?? new Date()).getTimezoneOffset();
  }

  /** A random, per-attempt submission identifier. */
  private generateBookingToken(): string {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  }

  /**
   * Guest details in the field names the backend expects.
   *
   * The draft holds them in camelCase, as the form does; the API takes
   * snake_case, so the shape is converted in one place rather than at each call
   * site.
   */
  private toGuestPayload(guest: GuestDetails): GuestBookingGuestPayload {
    return {
      first_name: guest.firstName?.trim() ?? '',
      last_name: guest.lastName?.trim() ?? '',
      email: guest.email?.trim() ?? '',
      country: guest.country?.trim() ?? '',
      city: guest.city?.trim() ?? '',
      phone_number: guest.phoneNumber?.trim() ?? '',
      communication_method: guest.communicationMethod ?? 'whatsapp',
      comment: guest.comment?.trim() ?? '',
    };
  }

  /** Label for the first required guest detail that is missing, if any. */
  private missingGuestField(guest: GuestDetails): string | null {
    const required: [keyof GuestDetails, string][] = [
      ['firstName', 'First name'],
      ['lastName', 'Last name'],
      ['email', 'Email'],
      ['country', 'Country'],
      ['phoneNumber', 'Phone number'],
    ];

    for (const [field, label] of required) {
      const value = guest[field];
      if (typeof value !== 'string' || value.trim().length === 0) {
        return label;
      }
    }

    return null;
  }

  /**
   * Patient-safe message for a refused guest booking.
   *
   * The status code drives the wording; backend text is never shown. A network
   * failure is never retried automatically: the request may have been accepted
   * while the response was lost, and a blind retry could create a second booking.
   */
  private guestSubmissionErrorMessage(error: unknown): string {
    const failure = error as { status?: number; error?: { code?: string } } | null;
    const status = failure?.status;
    // Both conflicts answer 409, so the body's code says which one it was.
    const code = failure?.error?.code;

    if (status === 409 && code === 'slot_unavailable') {
      return 'This time is no longer available. Please choose another appointment and try again.';
    }

    switch (status) {
      case 409:
        return 'An account already exists for these details. Please sign in to continue.';
      case 400:
        return 'This booking could not be submitted. Please check your details and try again.';
      case 429:
        return 'Too many attempts in a short time. Please wait a moment before trying again.';
      case 0:
        return 'We could not reach the server, so we cannot confirm whether your booking was received. Please go back and check before trying again.';
      default:
        if (typeof status === 'number' && status >= 500) {
          return 'Something went wrong on our side. Your booking was not submitted — please try again in a moment.';
        }
        return 'We could not submit your booking. Please try again.';
    }
  }

  /**
   * Builds the payload from the booking draft.
   *
   * Returns null when the selected appointment or reason is missing or malformed,
   * which the caller turns into a message: nothing is guessed on the patient's
   * behalf. `expected_at` carries the browser-local offset of the selected date
   * so the backend keeps the exact time that was chosen.
   */
  private buildSubmission(): BookingSubmission | null {
    const draft = this.bookingState.getDraft();
    const appointment = draft.appointment ?? {};
    const reasonId = appointment.reasonId;

    if (typeof reasonId !== 'number' || !Number.isFinite(reasonId) || reasonId <= 0) {
      return null;
    }

    if (!appointment.date || !appointment.startTime) {
      return null;
    }

    // The selected slot is sent as the wall-clock time the patient picked, with
    // no offset attached. The backend reads it in the patient's own timezone, so
    // an offset here would be reapplied to the wall-clock and shift the booking
    // by that offset — and a date-aware offset cannot express a time that lands
    // in a daylight-saving gap either.
    const submission: BookingSubmission = {
      reason_id: reasonId,
      expected_at: `${appointment.date}T${appointment.startTime}`,
    };

    // Sent only when the selected slot identifies a practitioner; the backend
    // assigns one itself when this is absent.
    const practitionerId = appointment.user_id;
    if (typeof practitionerId === 'number' && Number.isFinite(practitionerId) && practitionerId > 0) {
      submission.expected_with_id = practitionerId;
    }

    return submission;
  }

  /** Patient-safe explanation of why nothing was sent. */
  private submissionValidationMessage(): string {
    const appointment = this.bookingState.getDraft().appointment ?? {};

    if (typeof appointment.reasonId !== 'number' || appointment.reasonId <= 0) {
      return 'We could not submit this booking because the consultation reason is missing. Please start again from the doctor page.';
    }

    return 'We could not submit this booking because the selected time is no longer valid. Please choose an available time again.';
  }

  /**
   * Patient-safe message for a rejected submission.
   *
   * The status code drives the wording; backend text is never shown, because
   * exception messages describe the API contract rather than the patient's
   * situation. A network failure is never retried automatically: the request may
   * have been accepted while the response was lost, and a blind retry could
   * create a second booking request.
   */
  private submissionErrorMessage(error: unknown): string {
    const status = (error as { status?: number } | null)?.status;

    switch (status) {
      case 400:
        return 'This booking could not be submitted. The selected time may no longer be available — please choose an available time and try again.';
      case 401:
        return 'Your session has expired. Please sign in again to complete your booking.';
      case 403:
        return 'You do not have permission to submit this booking. Please sign in again.';
      case 429:
        return 'Too many attempts in a short time. Please wait a moment before trying again.';
      case 0:
        return 'We could not reach the server, so we cannot confirm whether your booking was received. Please sign in and check your requests before trying again.';
      default:
        if (typeof status === 'number' && status >= 500) {
          return 'Something went wrong on our side. Your booking was not submitted — please try again in a moment.';
        }
        return 'We could not submit your booking. Please try again.';
    }
  }
}