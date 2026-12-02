import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { environment } from '../../../environments/environment';
import {
  BookingRequestResult,
  BookingSubmission,
  GuestBookingPayload,
} from '../models/booking.model';

@Injectable({
  providedIn: 'root'
})
export class ApiService {
  private readonly http = inject(HttpClient);

  getConfig() {
    return this.http.get(`${environment.apiBaseUrl}/config/`);
  }

  getSpecialities() {
    return this.http.get(`${environment.apiBaseUrl}/specialities/`);
  }

  getSpecialityDoctors(id: number) {
    return this.http.get(`${environment.apiBaseUrl}/specialities/${id}/doctors/`);
  }

  getSpecialityReasons(id: number) {
    return this.http.get<any[]>(`${environment.apiBaseUrl}/specialities/${id}/reasons/`);
  }

  getPractitionerPublic(id: number) {
    return this.http.get(`${environment.apiBaseUrl}/practitioners/${id}/public/`);
  }

  getReasonSlots(
    reasonId: number,
    params?: {
      user_id?: number;
      from_date?: string;
      organisation_id?: number;
      timezone?: string;
    }
  ) {
    let httpParams = new HttpParams();
    if (params?.user_id != null) {
      httpParams = httpParams.set('user_id', String(params.user_id));
    }
    if (params?.from_date) {
      httpParams = httpParams.set('from_date', params.from_date);
    }
    if (params?.organisation_id != null) {
      httpParams = httpParams.set('organisation_id', String(params.organisation_id));
    }
    if (params?.timezone) {
      httpParams = httpParams.set('timezone', params.timezone);
      // Ask the API to honour the chosen zone even for a signed-in patient
      // (otherwise it answers in the profile zone). The slot's own `timezone`
      // field still names the zone the answer is expressed in.
      httpParams = httpParams.set('tz_override', '1');
    }
    return this.http.get(`${environment.apiBaseUrl}/reasons/${reasonId}/slots/`, { params: httpParams });
  }

  /**
   * Creates a booking request for the authenticated patient.
   *
   * The endpoint answers `401` when the session is gone: the auth interceptor
   * will have tried a refresh and, if that failed, cleared the local session.
   * A created request starts with `status: "requested"` and `appointment: null` —
   * see `BookingRequestResult` for what that implies.
   */
  createRequest(payload: BookingSubmission) {
    return this.http.post<BookingRequestResult>(`${environment.apiBaseUrl}/requests/`, payload);
  }

  /**
   * Fetches a booking request by its identifier.
   *
   * Used by the confirmation page to display the created request details.
   */
  getRequest(id: number) {
    return this.http.get<BookingRequestResult>(`${environment.apiBaseUrl}/requests/${id}/`);
  }

  /**
   * Books a slot for a patient without an account.
   *
   * The slot is claimed and booked in one call: the backend checks availability
   * under the practitioner's lock, and answers `409` when the slot has been taken
   * in the meantime.
   */
  createGuestBooking(payload: GuestBookingPayload) {
    return this.http.post<BookingRequestResult>(
      `${environment.apiBaseUrl}/guest/bookings/`,
      payload,
    );
  }
}