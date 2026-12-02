import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';

import { ApiService } from './api.service';
import { GuestBookingPayload } from '../models/booking.model';

describe('ApiService', () => {
  let service: ApiService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });

    service = TestBed.inject(ApiService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  describe('getConfig', () => {
    it('requests the public config endpoint', () => {
      service.getConfig().subscribe();

      const request = httpMock.expectOne('http://localhost:8000/api/config/');
      expect(request.request.method).toBe('GET');
      request.flush({});
    });
  });

  describe('getReasonSlots', () => {
    it('passes every supported parameter through to the slots endpoint', () => {
      service.getReasonSlots(7, { user_id: 42, from_date: '2026-04-15', organisation_id: 3, timezone: 'Europe/Paris' }).subscribe();

      const request = httpMock.expectOne(
        (req) =>
          req.url === 'http://localhost:8000/api/reasons/7/slots/' &&
          req.params.get('user_id') === '42' &&
          req.params.get('from_date') === '2026-04-15' &&
          req.params.get('organisation_id') === '3' &&
          req.params.get('timezone') === 'Europe/Paris' &&
          req.params.get('tz_override') === '1',
      );
      expect(request.request.method).toBe('GET');
      request.flush([]);
    });

    it('omits parameters that were not supplied', () => {
      service.getReasonSlots(7).subscribe();

      const request = httpMock.expectOne((req) => req.url === 'http://localhost:8000/api/reasons/7/slots/');
      expect(request.request.params.keys().length).toBe(0);
      request.flush([]);
    });
  });

  describe('createRequest', () => {
    it('posts the payload to the requests endpoint', () => {
      const payload = {
        reason_id: 12,
        expected_at: '2026-04-15T14:00:00+02:00',
        expected_with_id: 42,
      };

      service.createRequest(payload).subscribe();

      const request = httpMock.expectOne('http://localhost:8000/api/requests/');
      expect(request.request.method).toBe('POST');
      expect(request.request.body).toEqual(payload);
      request.flush({ id: 1, status: 'requested', expected_at: payload.expected_at, refused_reason: null });
    });

    it('omits optional fields the caller did not supply', () => {
      const payload = { reason_id: 12, expected_at: '2026-04-15T14:00:00+00:00' };

      service.createRequest(payload).subscribe();

      const request = httpMock.expectOne('http://localhost:8000/api/requests/');
      const body = request.request.body as Record<string, unknown>;
      expect(body).toEqual(payload);
      expect('expected_with_id' in body).toBe(false);
      request.flush({ id: 2, status: 'requested', expected_at: payload.expected_at, refused_reason: null });
    });

    it('propagates an authentication failure to the caller', (done) => {
      service.createRequest({ reason_id: 12, expected_at: '2026-04-15T14:00:00+02:00' }).subscribe({
        error: (error) => {
          expect(error.status).toBe(401);
          done();
        },
      });

      httpMock.expectOne('http://localhost:8000/api/requests/').flush({}, { status: 401, statusText: 'Unauthorized' });
    });
  });
  describe('guest booking', () => {
    function bookingPayload() {
      return {
        booking_token: 'submission-token',
        doctor_id: 42,
        reason_id: 12,
        date: '2026-10-15',
        start_time: '10:00:00',
        end_time: '10:30:00',
        timezone_offset: 120,
        guest: {
          first_name: 'Jane',
          last_name: 'Doe',
          email: 'jane@example.com',
          country: 'Switzerland',
          city: 'Geneva',
          phone_number: '+41791234567',
          communication_method: 'whatsapp',
          comment: '',
        },
      } as GuestBookingPayload;
    }


    it('books a guest slot in a single call', () => {
      service.createGuestBooking(bookingPayload()).subscribe();

      const request = httpMock.expectOne('http://localhost:8000/api/guest/bookings/');
      expect(request.request.method).toBe('POST');
      expect(request.request.body).toEqual(bookingPayload());
      request.flush({ id: 1, status: 'requested', expected_at: '', refused_reason: null });
    });

    it('sends the booking token so a retry is matched, not repeated', () => {
      service.createGuestBooking(bookingPayload()).subscribe();

      const body = httpMock.expectOne('http://localhost:8000/api/guest/bookings/').request.body as {
        booking_token: string;
      };
      expect(body.booking_token).toBe('submission-token');
    });

    it('surfaces a conflict when the slot has been taken', (done) => {
      service.createGuestBooking(bookingPayload()).subscribe({
        error: (error) => {
          expect(error.status).toBe(409);
          done();
        },
      });

      httpMock.expectOne('http://localhost:8000/api/guest/bookings/').flush(
        { detail: 'This time is no longer available.' },
        { status: 409, statusText: 'Conflict' },
      );
    });

  });
});
