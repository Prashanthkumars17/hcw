/**
 * Booking draft contract for the WaruWenJo patient booking flow.
 *
 * Every field below is one the existing booking pages already pass between
 * themselves as query parameters:
 *   - `pages/booking/booking.ts` `goToDetails()`
 *   - `pages/booking-details/booking-details.ts` `loadBookingInfo()` /
 *     `continueToPayment()`
 *   - `pages/booking-payment/booking-payment.ts` `loadPaymentInfo()`
 *
 * Field names and types are copied from those interfaces (`BookingInfo`,
 * `PatientDetails`, `PaymentInfo`) so the draft can carry exactly the state the
 * flow already uses, without renaming or inventing anything. Patient details
 * live only here and in sessionStorage: the flow currently copies them into the
 * URL, which this model is meant to replace.
 */

/** Practitioner and appointment selection. Mirrors `BookingInfo` in booking-details.ts. */
export interface AppointmentInfo {
  doctorId?: number | null;
  doctorName?: string;
  speciality?: string;
  specialityId?: number | null;
  reasonId?: number | null;
  /** `yyyy-mm-dd`, as produced by the booking calendar. */
  date?: string;
  /** `HH:mm` (optionally `HH:mm:ss`), as produced by the booking calendar. */
  startTime?: string;
  endTime?: string;
  /** Slot length in minutes; null when the flow could not resolve it. */
  duration?: number | null;
  /** Practitioner user id the slot belongs to, as returned by the slots API. */
  user_id?: number | null;
  /** IANA zone that `date` and `startTime`/`endTime` are expressed in. */
  timeZone?: string;
}

/** Patient identity. Mirrors `PatientDetails` in booking-details.ts. */
export interface PatientDetails {
  firstName?: string;
  lastName?: string;
  email?: string;
  phone?: string;
}

/**
 * The full booking draft assembled across the flow.
 *
 * Both sections are optional so a draft can exist while only the appointment or
 * only the patient half is known. Whether a draft is *usable* is decided by
 * `missingAppointmentFields()` / `missingPatientFields()`, never by assuming a
 * default: the flow must ask the patient for what is missing rather than
 * silently inventing an appointment or an identity.
 */
export interface BookingDraft {
  appointment?: AppointmentInfo;
  patient?: PatientDetails;
  /** Present only when the patient is booking as a guest rather than signing in. */
  guest?: GuestDetails;
}

/** Fields the booking-details page already treats as required. */
export type RequiredAppointmentField =
  | 'doctorId'
  | 'date'
  | 'startTime'
  | 'endTime'
  | 'reasonId';

/** Fields the booking-payment page already treats as required. */
export type RequiredPatientField = 'firstName' | 'lastName' | 'email' | 'phone';

/**
 * Details a guest supplies when booking without an account.
 *
 * These become a temporary HCW user at completion time, so the booking has a
 * real patient behind it without ever creating an account they could sign in to.
 * `country` and `city` are the HCW address fields; the WhatsApp number is the
 * channel a second-opinion guest is contacted on.
 */
export interface GuestDetails {
  firstName?: string;
  lastName?: string;
  email?: string;
  country?: string;
  city?: string;
  // Previous field name: whatsappPhoneNumber.
  // New field name: phoneNumber for the generic Phone Number label.
  phoneNumber?: string;
  communicationMethod?: 'email' | 'whatsapp' | 'sms';
  comment?: string;
}

/**
 * Payload of `POST /api/requests/`.
 *
 * Field names and requirements come from `RequestSerializer`
 * (`backend/consultations/serializers.py:1365-1472`): `reason_id` is required,
 * `expected_at` and `expected_with_id` are optional, `comment` is optional.
 *
 * `expected_with_id` is omitted when the selected slot does not identify a
 * practitioner, so the backend assigns one itself rather than receiving an
 * invented id.
 */
export interface BookingSubmission {
  reason_id: number;
  /** Offset-aware ISO-8601 datetime, built by `buildExpectedAt`. */
  expected_at: string;
  expected_with_id?: number;
  comment?: string;
}

/**
 * What `POST /api/requests/` returns.
 *
 * `status` is `"requested"` on creation: the endpoint creates a *request*, and a
 * Celery worker decides afterwards whether it becomes `"accepted"` with a real
 * appointment or `"refused"`. `appointment` is therefore always null here, which
 * is why the confirmation page must never describe the booking as scheduled.
 */
export interface BookingRequestResult {
  id: number;
  status: string;
  expected_at: string | null;
  refused_reason: string | null;
  expected_with: {
    id: number;
    email: string;
    first_name: string;
    last_name: string;
    mobile_phone_number: string | null;
    picture: string | null;
    is_online: boolean;
    languages: string[];
    preferred_language: string | null;
    communication_method: string;
    timezone: string;
    temporary: boolean;
    specialities: Array<{ id: number; name: string }>;
    public_key: string | null;
    public_key_fingerprint: string | null;
  } | null;
  reason: {
    id: number;
    name: string;
    duration: number;
    assignment_method: string;
    skip_doctor_selection: boolean;
    custom_fields: any[];
  } | null;
  created_by: {
    id: number;
    email: string;
    first_name: string;
    last_name: string;
    mobile_phone_number: string | null;
    picture: string | null;
    is_online: boolean;
    languages: string[];
    preferred_language: string | null;
    communication_method: string;
    timezone: string;
    temporary: boolean;
    specialities: any[];
    public_key: string | null;
    public_key_fingerprint: string | null;
  } | null;
  comment: string | null;
  appointment: any | null;
  consultation: any | null;
  custom_fields: any[];
}

/**
 * A five-minute hold on the selected slot, created before the guest is sent to
 * the payment step. The token is the only thing that identifies the hold, and
 * it travels in navigation state rather than in a URL.
 */
export interface SlotReservationResult {
  token: string;
  status: 'active' | 'completed' | 'expired' | 'cancelled';
  slotDate: string;
  startTime: string;
  endTime: string;
  /** ISO datetime of the appointment, with its UTC offset. */
  expectedAt: string;
  expiresAt: string;
}

/** What `POST /api/guest/reservations/` accepts: the slot, and the patient's offset. */
export interface GuestReservationPayload {
  doctor_id: number;
  reason_id: number;
  date: string;
  start_time: string;
  end_time: string;
  /** `-Date.getTimezoneOffset()` for the selected date, in minutes. */
  timezone_offset: number;
}

/** Guest details as the backend expects them, in its own field names. */
export interface GuestBookingGuestPayload {
  first_name: string;
  last_name: string;
  email: string;
  country: string;
  city: string;
  phone_number: string;
  communication_method: 'email' | 'whatsapp' | 'sms';
  comment: string;
}

/** What `POST /api/guest/bookings/` accepts: the slot to claim, and the guest. */
export interface GuestBookingPayload {
  /** Identifies this submission, so a retry returns the request it already made. */
  booking_token: string;
  doctor_id: number;
  reason_id: number;
  date: string;
  start_time: string;
  end_time: string;
  /** `-Date.getTimezoneOffset()` for the selected date, in minutes. */
  timezone_offset: number;
  /** IANA zone the slot was chosen in; only sets the zone the guest's emails use. */
  timezone?: string;
  guest: GuestBookingGuestPayload;
}
