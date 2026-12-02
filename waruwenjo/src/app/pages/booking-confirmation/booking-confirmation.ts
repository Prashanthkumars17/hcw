import { Component, inject, OnInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router, ActivatedRoute } from '@angular/router';
import { Subject, takeUntil } from 'rxjs';
import { map, filter, take } from 'rxjs/operators';

import { BookingStateService } from '../../core/services/booking-state.service';
import { ApiService } from '../../core/services/api.service';
import { BookingRequestResult } from '../../core/models/booking.model';

/**
 * Booking-request confirmation.
 *
 * This page reports that a *request* was sent, never that an appointment is
 * booked: `POST /api/requests/` creates a request with status `requested` and a
 * null appointment, and a Celery worker decides asynchronously whether it
 * becomes `accepted`. Nothing here implies confirmation, scheduling or payment.
 *
 * The request identifier is passed as a query parameter so the page can
 * reliably fetch and display the created request even after a reload.
 */
@Component({
  selector: 'app-booking-confirmation',
  imports: [CommonModule],
  templateUrl: './booking-confirmation.html',
  styleUrl: './booking-confirmation.scss',
})
export class BookingConfirmation implements OnInit, OnDestroy {
  private readonly router = inject(Router);
  private readonly activatedRoute = inject(ActivatedRoute);
  private readonly bookingState = inject(BookingStateService);
  private readonly apiService = inject(ApiService);
  private readonly destroy$ = new Subject<void>();

  /** True when the page was reached from a successful submission. */
  hasSubmission = false;
  /** Loading state while fetching the request from the backend. */
  isLoading = true;
  /** The created request, populated after a successful fetch. */
  request: BookingRequestResult | null = null;
  /** Error message if the request could not be loaded. */
  errorMessage: string | null = null;
  /** True when a booking is still waiting to be sent. */
  pendingDraft = false;
  /**
   * IANA zone the appointment was chosen in, carried in the navigation state. The
   * time is shown in it rather than in the browser's zone; empty when unknown.
   */
  timeZone = '';

  ngOnInit(): void {
    // Read the request identifier from the query parameters (observable).
    // Use first() to wait for the first emission that has a requestId.
    this.activatedRoute.queryParamMap.pipe(
      map((params) => params.get('requestId')),
      filter((param): param is string => param !== null),
      map((param) => Number(param)),
      filter((id): id is number => Number.isFinite(id)),
      take(1),
      takeUntil(this.destroy$)
    ).subscribe(
      (requestId: number) => {
        if (this.restoreGuestConfirmation(requestId)) {
          return;
        }
        this.fetchRequest(requestId);
      },
      (error) => {
        this.isLoading = false;
        this.errorMessage = this.mapFetchError(error);
      }
    );

    // Fallback: also check navigation state for tests that mock getCurrentNavigation
    const state = this.router.getCurrentNavigation()?.extras?.state as
      | { id: number; status: string; timeZone?: string }
      | undefined;

    // `history.state` keeps the same state across a reload of this page.
    const historyState = (typeof history !== 'undefined' ? history.state : null) as
      | { timeZone?: string }
      | null;
    this.timeZone = this.usableTimeZone(state?.timeZone ?? historyState?.timeZone);

    if (state && typeof state.id === 'number' && Number.isFinite(state.id)) {
      this.fetchRequest(state.id);
      return;
    }

    // If no request ID in query params and no navigation state, check if there's
    // a draft booking to offer continuing.
    if (!this.bookingState.isEmpty()) {
      this.pendingDraft = true;
    }
    this.isLoading = false;
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  // Previous behavior: confirmation always fetched protected request details by ID.
  // New behavior: reuse the successful guest submission response stored for
  // this browser session when its ID matches, avoiding an unauthenticated
  // request to a protected endpoint. Other requests still fetch normally.
  // Reason: support guest confirmation refresh without weakening backend auth.
  private restoreGuestConfirmation(requestId: number): boolean {
    try {
      const raw = sessionStorage.getItem('waruwenjo.guestConfirmation.v1');
      if (!raw) return false;
      const parsed = JSON.parse(raw) as BookingRequestResult;
      if (!parsed || parsed.id !== requestId) return false;
      this.isLoading = false;
      this.hasSubmission = true;
      this.request = parsed;
      return true;
    } catch {
      return false;
    }
  }

  /** Fetches the request details from the backend. */
  private fetchRequest(requestId: number): void {
    this.isLoading = true;
    this.errorMessage = null;

    this.apiService.getRequest(requestId).subscribe({
      next: (request) => {
        this.isLoading = false;
        this.hasSubmission = true;
        this.request = request;
      },
      error: (error: unknown) => {
        this.isLoading = false;
        this.errorMessage = this.mapFetchError(error);
      },
    });
  }

  /** Maps a fetch error to a patient-safe message. */
  private mapFetchError(error: unknown): string {
    const status = (error as { status?: number } | null)?.status;

    switch (status) {
      case 401:
        return 'Your session has expired. Please sign in again to view the request.';
      case 403:
        return 'You do not have permission to view this request.';
      case 404:
        return 'The request could not be found. It may have been removed.';
      case 0:
        return 'We could not reach the server. Please check your connection and try again.';
      default:
        if (typeof status === 'number' && status >= 500) {
          return 'Something went wrong on our side. Please try again in a moment.';
        }
        return 'We could not load the request details. Please try again.';
    }
  }

  /** The zone name when it is a real IANA zone; empty otherwise. */
  private usableTimeZone(zone: unknown): string {
    if (typeof zone !== 'string' || !zone.trim()) return '';
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: zone });
      return zone;
    } catch {
      return '';
    }
  }

  /**
   * Formats the expected_at ISO datetime for display, in the zone the
   * appointment was chosen in when it is known (the browser's zone otherwise).
   */
  formatExpectedAt(iso: string): string {
    const date = new Date(iso);
    return new Intl.DateTimeFormat('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
      ...(this.timeZone ? { timeZone: this.timeZone } : {}),
    }).format(date);
  }

  goToPayment(): void {
    this.router.navigate(['/booking/payment']);
  }

  goToDoctors(): void {
    this.router.navigate(['/doctors']);
  }
}