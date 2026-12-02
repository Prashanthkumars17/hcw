import { Component, inject, OnDestroy, OnInit } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';
import { ApiService } from '../../core/services/api.service';
import { BookingStateService } from '../../core/services/booking-state.service';
import { TIMEZONES, detectBrowserTimeZone, timezoneOptions } from '../../core/utils/timezone';

interface Speciality {
  id: number;
  name: string;
  icon?: string | null;
}

interface Reason {
  id: number;
  name: string;
  duration?: number | null;
  assignment_method?: string | null;
  skip_doctor_selection?: boolean | null;
  user_assignee?: {
    pk: number;
    first_name?: string | null;
    last_name?: string | null;
    picture?: string | null;
    job_title?: string | null;
    specialities?: Speciality[];
  } | null;
}

interface Practitioner {
  pk: number;
  first_name?: string | null;
  last_name?: string | null;
  picture?: string | null;
  job_title?: string | null;
  specialities?: Speciality[];
  main_organisation?: { name?: string | null; city?: string | null } | null;
}

interface Slot {
  date: string;
  start_time: string;
  end_time: string;
  duration: number;
  user_id: number;
  user_email: string;
  user_first_name: string;
  user_last_name: string;
  /** Zone `date`/`start_time`/`end_time` are expressed in, as the slots API reports it. */
  timezone?: string;
}

interface SlotGroup {
  date: string;
  slots: Slot[];
}

interface BookingWindow {
  /** First calendar day of the booking window (inclusive), `yyyy-mm-dd`. */
  start: string;
  /** Last calendar day of the booking window (inclusive), `yyyy-mm-dd`. */
  end: string;
}

type BookingState = 'loading' | 'error' | 'empty' | 'ready' | 'timezone-required';

@Component({
  selector: 'app-booking',
  imports: [RouterLink],
  templateUrl: './booking.html',
  styleUrl: './booking.scss',
})
export class Booking implements OnInit, OnDestroy {
  /**
   * Public WaruWenJo booking window, in calendar days.
   *
   * Patients see the next 14 calendar days starting today (today through
   * today + 13 calendar days, both inclusive). This is a rolling window of
   * calendar days, not a cap on the number of dates that happen to have
   * availability: a day without bookable availability produces no date group
   * at all, and the remaining days still fill the window.
   */
  readonly bookingWindowDays = 14;

  /** How often the page checks whether the local calendar day changed. */
  private static readonly DAY_CHANGE_CHECK_MS = 60_000;

  private readonly apiService = inject(ApiService);
  private readonly activatedRoute = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly bookingState = inject(BookingStateService);

  private dayChangeCheck: ReturnType<typeof setInterval> | null = null;
  private currentDay: string | null = null;
  /** In-flight availability request; replaced (and cancelled) by the next one. */
  private slotsRequest: Subscription | null = null;

  doctorId: number | null = null;
  requestedReasonId: number | null = null;

  doctor: Practitioner | null = null;
  speciality: Speciality | null = null;
  reason: Reason | null = null;
  slots: Slot[] = [];
  dateGroups: SlotGroup[] = [];

  state: BookingState = 'loading';
  errorMessage: string | null = null;

  selectedDate: string | null = null;
  selectedSlot: Slot | null = null;

  /** IANA timezone the slot times are requested and rendered in. */
  timezone = '';
  /** True when the browser could not report a timezone and a manual choice is required. */
  timezoneSelectionRequired = false;
  /** IANA zones offered by the manual fallback selector. */
  timezones: string[] = TIMEZONES;
  /**
   * True while availability is re-fetched behind an already visible calendar
   * (timezone change, day rollover). The ready view and the timezone selector
   * stay mounted; only the date and time sections are dimmed.
   */
  slotsLoading = false;
  /** Inline message for a failed re-fetch, shown without leaving the ready view. */
  slotsError: string | null = null;

  get doctorName(): string {
    if (!this.doctor) return '';
    return [this.doctor.first_name, this.doctor.last_name].filter(Boolean).join(' ') || 'Specialist';
  }

  get specialityName(): string {
    return this.speciality?.name ?? (this.doctor?.specialities?.[0]?.name ?? '');
  }

  get canContinue(): boolean {
    return !!this.selectedDate && !!this.selectedSlot;
  }

  getInitials(name: string): string {
    if (!name) return '?';
    const parts = name.trim().split(/\s+/);
    if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
    return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
  }

  get selectedDateLabel(): string {
    return this.selectedDate ? this.formatDateLabel(this.selectedDate) : '';
  }

  get selectedTimeLabel(): string {
    if (!this.selectedSlot) return '';
    return `${this.formatTimeLabel(this.selectedSlot.start_time)} – ${this.formatTimeLabel(this.slotEndTime(this.selectedSlot))}`;
  }

  ngOnInit(): void {
    const idParam = this.activatedRoute.snapshot.queryParamMap.get('doctorId');
    if (idParam && /^\d+$/.test(idParam)) {
      this.doctorId = Number(idParam);
    }

    this.detectTimeZone();
    if (this.timezoneSelectionRequired) {
      this.state = 'timezone-required';
      return;
    }

    this.loadDoctor();
    this.watchDayChange();
  }

  ngOnDestroy(): void {
    this.slotsRequest?.unsubscribe();
    this.stopDayChangeWatch();
  }

  /**
   * Resolve the guest's IANA timezone from the browser.
   *
   * When the platform cannot report one, the page asks for a manual selection
   * instead of guessing.
   */
  private detectTimeZone(): void {
    this.timezone = detectBrowserTimeZone();
    this.timezoneSelectionRequired = !this.timezone;
    this.timezones = timezoneOptions(this.timezone);
  }

  /** Handle a manual timezone choice from the fallback selector. */
  onTimezoneChange(event: Event): void {
    this.applyTimeZone((event.target as HTMLSelectElement).value);
  }

  private applyTimeZone(zone: string): void {
    const clean = (zone ?? '').trim();
    if (!clean) {
      this.slotsRequest?.unsubscribe();
      this.slotsLoading = false;
      this.timezone = '';
      this.timezoneSelectionRequired = true;
      this.state = 'timezone-required';
      this.selectedDate = null;
      this.selectedSlot = null;
      this.slots = [];
      this.dateGroups = [];
      return;
    }

    this.timezone = clean;
    this.timezoneSelectionRequired = false;
    // A timezone change invalidates the previous selection: the same slot now
    // has different wall-clock times.
    this.selectedDate = null;
    this.selectedSlot = null;

    if (this.reason) {
      // Availability is already keyed to a resolved reason, so only the slots
      // need to be re-fetched in the newly chosen zone.
      this.loadSlots();
    } else {
      // The page stopped short of loading the doctor while the timezone was
      // unresolved, so resume the whole chain.
      this.loadDoctor();
      this.watchDayChange();
    }
  }

  /**
   * Current wall clock of the browser, which is also the timezone availability
   * is requested for and rendered in. Kept behind a method so the rolling
   * window and the past-slot filter can be exercised deterministically.
   */
  protected now(): Date {
    return new Date();
  }

  private loadDoctor(): void {
    if (!this.doctorId) {
      this.state = 'error';
      this.errorMessage = 'Doctor information is missing.';
      return;
    }

    this.state = 'loading';
    this.errorMessage = null;

    this.apiService.getPractitionerPublic(this.doctorId).subscribe({
      next: (response: any) => {
        if (!response || !response.pk) {
          this.state = 'error';
          this.errorMessage = 'Doctor information is missing.';
          return;
        }
        this.doctor = response as Practitioner;
        this.resolveInternalReason();
      },
      error: () => {
        this.state = 'error';
        this.errorMessage = 'Unable to load doctor details. Please try again.';
      },
    });
  }

  /**
   * Internal reason resolution for the HCW appointment flow.
   *
   * The patient never sees or chooses a consultation Reason. This method
   * resolves a single appointment-capable Reason internally so that
   * getReasonSlots() has a reasonId to query availability.
   *
   * Selection rule: pick the appointment-capable Reason with the shortest
   * duration. This matches the existing HCW patient-app pattern used by
   * PractitionerSearchService.loadSlots() and
   * PractitionerProfilePage.loadSlots().
   *
   * The selected reasonId is stored only in this component and is never
   * placed in the public URL.
   */
  private resolveInternalReason(): void {
    const specs = this.doctor?.specialities ?? [];
    if (specs.length === 0) {
      this.state = 'error';
      this.errorMessage = 'Unable to determine this doctor\'s speciality.';
      return;
    }

    const speciality = specs[0];
    this.speciality = speciality;

    this.apiService.getSpecialityReasons(speciality.id).subscribe({
      next: (response: any) => {
        const reasons = Array.isArray(response) ? response : [];
        const selected = this.selectReason(reasons);

        if (!selected) {
          this.state = 'empty';
          this.errorMessage = null;
          return;
        }

        this.reason = selected as Reason;
        this.loadSlots();
      },
      error: () => {
        this.state = 'error';
        this.errorMessage = 'Unable to load availability. Please try again.';
      },
    });
  }

  /**
   * Select the internal appointment-capable Reason.
   *
   * Mirrors the existing HCW patient-app selection pattern: filter to
   * appointment-capable reasons and pick the one with the shortest
   * duration. An explicitly requested reasonId (passed internally, never
   * from the public URL) takes precedence when present.
   */
  private selectReason(reasons: any[]): any | null {
    if (!Array.isArray(reasons) || reasons.length === 0) {
      return null;
    }

    const appointmentReasons = reasons.filter((r: any) => r && r.assignment_method === 'appointment');

    if (this.requestedReasonId) {
      const explicit = appointmentReasons.find((r: any) => r.id === this.requestedReasonId);
      if (explicit) {
        return explicit;
      }
    }

    if (appointmentReasons.length === 0) {
      return null;
    }

    return appointmentReasons.reduce((shortest: any, current: any) =>
      (current.duration ?? Infinity) < (shortest.duration ?? Infinity) ? current : shortest
    );
  }

  loadSlots(): void {
    // Without a usable timezone the slot wall-clock times cannot be expressed
    // correctly, so availability is not requested until the guest chooses one.
    if (this.timezoneSelectionRequired) {
      this.state = 'timezone-required';
      return;
    }

    // A newer request supersedes the one in flight, so a late answer for an
    // earlier timezone can never overwrite the current selection.
    this.slotsRequest?.unsubscribe();

    // Behind a visible calendar only the slot sections are refreshed; the page
    // (and the timezone selector) is not torn down for the full-page spinner.
    const refreshing = this.state === 'ready';
    if (refreshing) {
      this.slotsLoading = true;
      this.slotsError = null;
    } else {
      this.state = 'loading';
      this.errorMessage = null;
    }

    const bookingWindow = this.bookingWindow();
    const timezone = this.timezone;
    this.currentDay = bookingWindow.start;

    this.slotsRequest = this.apiService
      .getReasonSlots(this.reason!.id, {
        user_id: this.doctorId as number,
        from_date: bookingWindow.start,
        timezone,
      })
      .subscribe({
        next: (response: any) => {
          this.slotsLoading = false;
          const now = this.now();
          this.slots = (Array.isArray(response) ? (response as Slot[]) : []).filter((slot) =>
            this.isUpcoming(slot, now)
          );
          this.dateGroups = this.groupByDate(this.slots, bookingWindow);
          this.dropSelectionOutsideWindow();
          if (this.dateGroups.length === 0 && !refreshing) {
            this.state = 'empty';
          } else {
            this.state = 'ready';
          }
        },
        error: () => {
          this.slotsLoading = false;
          if (refreshing) {
            this.slotsError = 'Unable to load availability. Please try again.';
            return;
          }
          this.state = 'error';
          this.errorMessage = 'Unable to load availability. Please try again.';
        },
      });
  }

  /**
   * Rolling booking window: today and the following `bookingWindowDays - 1`
   * calendar days, both inclusive (14 calendar days in total).
   *
   * Availability is requested from today onwards, and the backend generates
   * 15 calendar days from `from_date` (`consultations/views.py`), so the
   * generated range always covers the whole window. Only dates inside the
   * window are displayed, so any extra dates the backend emits are never
   * shown to the patient.
   */
  bookingWindow(): BookingWindow {
    const start = this.today();
    const end = new Date(start);
    end.setDate(end.getDate() + this.bookingWindowDays - 1);
    return { start: this.toDateKey(start), end: this.toDateKey(end) };
  }

  /**
   * Keep the rolling window correct while the page stays open: the window is
   * derived from the local calendar day, so it has to be recomputed once the
   * day changes (for example when the page is left open past midnight).
   */
  private watchDayChange(): void {
    this.stopDayChangeWatch();
    if (!this.currentDay) {
      this.currentDay = this.toDateKey(this.today());
    }
    this.dayChangeCheck = setInterval(
      () => this.refreshWindowIfDayChanged(),
      Booking.DAY_CHANGE_CHECK_MS
    );
  }

  private stopDayChangeWatch(): void {
    if (this.dayChangeCheck !== null) {
      clearInterval(this.dayChangeCheck);
      this.dayChangeCheck = null;
    }
  }

  /**
   * Reload availability when the local calendar day changed since the last
   * load, so the window advances from today to the new day.
   */
  refreshWindowIfDayChanged(): void {
    const today = this.toDateKey(this.today());
    if (today === this.currentDay) {
      return;
    }
    this.currentDay = today;
    if (this.reason && this.doctorId) {
      this.loadSlots();
    }
  }

  /**
   * Group slots under their calendar date, ordered by calendar date.
   *
   * The API returns slots grouped per practitioner and per recurring slot
   * configuration, so the payload is neither date-sorted nor grouped by
   * calendar date. Dates are therefore derived from each slot's own date
   * value and ordered by that date, never by weekday name or by the order in
   * which the recurring configurations were returned.
   *
   * When a booking window is given, only dates inside it are kept; dates
   * outside the window (and days with no slots) never become date groups.
   */
  private groupByDate(slots: Slot[], window: BookingWindow | null = null): SlotGroup[] {
    const byDate = new Map<string, Slot[]>();

    for (const slot of slots) {
      if (!slot || !slot.date) continue;
      const daySlots = byDate.get(slot.date);
      if (daySlots) {
        daySlots.push(slot);
      } else {
        byDate.set(slot.date, [slot]);
      }
    }

    const groups: SlotGroup[] = [];
    for (const date of Array.from(byDate.keys()).sort((a, b) => this.compareDates(a, b))) {
      if (window && !this.isWithinWindow(date, window)) continue;

      const daySlots = byDate.get(date) as Slot[];
      daySlots.sort((a, b) => this.timeKey(a.start_time) - this.timeKey(b.start_time));
      groups.push({ date, slots: daySlots });
    }

    return groups;
  }

  private isWithinWindow(date: string, window: BookingWindow): boolean {
    const key = this.dateKeyValue(date);
    return key >= this.dateKeyValue(window.start) && key <= this.dateKeyValue(window.end);
  }

  /**
   * Compare two ISO `yyyy-mm-dd` dates by calendar date. Valid dates compare
   * numerically; anything unparseable falls back to string order.
   */
  private compareDates(a: string, b: string): number {
    const keyA = this.dateKeyValue(a);
    const keyB = this.dateKeyValue(b);
    if (keyA === 0 || keyB === 0) return a.localeCompare(b);
    return keyA - keyB;
  }

  private dateKeyValue(dateStr: string): number {
    const [y, m, d] = dateStr.split('-').map(Number);
    if (!y || !m || !d) return 0;
    return y * 10000 + m * 100 + d;
  }

  private timeKey(timeStr: string): number {
    const [h, m] = timeStr.split(':').map(Number);
    return (h ?? 0) * 60 + (m ?? 0);
  }

  private today(): Date {
    return this.startOfDay(this.now());
  }

  private startOfDay(date: Date): Date {
    const start = new Date(date.getTime());
    start.setHours(0, 0, 0, 0);
    return start;
  }

  /**
   * A slot is still bookable while its start time has not passed.
   *
   * The page requests availability with the browser's own timezone, so the
   * date and time the endpoint returns are already expressed in that
   * timezone: comparing them against the browser clock is a like-for-like
   * comparison and never a naive comparison with practitioner-local times.
   * The endpoint already drops slots that started (it compares aware
   * datetimes in the practitioner's timezone), so this guard only protects a
   * response that was produced earlier, for example when the page is still
   * open past midnight.
   */
  private isUpcoming(slot: Slot, now: Date): boolean {
    return this.slotStart(slot).getTime() > now.getTime();
  }

  private slotStart(slot: Slot): Date {
    const [y, m, d] = slot.date.split('-').map(Number);
    const [h, min] = slot.start_time.split(':').map(Number);
    return new Date(y, (m ?? 1) - 1, d ?? 1, h ?? 0, min ?? 0, 0, 0);
  }

  /**
   * A selection can point at a date or a slot that the newly loaded window no
   * longer offers — for instance after the rolling window advanced past
   * midnight. Keeping it would let the patient book something that is no
   * longer listed.
   */
  private dropSelectionOutsideWindow(): void {
    const group = this.selectedDate
      ? this.dateGroups.find((candidate) => candidate.date === this.selectedDate)
      : null;

    if (!group) {
      this.selectedDate = null;
      this.selectedSlot = null;
      return;
    }

    if (this.selectedSlot && !group.slots.some((slot) => this.isSlotSelected(slot))) {
      this.selectedSlot = null;
    }
  }

  private toDateKey(date: Date): string {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  selectDate(date: string): void {
    this.selectedDate = date;
    this.selectedSlot = null;
  }

  selectSlot(slot: Slot): void {
    this.selectedSlot = slot;
  }

  isDateSelected(date: string): boolean {
    return this.selectedDate === date;
  }

  isSlotSelected(slot: Slot): boolean {
    return this.selectedSlot?.date === slot.date && this.selectedSlot?.start_time === slot.start_time;
  }

  slotsForSelectedDate(): Slot[] {
    if (!this.selectedDate) return [];
    const group = this.dateGroups.find((g) => g.date === this.selectedDate);
    return group ? group.slots : [];
  }

  formatDateLabel(dateStr: string): string {
    const [y, m, d] = dateStr.split('-').map(Number);
    const date = new Date(y, (m as number) - 1, d);
    return new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric' }).format(date);
  }

  formatDateBadge(dateStr: string): { weekday: string; day: string } {
    const [y, m, d] = dateStr.split('-').map(Number);
    const date = new Date(y, (m as number) - 1, d);
    const weekday = new Intl.DateTimeFormat('en-US', { weekday: 'short' }).format(date);
    return { weekday, day: String(d) };
  }

  formatMonthName(dateStr: string): string {
    const [y, m, d] = dateStr.split('-').map(Number);
    const date = new Date(y, (m as number) - 1, d);
    return new Intl.DateTimeFormat('en-US', { month: 'short' }).format(date);
  }

  formatTimeLabel(timeStr: string): string {
    const [h, m] = timeStr.split(':').map(Number);
    const date = new Date();
    date.setHours(h ?? 0, m ?? 0, 0, 0);
    return new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', hour12: true }).format(date);
  }

  /**
   * Complete interval of a slot, e.g. "9:00–9:30 AM".
   *
   * The end time is taken from the slot data (the backend derives it from the
   * consultation duration), falling back to the slot duration when the
   * payload does not carry a usable end time.
   */
  formatSlotLabel(slot: Slot): string {
    return this.formatTimeRangeLabel(slot.start_time, this.slotEndTime(slot));
  }

  /** Range label, e.g. "2:00–2:30 PM" or "11:30 AM – 12:30 PM" across noon. */
  formatTimeRangeLabel(startTime: string, endTime: string): string {
    const start = this.timeParts(startTime);
    const end = this.timeParts(endTime);

    if (start.period && start.period === end.period) {
      return `${start.time}–${end.time} ${start.period}`;
    }
    return `${this.withPeriod(start)} – ${this.withPeriod(end)}`;
  }

  private withPeriod(parts: { time: string; period: string }): string {
    return parts.period ? `${parts.time} ${parts.period}` : parts.time;
  }

  private timeParts(timeStr: string): { time: string; period: string } {
    const [h, m] = timeStr.split(':').map(Number);
    const date = new Date();
    date.setHours(h ?? 0, m ?? 0, 0, 0);
    const parts = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', hour12: true }).formatToParts(date);
    const time = parts
      .filter((part) => part.type !== 'dayPeriod')
      .map((part) => part.value)
      .join('')
      .trim();
    const period = parts.find((part) => part.type === 'dayPeriod')?.value ?? '';
    return { time, period };
  }

  /**
   * End time displayed for a slot.
   *
   * The API already returns the concrete end time of every slot because the
   * backend computes it from the consultation duration, so that value is
   * used as-is. It is only derived from the duration when the payload omits
   * the end time (or reports one at or before the start time).
   */
  private slotEndTime(slot: Slot): string {
    if (slot.end_time && this.timeKey(slot.end_time) > this.timeKey(slot.start_time)) {
      return slot.end_time;
    }
    return this.addMinutes(slot.start_time, slot.duration);
  }

  private addMinutes(timeStr: string, minutes?: number | null): string {
    const [h, m] = timeStr.split(':').map(Number);
    const total = (h ?? 0) * 60 + (m ?? 0) + Math.max(0, minutes ?? 0);
    const hh = String(Math.floor(total / 60) % 24).padStart(2, '0');
    const mm = String(total % 60).padStart(2, '0');
    return `${hh}:${mm}`;
  }

  slotButtonClasses(slot: Slot): string {
    const base =
      'w-full inline-flex items-center justify-center px-2 sm:px-4 py-3 rounded-xl border font-medium text-xs sm:text-sm tabular-nums transition-colors cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#2F8F83] focus:ring-offset-2';
    if (this.isSlotSelected(slot)) {
      return `${base} border-[#123B56] bg-[#123B56] text-[#FFFFFF] font-bold`;
    }
    return `${base} border-[#D9E5EA] bg-[#FFFFFF] text-[#163A50] hover:border-[#3978A8] hover:bg-[#F3F8FB]`;
  }

  continueButtonClasses(): string {
    const base = 'w-full inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl font-display font-bold text-base transition-colors disabled:opacity-40 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-[#2F8F83] focus:ring-offset-2';
    if (this.canContinue) {
      return `${base} bg-[#123B56] hover:bg-[#0B2D42] text-[#FFFFFF]`;
    }
    return `${base} bg-[#F3F8FB] text-[#718391]`;
  }

  goToDetails(): void {
    if (!this.canContinue || !this.selectedSlot || !this.doctorId) return;

    // The selected appointment survives the navigation in application state, so
    // the details and payment pages can restore it even if the query parameters
    // are dropped or the page is reloaded. Calendar logic and slot selection are
    // untouched: this only records what the patient already chose.
    this.bookingState.saveAppointment({
      doctorId: this.doctorId,
      doctorName: this.doctorName,
      speciality: this.specialityName,
      specialityId: this.speciality?.id ?? null,
      reasonId: this.reason?.id,
      date: this.selectedDate ?? undefined,
      startTime: this.selectedSlot.start_time,
      endTime: this.selectedSlot.end_time,
      duration: this.selectedSlot.duration,
      user_id: this.selectedSlot.user_id,
      // A slot is a wall-clock reading and means nothing without its zone. The
      // API names the one it applied (the profile zone for a signed-in patient,
      // otherwise the browser zone requested above); the browser zone is only the
      // fallback for a backend that does not say.
      timeZone: this.selectedSlot.timezone ?? this.timezone,
    });

    this.router.navigate(['/booking/details'], {
      queryParams: {
        doctorId: this.doctorId,
        doctorName: this.doctorName,
        speciality: this.specialityName,
        specialityId: this.speciality?.id ?? null,
        reasonId: this.reason?.id,
        date: this.selectedDate,
        startTime: this.selectedSlot.start_time,
        endTime: this.selectedSlot.end_time,
        duration: this.selectedSlot.duration,
        user_id: this.selectedSlot.user_id,
      },
    });
  }
}