import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { of, Subject } from 'rxjs';

import { Booking } from './booking';
import { ApiService } from '../../core/services/api.service';
import { BookingStateService } from '../../core/services/booking-state.service';

describe('Booking', () => {
  let component: Booking;
  let fixture: ComponentFixture<Booking>;
  let bookingState: BookingStateService;

  beforeEach(async () => {
    // The draft is persisted per tab, so every run starts from a clean one.
    sessionStorage.clear();

    await TestBed.configureTestingModule({
      imports: [Booking],
      providers: [
        provideHttpClient(),
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              paramMap: { get: (_key: string) => null },
              queryParamMap: { get: (_key: string) => null },
            },
          },
        },
      ],
    })
    .compileComponents();

    fixture = TestBed.createComponent(Booking);
    component = fixture.componentInstance;
    bookingState = TestBed.inject(BookingStateService);
    fixture.detectChanges();
  });

  afterEach(() => {
    sessionStorage.clear();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('selects the explicitly requested reason when it is appointment-eligible', () => {
    const reasons = [
      { id: 1, name: 'General consultation', assignment_method: 'appointment', duration: 30 },
      { id: 5, name: 'Sick leave certificate', assignment_method: 'appointment', duration: 15 },
    ];

    (component as any).requestedReasonId = 5;
    const selected = (component as any).selectReason(reasons);

    expect(selected).toBeTruthy();
    expect(selected.id).toBe(5);
    expect(selected.name).toBe('Sick leave certificate');
  });

  it('selects the shortest-duration appointment-eligible reason when no reasonId is specified', () => {
    const reasons = [
      { id: 1, name: 'General consultation', assignment_method: 'appointment', duration: 30 },
      { id: 5, name: 'Sick leave certificate', assignment_method: 'appointment', duration: 15 },
    ];

    (component as any).requestedReasonId = null;
    const selected = (component as any).selectReason(reasons);

    expect(selected).toBeTruthy();
    expect(selected.id).toBe(5);
    expect(selected.name).toBe('Sick leave certificate');
  });

  it('returns null when no appointment-eligible reason is available', () => {
    const reasons = [
      { id: 5, name: 'Sick leave certificate', assignment_method: null },
    ];

    (component as any).requestedReasonId = null;
    const selected = (component as any).selectReason(reasons);

    expect(selected).toBeNull();
  });

  it('falls back to the appointment reason when no reasonId was supplied', () => {
    const reasons = [
      { id: 1, name: 'General consultation', assignment_method: 'appointment' },
      { id: 5, name: 'Sick leave certificate', assignment_method: null },
    ];

    (component as any).requestedReasonId = null;
    const selected = (component as any).selectReason(reasons);

    expect(selected.id).toBe(1);
    expect(selected.name).toBe('General consultation');
  });

  it('canContinue returns false for appointment without date/slot', () => {
    expect(component.canContinue).toBe(false);
  });

  it('canContinue returns true for appointment with date and slot', () => {
    (component as any).selectedDate = '2026-10-15';
    (component as any).selectedSlot = { date: '2026-10-15', start_time: '10:00', end_time: '10:30', duration: 30, user_id: 1, user_email: '', user_first_name: '', user_last_name: '' };
    expect(component.canContinue).toBe(true);
  });

  it('loads the doctor and resolves a speciality reason when only a doctorId is provided', () => {
    const apiService = TestBed.inject(ApiService);
    const getPractitionerSpy = spyOn(apiService, 'getPractitionerPublic').and.returnValue(
      of({ pk: 42, first_name: 'Dr', last_name: 'Smith', specialities: [{ id: 1, name: 'Cardiology' }] })
    );
    const getSpecialityReasonsSpy = spyOn(apiService, 'getSpecialityReasons').and.returnValue(
      of([
        { id: 1, name: 'General consultation', assignment_method: 'appointment', duration: 30 },
        { id: 5, name: 'Sick leave certificate', assignment_method: null },
      ])
    );

    (component as any).doctorId = 42;
    (component as any).requestedReasonId = null;
    (component as any).loadDoctor();

    expect(getPractitionerSpy).toHaveBeenCalledWith(42);
    expect(getSpecialityReasonsSpy).toHaveBeenCalledWith(1);
    expect(component.reason).toEqual({ id: 1, name: 'General consultation', assignment_method: 'appointment', duration: 30 });
  });

  it('goToDetails preserves doctorId, reasonId, date, startTime, endTime and duration', () => {
    const routerSpy = spyOn(component['router'], 'navigate');
    (component as any).doctorId = 42;
    (component as any).doctor = { pk: 42, first_name: 'Dr', last_name: 'Smith', specialities: [{ id: 1, name: 'Cardiology' }] };
    (component as any).speciality = { id: 1, name: 'Cardiology' };
    (component as any).reason = { id: 1, name: 'General consultation' };
    (component as any).selectedDate = '2026-10-15';
    (component as any).selectedSlot = { date: '2026-10-15', start_time: '10:00', end_time: '10:30', duration: 30, user_id: 7, user_email: '', user_first_name: '', user_last_name: '' };
    (component as any).goToDetails();

    expect(routerSpy).toHaveBeenCalledWith(['/booking/details'], {
      queryParams: {
        doctorId: 42,
        doctorName: 'Dr Smith',
        speciality: 'Cardiology',
        // The speciality id travels too: the hand-over to the HCW patient app needs it.
        specialityId: 1,
        reasonId: 1,
        date: '2026-10-15',
        startTime: '10:00',
        endTime: '10:30',
        duration: 30,
        user_id: 7,
      },
    });
  });

  it('goToDetails does not expose the reason name or assignment method', () => {
    const routerSpy = spyOn(component['router'], 'navigate');
    (component as any).doctorId = 42;
    (component as any).doctor = { pk: 42, first_name: 'Dr', last_name: 'Smith', specialities: [{ id: 1, name: 'Cardiology' }] };
    (component as any).speciality = { id: 1, name: 'Cardiology' };
    (component as any).reason = { id: 1, name: 'General consultation' };
    (component as any).selectedDate = '2026-10-15';
    (component as any).selectedSlot = { date: '2026-10-15', start_time: '10:00', end_time: '10:30', duration: 30, user_id: 7, user_email: '', user_first_name: '', user_last_name: '' };
    (component as any).goToDetails();

    const call = routerSpy.calls.mostRecent();
    const queryParams = (call.args[1] as any).queryParams as Record<string, unknown>;
    expect(queryParams['reason']).toBeUndefined();
    expect(queryParams['assignmentMethod']).toBeUndefined();
  });

  it('goToDetails persists the selected appointment in the booking draft', () => {
    spyOn(component['router'], 'navigate');
    (component as any).doctorId = 42;
    (component as any).doctor = { pk: 42, first_name: 'Dr', last_name: 'Smith', specialities: [{ id: 1, name: 'Cardiology' }] };
    (component as any).speciality = { id: 1, name: 'Cardiology' };
    (component as any).reason = { id: 1, name: 'General consultation' };
    (component as any).selectedDate = '2026-10-15';
    (component as any).selectedSlot = { date: '2026-10-15', start_time: '10:00', end_time: '10:30', duration: 30, user_id: 7, user_email: '', user_first_name: '', user_last_name: '' };
    (component as any).goToDetails();

    expect(bookingState.getDraft().appointment).toEqual({
      doctorId: 42,
      doctorName: 'Dr Smith',
      speciality: 'Cardiology',
      specialityId: 1,
      reasonId: 1,
      date: '2026-10-15',
      startTime: '10:00',
      endTime: '10:30',
      duration: 30,
      user_id: 7,
      // The zone the slot was listed in: the slot has none of its own here, so it is the page's zone
      // (the browser's zone by default, which differs per machine, hence read from the page).
      timeZone: (component as any).timezone,
    });
  });

  it('goToDetails keeps the persisted appointment available to a page reload', () => {
    spyOn(component['router'], 'navigate');
    (component as any).doctorId = 42;
    (component as any).doctor = { pk: 42, first_name: 'Dr', last_name: 'Smith', specialities: [{ id: 1, name: 'Cardiology' }] };
    (component as any).speciality = { id: 1, name: 'Cardiology' };
    (component as any).reason = { id: 1, name: 'General consultation' };
    (component as any).selectedDate = '2026-10-15';
    (component as any).selectedSlot = { date: '2026-10-15', start_time: '10:00', end_time: '10:30', duration: 30, user_id: 7, user_email: '', user_first_name: '', user_last_name: '' };
    (component as any).goToDetails();

    // A fresh service instance reads the same per-tab storage.
    const restored = new BookingStateService();
    expect(restored.getDraft().appointment?.doctorId).toBe(42);
    expect(restored.getDraft().appointment?.startTime).toBe('10:00');
  });

  it('goToDetails persists nothing when the selection cannot continue', () => {
    spyOn(component['router'], 'navigate');
    (component as any).doctorId = 42;
    (component as any).doctor = { pk: 42, first_name: 'Dr', last_name: 'Smith', specialities: [{ id: 1, name: 'Cardiology' }] };
    (component as any).speciality = { id: 1, name: 'Cardiology' };
    (component as any).reason = { id: 1, name: 'General consultation' };
    (component as any).selectedDate = '2026-10-15';
    (component as any).selectedSlot = null;
    (component as any).goToDetails();

    expect(bookingState.isEmpty()).toBe(true);
  });

  it('shows error when no doctorId is provided', () => {
    (component as any).requestedReasonId = null;
    (component as any).doctorId = null;
    (component as any).loadDoctor();

    expect(component.state).toBe('error');
    expect(component.errorMessage).toBe('Doctor information is missing.');
  });

  function makeSlot(date: string, startTime: string, endTime = '00:30:00', duration = 30): any {
    return {
      date,
      start_time: startTime,
      end_time: endTime,
      duration,
      user_id: 1,
      user_email: 'doctor@example.com',
      user_first_name: 'Doctor',
      user_last_name: 'One',
    };
  }

  function groupDates(slots: any[], window: any = null): string[] {
    const groups = (component as any).groupByDate(slots, window) as { date: string; slots: any[] }[];
    return groups.map((g) => g.date);
  }

  function groupTimes(slots: any[], date: string): string[] {
    const groups = (component as any).groupByDate(slots) as { date: string; slots: any[] }[];
    const group = groups.find((g) => g.date === date);
    return group ? group.slots.map((s) => s.start_time) : [];
  }

  describe('groupByDate — grouping and chronological ordering', () => {
    it('groups slots by actual calendar date', () => {
      const slots = [
        makeSlot('2026-10-05', '09:00:00'),
        makeSlot('2026-10-07', '09:00:00'),
        makeSlot('2026-10-05', '10:00:00'),
      ];
      expect(groupDates(slots)).toEqual(['2026-10-05', '2026-10-07']);
    });

    it('sorts dates chronologically when two recurring configs emit them out of order', () => {
      // The backend emits all dates for recurring config #1 first, then all
      // dates for config #2. First-seen order would wrongly be
      // [05, 12, 19, 07, 14, 21]; they must instead be merged and sorted.
      const slots = [
        makeSlot('2026-10-05', '09:00:00'),
        makeSlot('2026-10-12', '09:00:00'),
        makeSlot('2026-10-19', '09:00:00'),
        makeSlot('2026-10-07', '09:00:00'),
        makeSlot('2026-10-14', '09:00:00'),
        makeSlot('2026-10-21', '09:00:00'),
      ];
      expect(groupDates(slots)).toEqual([
        '2026-10-05',
        '2026-10-07',
        '2026-10-12',
        '2026-10-14',
        '2026-10-19',
        '2026-10-21',
      ]);
    });

    it('sorts a fully scrambled date payload', () => {
      const slots = [
        makeSlot('2026-10-20', '09:00:00'),
        makeSlot('2026-10-02', '09:00:00'),
        makeSlot('2026-10-15', '09:00:00'),
        makeSlot('2026-10-01', '09:00:00'),
      ];
      expect(groupDates(slots)).toEqual([
        '2026-10-01',
        '2026-10-02',
        '2026-10-15',
        '2026-10-20',
      ]);
    });

    it('sorts multiple times on the same date chronologically', () => {
      const slots = [
        makeSlot('2026-10-05', '14:00:00'),
        makeSlot('2026-10-05', '09:00:00'),
        makeSlot('2026-10-05', '11:30:00'),
        makeSlot('2026-10-05', '08:15:00'),
      ];
      expect(groupTimes(slots, '2026-10-05')).toEqual([
        '08:15:00',
        '09:00:00',
        '11:30:00',
        '14:00:00',
      ]);
    });

    it('orders dates ascending and times ascending together from a scrambled payload', () => {
      const slots = [
        makeSlot('2026-10-12', '16:00:00'),
        makeSlot('2026-10-05', '15:00:00'),
        makeSlot('2026-10-05', '08:00:00'),
        makeSlot('2026-10-12', '09:30:00'),
        makeSlot('2026-10-08', '12:00:00'),
        makeSlot('2026-10-08', '07:45:00'),
      ];
      expect(groupDates(slots)).toEqual(['2026-10-05', '2026-10-08', '2026-10-12']);
      expect(groupTimes(slots, '2026-10-05')).toEqual(['08:00:00', '15:00:00']);
      expect(groupTimes(slots, '2026-10-08')).toEqual(['07:45:00', '12:00:00']);
      expect(groupTimes(slots, '2026-10-12')).toEqual(['09:30:00', '16:00:00']);
    });
  });

  describe('groupByDate — 14-calendar-day booking window', () => {
    const WINDOW = { start: '2026-11-05', end: '2026-11-18' };

    function novemberDates(startDay: number, count: number): string[] {
      return Array.from({ length: count }, (_, i) => `2026-11-${String(startDay + i).padStart(2, '0')}`);
    }

    function slotsFor(dates: string[]): any[] {
      return dates.map((date) => makeSlot(date, '09:00:00'));
    }

    it('keeps only the dates inside the window, dropping earlier dates', () => {
      const slots = slotsFor(['2026-10-01', '2026-11-04', '2026-11-05', '2026-11-10']);
      expect(groupDates(slots, WINDOW)).toEqual(['2026-11-05', '2026-11-10']);
    });

    it('drops dates after the last calendar day of the window', () => {
      const slots = slotsFor(['2026-11-18', '2026-11-19', '2026-12-01']);
      expect(groupDates(slots, WINDOW)).toEqual(['2026-11-18']);
    });

    it('displays exactly the 14 calendar days of the window when every day has availability', () => {
      // The backend emits 15 dates for the requested window; the 15th day is
      // outside the public 14-calendar-day window and must not be displayed.
      const slots = slotsFor(novemberDates(5, 15));
      const groups = (component as any).groupByDate(slots, WINDOW) as { date: string; slots: any[] }[];

      expect(groups.length).toBe(14);
      expect(groups.map((g) => g.date)).toEqual(novemberDates(5, 14));
      expect(groups.map((g) => g.date)).not.toContain('2026-11-19');
    });

    it('handles a window that crosses a month and year boundary', () => {
      const window = { start: '2026-12-20', end: '2027-01-02' };
      const slots = slotsFor(['2026-12-19', '2026-12-25', '2027-01-03', '2027-01-02', '2026-12-31']);
      expect(groupDates(slots, window)).toEqual(['2026-12-25', '2026-12-31', '2027-01-02']);
    });

    it('does not create a date group for a day without available slots', () => {
      // Only 3 of the 14 calendar days of the window have availability.
      const slots = slotsFor(['2026-11-12', '2026-11-06', '2026-11-09']);
      const groups = (component as any).groupByDate(slots, WINDOW) as { date: string; slots: any[] }[];

      expect(groups.length).toBe(3);
      expect(groups.map((g) => g.date)).toEqual(['2026-11-06', '2026-11-09', '2026-11-12']);
    });

    it('returns all dates when fewer than 14 calendar days have availability, still sorted', () => {
      const slots = slotsFor(['2026-11-15', '2026-11-07', '2026-11-09']);
      expect(groupDates(slots, WINDOW)).toEqual(['2026-11-07', '2026-11-09', '2026-11-15']);
    });

    it('returns exactly 14 groups when exactly 14 calendar days have availability', () => {
      const groups = (component as any).groupByDate(slotsFor(novemberDates(5, 14)), WINDOW) as { date: string; slots: any[] }[];
      expect(groups.length).toBe(14);
    });

    it('returns an empty list when no slot falls inside the window', () => {
      const slots = slotsFor(['2026-11-01', '2026-11-20', '2026-12-01']);
      const groups = (component as any).groupByDate(slots, WINDOW) as { date: string; slots: any[] }[];
      expect(groups).toEqual([]);
    });

    it('returns an empty list for empty availability', () => {
      const groups = (component as any).groupByDate([]) as { date: string; slots: any[] }[];
      expect(groups).toEqual([]);
    });
  });

  describe('multiple recurring availability configurations', () => {
    // Trainer's scenario, expressed as the recurring weekly configurations the
    // practitioner maintains in HCW:
    //   A — Monday
    //   B — Wednesday and Friday
    //   C — Wednesday and Friday
    // The backend expands every recurring BookingSlot across the 15 calendar
    // days it generates from from_date and answers with one flat list of slots
    // exposing only date/start_time/end_time/duration/user_* (there is no
    // configuration identifier in the response), so that flat payload is what
    // the booking page has to group.
    const SLOT_DURATION = 60;
    const DISPLAY_WINDOW = { start: '2026-11-06', end: '2026-11-19' };
    // 2026-11-06 is a Friday, so the generated 15-date window ends on 2026-11-20.
    const BACKEND_WINDOW_DATES = Array.from(
      { length: 15 },
      (_, i) => `2026-11-${String(6 + i).padStart(2, '0')}`
    );

    interface RecurringConfiguration {
      label: string;
      /** Weekdays with availability, 0 = Sunday … 6 = Saturday. */
      weekdays: number[];
      /** Availability periods, `[start, end]` as `HH:mm`. */
      periods: [string, string][];
    }

    const CONFIGURATIONS: RecurringConfiguration[] = [
      { label: 'A — Monday', weekdays: [1], periods: [['09:00', '12:00']] },
      { label: 'B — Wednesday and Friday', weekdays: [3, 5], periods: [['08:00', '10:00']] },
      { label: 'C — Wednesday and Friday', weekdays: [3, 5], periods: [['13:00', '15:00']] },
    ];

    // Dates served by configuration B and configuration C together.
    const SHARED_DATES = ['2026-11-06', '2026-11-11', '2026-11-13', '2026-11-18'];
    const FRIDAY_OUTSIDE_WINDOW = '2026-11-20';

    function weekdayOf(dateKey: string): number {
      const [y, m, d] = dateKey.split('-').map(Number);
      return new Date(y, m - 1, d).getDay();
    }

    function minutesOf(time: string): number {
      const [h, m] = time.split(':').map(Number);
      return h * 60 + m;
    }

    function timeKeyOf(minutes: number): string {
      return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}:00`;
    }

    function periodSlots(dateKey: string, period: [string, string]): any[] {
      const end = minutesOf(period[1]);
      const slots: any[] = [];
      for (let start = minutesOf(period[0]); start + SLOT_DURATION <= end; start += SLOT_DURATION) {
        slots.push(makeSlot(dateKey, timeKeyOf(start), timeKeyOf(start + SLOT_DURATION), SLOT_DURATION));
      }
      return slots;
    }

    /**
     * Backend-equivalent payload: the slots endpoint iterates the
     * practitioner's recurring configurations and emits each configuration's
     * slots day by day across the generated window, so the list arrives
     * ordered configuration by configuration (not date by date).
     */
    function configurationPayload(
      configurations: RecurringConfiguration[] = CONFIGURATIONS,
      dates: string[] = BACKEND_WINDOW_DATES
    ): any[] {
      const slots: any[] = [];
      for (const configuration of configurations) {
        for (const date of dates) {
          if (!configuration.weekdays.includes(weekdayOf(date))) continue;
          for (const period of configuration.periods) {
            slots.push(...periodSlots(date, period));
          }
        }
      }
      return slots;
    }

    function groupsOf(slots: any[], window: any = DISPLAY_WINDOW): { date: string; slots: any[] }[] {
      return (component as any).groupByDate(slots, window) as { date: string; slots: any[] }[];
    }

    function startTimesOf(group: { date: string; slots: any[] }): string[] {
      return group.slots.map((slot) => slot.start_time);
    }

    function slotButtons(): HTMLButtonElement[] {
      return Array.from(
        fixture.nativeElement.querySelectorAll('[role="list"][aria-label="Available times"] button')
      ) as HTMLButtonElement[];
    }

    it('groups the slots of three recurring configurations under their calendar dates', () => {
      const groups = groupsOf(configurationPayload());

      // Payload order is 09, 16, then 06, 11, 13, 18, 20 — the display must
      // still be chronological by calendar date.
      expect(groups.map((group) => group.date)).toEqual([
        '2026-11-06',
        '2026-11-09',
        '2026-11-11',
        '2026-11-13',
        '2026-11-16',
        '2026-11-18',
      ]);
      expect(groups.map(startTimesOf)).toEqual([
        ['08:00:00', '09:00:00', '13:00:00', '14:00:00'], // B (morning) + C (afternoon)
        ['09:00:00', '10:00:00', '11:00:00'], // A only
        ['08:00:00', '09:00:00', '13:00:00', '14:00:00'], // B + C
        ['08:00:00', '09:00:00', '13:00:00', '14:00:00'], // B + C
        ['09:00:00', '10:00:00', '11:00:00'], // A only
        ['08:00:00', '09:00:00', '13:00:00', '14:00:00'], // B + C
      ]);
      expect(groups.reduce((total, group) => total + group.slots.length, 0)).toBe(22);
    });

    it('keeps every slot of a date served by more than one configuration, exactly once', () => {
      const groups = groupsOf(configurationPayload());
      const slotKeys = groups.flatMap((group) =>
        group.slots.map((slot) => `${slot.date} ${slot.start_time}`)
      );

      // 22 in-window slots, no loss and no duplication.
      expect(slotKeys.length).toBe(22);
      expect(new Set(slotKeys).size).toBe(22);

      for (const date of SHARED_DATES) {
        const group = groups.find((candidate) => candidate.date === date);
        expect(startTimesOf(group!)).toEqual([
          '08:00:00', // configuration B
          '09:00:00', // configuration B
          '13:00:00', // configuration C, emitted after B but sorted after it
          '14:00:00', // configuration C
        ]);
      }
    });

    it('excludes configuration dates outside the 14-calendar-day window without dropping in-window slots', () => {
      expect(weekdayOf(FRIDAY_OUTSIDE_WINDOW)).toBe(5);

      const groups = groupsOf(configurationPayload());

      // 2026-11-20 is the Friday of configurations B and C, but it is the 15th
      // calendar day of the generated window, so it must not be displayed.
      expect(groups.map((group) => group.date)).not.toContain(FRIDAY_OUTSIDE_WINDOW);

      // The in-window Fridays keep all four slots of both configurations.
      expect(startTimesOf(groups.find((group) => group.date === '2026-11-13')!)).toEqual([
        '08:00:00',
        '09:00:00',
        '13:00:00',
        '14:00:00',
      ]);
      expect(groups.length).toBe(6);
    });

    it('produces the same groups whatever order the configurations are emitted in', () => {
      const expected = groupsOf(configurationPayload());

      expect(groupsOf(configurationPayload().reverse())).toEqual(expected);
      expect(
        groupsOf(configurationPayload([CONFIGURATIONS[2], CONFIGURATIONS[0], CONFIGURATIONS[1]]))
      ).toEqual(expected);
    });

    it('groups a three-configuration payload into the 14 calendar days starting today', () => {
      // Deterministic clock at midnight today, so every slot the payload
      // carries for today is still in the future when the window is built.
      const midnight = new Date();
      midnight.setHours(0, 0, 0, 0);
      spyOn(component as any, 'now').and.returnValue(midnight);

      const bookingWindow = (component as any).bookingWindow() as { start: string; end: string };
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      // The backend generates 15 calendar days from from_date, so the generated
      // range starts at today and runs one day past the display window.
      const backendDates = Array.from({ length: 15 }, (_, i) => {
        const date = new Date(today);
        date.setDate(date.getDate() + i);
        return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(
          date.getDate()
        ).padStart(2, '0')}`;
      });

      const payload = configurationPayload(CONFIGURATIONS, backendDates);
      const inWindowSlots = payload.filter(
        (slot) => slot.date >= bookingWindow.start && slot.date <= bookingWindow.end
      );
      // The 15th generated day is always past the display window.
      expect(backendDates[backendDates.length - 1] > bookingWindow.end).toBe(true);

      const apiService = TestBed.inject(ApiService);
      spyOn(apiService, 'getReasonSlots').and.returnValue(of(payload) as any);
      (component as any).doctorId = 42;
      (component as any).doctor = {
        pk: 42,
        first_name: 'Dr',
        last_name: 'Smith',
        specialities: [{ id: 1, name: 'Cardiology' }],
      };
      (component as any).reason = { id: 1, name: 'General consultation', assignment_method: 'appointment', duration: 60 };
      (component as any).loadSlots();
      fixture.detectChanges();

      const dates = component.dateGroups.map((group) => group.date);
      expect(dates).toEqual([...new Set(inWindowSlots.map((slot) => slot.date))].sort());
      expect(dates.every((date) => date >= bookingWindow.start && date <= bookingWindow.end)).toBe(true);
      expect(dates).not.toContain(backendDates[backendDates.length - 1]);
      expect(dates.length).toBeGreaterThan(0);
      expect(component.state).toBe('ready');

      // No slot is lost and every date keeps its slots ordered by start time.
      expect(component.dateGroups.reduce((total, group) => total + group.slots.length, 0)).toBe(
        inWindowSlots.length
      );
      for (const group of component.dateGroups) {
        expect(group.slots.map((slot) => slot.start_time)).toEqual(
          [...group.slots.map((slot) => slot.start_time)].sort()
        );
      }
    });

    it('clears the selected appointment when the patient selects another date', () => {
      (component as any).doctor = {
        pk: 42,
        first_name: 'Dr',
        last_name: 'Smith',
        specialities: [{ id: 1, name: 'Cardiology' }],
      };
      component.dateGroups = groupsOf(configurationPayload());
      component.state = 'ready';

      component.selectDate('2026-11-06');
      fixture.detectChanges();

      const fridayButtons = slotButtons();
      expect(fridayButtons.length).toBe(4);
      fridayButtons[0].click();
      fixture.detectChanges();

      expect(component.selectedDate).toBe('2026-11-06');
      expect(component.selectedSlot?.start_time).toBe('08:00:00');
      expect(component.canContinue).toBe(true);
      expect(fixture.nativeElement.textContent).toContain('Selected appointment: 8:00 AM – 9:00 AM (60 min)');

      component.selectDate('2026-11-09');
      fixture.detectChanges();

      expect(component.selectedDate).toBe('2026-11-09');
      expect(component.selectedSlot).toBeNull();
      expect(component.canContinue).toBe(false);
      expect(fixture.nativeElement.textContent).not.toContain('Selected appointment:');
      expect(slotButtons().map((button) => button.textContent!.trim())).toEqual([
        '9:00–10:00 AM',
        '10:00–11:00 AM',
        '11:00 AM – 12:00 PM',
      ]);
    });
  });

  describe('appointment interval labels', () => {
    function slotAt(date: string, startTime: string, endTime: string | null, duration: number): any {
      return {
        date,
        start_time: startTime,
        end_time: endTime,
        duration,
        user_id: 1,
        user_email: 'doctor@example.com',
        user_first_name: 'Doctor',
        user_last_name: 'One',
      };
    }

    it('shows the complete interval of a 30-minute morning appointment', () => {
      expect(component.formatSlotLabel(slotAt('2026-11-10', '09:00:00', '09:30:00', 30))).toBe('9:00–9:30 AM');
      expect(component.formatSlotLabel(slotAt('2026-11-10', '09:30:00', '10:00:00', 30))).toBe('9:30–10:00 AM');
    });

    it('shows the complete interval of a 30-minute afternoon appointment', () => {
      expect(component.formatSlotLabel(slotAt('2026-11-10', '14:00:00', '14:30:00', 30))).toBe('2:00–2:30 PM');
      expect(component.formatSlotLabel(slotAt('2026-11-10', '14:30:00', '15:00:00', 30))).toBe('2:30–3:00 PM');
    });

    it('labels an appointment that crosses noon with both AM and PM', () => {
      expect(component.formatSlotLabel(slotAt('2026-11-10', '11:30:00', '12:30:00', 60))).toBe('11:30 AM – 12:30 PM');
      expect(component.formatSlotLabel(slotAt('2026-11-10', '12:30:00', '13:30:00', 60))).toBe('12:30–1:30 PM');
    });

    it('labels noon and late-evening appointments correctly', () => {
      expect(component.formatSlotLabel(slotAt('2026-11-10', '12:00:00', '12:30:00', 30))).toBe('12:00–12:30 PM');
      expect(component.formatSlotLabel(slotAt('2026-11-10', '23:00:00', '23:30:00', 30))).toBe('11:00–11:30 PM');
    });

    it('derives the end time from the end time reported for the slot', () => {
      // The duration is 30 minutes but the slot data ends 75 minutes later.
      expect(component.formatSlotLabel(slotAt('2026-11-10', '09:00:00', '10:15:00', 30))).toBe('9:00–10:15 AM');
    });

    it('derives the end time from the consultation duration when the slot has no end time', () => {
      expect(component.formatSlotLabel(slotAt('2026-11-10', '09:00:00', null, 45))).toBe('9:00–9:45 AM');
    });

    it('falls back to the duration when the slot end time is not after its start time', () => {
      expect(component.formatSlotLabel(slotAt('2026-11-10', '09:00:00', '00:30:00', 30))).toBe('9:00–9:30 AM');
    });
  });

  describe('appointment time display in the template', () => {
    const DAY = '2026-11-10';

    function slotAt(startTime: string, endTime: string | null, duration: number): any {
      return {
        date: DAY,
        start_time: startTime,
        end_time: endTime,
        duration,
        user_id: 1,
        user_email: 'doctor@example.com',
        user_first_name: 'Doctor',
        user_last_name: 'One',
      };
    }

    function renderDay(slots: any[]): HTMLButtonElement[] {
      (component as any).doctor = {
        pk: 42,
        first_name: 'Dr',
        last_name: 'Smith',
        specialities: [{ id: 1, name: 'Cardiology' }],
      };
      (component as any).dateGroups = (component as any).groupByDate(slots, { start: DAY, end: DAY });
      component.state = 'ready';
      component.selectDate(DAY);
      fixture.detectChanges();

      return Array.from(
        fixture.nativeElement.querySelectorAll('[role="list"][aria-label="Available times"] button')
      ) as HTMLButtonElement[];
    }

    function labelsOf(buttons: HTMLButtonElement[]): string[] {
      return buttons.map((button) => button.textContent!.replace(/\s+/g, ' ').trim());
    }

    function relativeLuminance(rgb: string): number {
      const [r, g, b] = rgb
        .match(/\d+(\.\d+)?/g)!
        .map(Number)
        .map((channel) => {
          const value = channel / 255;
          return value <= 0.03928 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4);
        });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    }

    function contrastRatio(a: string, b: string): number {
      const first = relativeLuminance(a);
      const second = relativeLuminance(b);
      return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
    }

    it('renders both start and end time on every appointment button', () => {
      // Two availability periods of the same day, 30-minute appointments.
      const buttons = renderDay([
        slotAt('09:00:00', '09:30:00', 30),
        slotAt('09:30:00', '10:00:00', 30),
        slotAt('14:00:00', '14:30:00', 30),
        slotAt('14:30:00', '15:00:00', 30),
      ]);

      expect(labelsOf(buttons)).toEqual(['9:00–9:30 AM', '9:30–10:00 AM', '2:00–2:30 PM', '2:30–3:00 PM']);
    });

    it('renders AM and PM intervals correctly when the day crosses noon', () => {
      const buttons = renderDay([
        slotAt('09:00:00', '10:00:00', 60),
        slotAt('11:30:00', '12:30:00', 60),
        slotAt('12:30:00', '13:30:00', 60),
        slotAt('23:00:00', '23:30:00', 30),
      ]);

      expect(labelsOf(buttons)).toEqual([
        '9:00–10:00 AM',
        '11:30 AM – 12:30 PM',
        '12:30–1:30 PM',
        '11:00–11:30 PM',
      ]);
    });

    it('renders the end time matching the consultation duration of the slot', () => {
      const buttons = renderDay([
        slotAt('08:00:00', null, 15),
        slotAt('08:15:00', null, 15),
        slotAt('08:30:00', null, 60),
      ]);

      expect(labelsOf(buttons)).toEqual(['8:00–8:15 AM', '8:15–8:30 AM', '8:30–9:30 AM']);
    });

    it('selects the clicked appointment and keeps the full interval in the summary', () => {
      const buttons = renderDay([
        slotAt('09:00:00', '09:30:00', 30),
        slotAt('09:30:00', '10:00:00', 30),
        slotAt('14:00:00', '14:30:00', 30),
      ]);

      buttons[2].click();
      fixture.detectChanges();

      expect(component.selectedDate).toBe(DAY);
      expect(component.selectedSlot?.start_time).toBe('14:00:00');
      expect(component.selectedSlot?.end_time).toBe('14:30:00');
      expect(component.selectedTimeLabel).toBe('2:00 PM – 2:30 PM');
      expect(component.canContinue).toBe(true);
      expect(buttons[2].getAttribute('aria-pressed')).toBe('true');
      expect(buttons[0].getAttribute('aria-pressed')).toBe('false');
      expect(fixture.nativeElement.textContent).toContain('Selected appointment: 2:00 PM – 2:30 PM (30 min)');
    });

    it('renders the selected appointment button with a readable high-contrast label', () => {
      const buttons = renderDay([slotAt('09:00:00', '09:30:00', 30), slotAt('09:30:00', '10:00:00', 30)]);

      buttons[0].click();
      fixture.detectChanges();

      const styles = window.getComputedStyle(buttons[0]);
      expect(styles.color).toBe('rgb(255, 255, 255)');
      expect(styles.backgroundColor).toBe('rgb(18, 59, 86)');
      expect(contrastRatio(styles.color, styles.backgroundColor)).toBeGreaterThan(4.5);

      const unselectedStyles = window.getComputedStyle(buttons[1]);
      expect(unselectedStyles.color).toBe('rgb(22, 58, 80)');
      expect(contrastRatio(unselectedStyles.color, unselectedStyles.backgroundColor)).toBeGreaterThan(4.5);
    });
  });

  describe('booking window — 14 calendar days starting today', () => {
    // Deterministic clock: Monday 12 October 2026, 10:00 in the browser timezone.
    const NOW = new Date(2026, 9, 12, 10, 0, 0);

    beforeEach(() => {
      spyOn(component as any, 'now').and.returnValue(NOW);
    });

    function dateKeyOffset(offsetDays: number): string {
      const d = new Date(NOW);
      d.setDate(d.getDate() + offsetDays);
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${y}-${m}-${day}`;
    }

    function badgeText(dateKey: string): string {
      const [y, m, d] = dateKey.split('-').map(Number);
      const date = new Date(y, m - 1, d);
      const weekday = new Intl.DateTimeFormat('en-US', { weekday: 'short' }).format(date);
      const month = new Intl.DateTimeFormat('en-US', { month: 'short' }).format(date);
      // The date badge renders weekday, day and month in separate spans.
      return `${weekday}${d}${month}`;
    }

    function loadAvailability(slots: any[]): void {
      const apiService = TestBed.inject(ApiService);
      spyOn(apiService, 'getReasonSlots').and.returnValue(of(slots) as any);
      (component as any).doctorId = 42;
      (component as any).doctor = {
        pk: 42,
        first_name: 'Dr',
        last_name: 'Smith',
        specialities: [{ id: 1, name: 'Cardiology' }],
      };
      (component as any).reason = { id: 1, name: 'General consultation', assignment_method: 'appointment', duration: 30 };
      (component as any).loadSlots();
      fixture.detectChanges();
    }
    function makeSlotOffset(offsetDays: number, startTime = '09:00:00'): any {
      const [h, m] = startTime.split(':').map(Number);
      const total = h * 60 + m + 30;
      const endTime = `${String(Math.floor(total / 60) % 24).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}:00`;
      return makeSlot(dateKeyOffset(offsetDays), startTime, endTime);
    }

    function dateButtons(): HTMLButtonElement[] {
      return Array.from(
        fixture.nativeElement.querySelectorAll('[role="list"][aria-label="Available dates"] button')
      ) as HTMLButtonElement[];
    }

    function slotButtons(): HTMLButtonElement[] {
      return Array.from(
        fixture.nativeElement.querySelectorAll('[role="list"][aria-label="Available times"] button')
      ) as HTMLButtonElement[];
    }

    it('requests availability from today and never earlier', () => {
      const apiService = TestBed.inject(ApiService);
      const getReasonSlotsSpy = spyOn(apiService, 'getReasonSlots').and.returnValue(of([]) as any);

      (component as any).doctorId = 42;
      (component as any).reason = { id: 1, name: 'General consultation' };
      (component as any).loadSlots();

      expect(getReasonSlotsSpy).toHaveBeenCalledWith(
        1,
        jasmine.objectContaining({ user_id: 42, from_date: dateKeyOffset(0) })
      );
    });

    it('uses today and the following 13 calendar days as its window', () => {
      const window = (component as any).bookingWindow() as { start: string; end: string };
      expect(window).toEqual({ start: dateKeyOffset(0), end: dateKeyOffset(13) });
    });

    it('displays exactly the 14 calendar days starting today when the backend emits 15 dates', () => {
      // The backend generates a 15-calendar-day window starting at from_date.
      // The clock is 10:00, so today is represented by a slot that has not
      // started yet; the remaining 14 generated days follow.
      const slots = [
        makeSlotOffset(0, '14:00:00'),
        ...Array.from({ length: 14 }, (_, i) => makeSlotOffset(i + 1)),
      ];

      loadAvailability(slots);

      const dates = component.dateGroups.map((group) => group.date);
      expect(dates).toEqual(Array.from({ length: 14 }, (_, i) => dateKeyOffset(i)));
      expect(component.state).toBe('ready');
      expect(dateButtons().length).toBe(14);
      expect(dateButtons().map((button) => button.textContent!.trim())).toEqual(
        Array.from({ length: 14 }, (_, i) => badgeText(dateKeyOffset(i)))
      );
    });

    it('does not display dates outside the 14-calendar-day window', () => {
      const slots = [
        makeSlotOffset(0, '14:00:00'), // today, inside the window
        ...Array.from({ length: 14 }, (_, i) => makeSlotOffset(i + 1)), // today + 1 .. today + 13
        makeSlotOffset(14), // the 15th calendar day
        makeSlotOffset(20), // far beyond the window
      ];

      loadAvailability(slots);

      const dates = component.dateGroups.map((group) => group.date);
      expect(dates).toEqual(Array.from({ length: 14 }, (_, i) => dateKeyOffset(i)));
      expect(dates).not.toContain(dateKeyOffset(14));
      expect(dates).not.toContain(dateKeyOffset(20));
      expect(dateButtons().length).toBe(14);
      expect(component.state).toBe('ready');
    });

    it('does not create a date group for a day without available slots', () => {
      loadAvailability([makeSlotOffset(2), makeSlotOffset(6), makeSlotOffset(9)]);

      const dates = component.dateGroups.map((group) => group.date);
      expect(dates).toEqual([dateKeyOffset(2), dateKeyOffset(6), dateKeyOffset(9)]);
      expect(dateButtons().length).toBe(3);
      expect(component.state).toBe('ready');
    });

    it('shows the remaining days when fewer than 14 days have availability', () => {
      const slots = [makeSlotOffset(13), makeSlotOffset(4), makeSlotOffset(8)];
      loadAvailability(slots);

      expect(component.dateGroups.map((group) => group.date)).toEqual([
        dateKeyOffset(4),
        dateKeyOffset(8),
        dateKeyOffset(13),
      ]);
      expect(component.state).toBe('ready');
    });

    it('keeps the last calendar day of the window and drops the 15th generated day', () => {
      // The backend generates 15 calendar days from from_date, so the day after
      // the window is present in the payload but must not be displayed.
      const slots = [makeSlotOffset(13, '09:00:00'), makeSlotOffset(14, '09:00:00')];
      loadAvailability(slots);

      expect(component.dateGroups.map((group) => group.date)).toEqual([dateKeyOffset(13)]);
      expect(component.dateGroups[0].slots.length).toBe(1);
      expect(component.state).toBe('ready');
    });

    it('is empty when today has no bookable appointment left', () => {
      // Today, but both slots already started at 10:00.
      const slots = [
        makeSlotOffset(0, '08:00:00'),
        makeSlotOffset(0, '09:30:00'),
        makeSlotOffset(0, '09:45:00'),
      ];
      loadAvailability(slots);

      expect(component.dateGroups).toEqual([]);
      expect(component.state).toBe('empty');
      expect(dateButtons().length).toBe(0);
      expect(slotButtons().length).toBe(0);
    });

    it('is empty when nothing but past and out-of-window availability exists', () => {
      const slots = [
        makeSlotOffset(0, '09:00:00'),
        makeSlotOffset(14, '09:00:00'),
        makeSlotOffset(15, '09:00:00'),
      ];
      loadAvailability(slots);

      expect(component.dateGroups).toEqual([]);
      expect(component.state).toBe('empty');
    });

    it('hides only the appointments of today that already started', () => {
      const slots = [
        makeSlotOffset(0, '08:00:00'), // past
        makeSlotOffset(0, '09:30:00'), // past
        makeSlotOffset(0, '11:00:00'), // still upcoming
        makeSlotOffset(0, '14:00:00'), // still upcoming
        makeSlotOffset(1, '09:00:00'),
      ];
      loadAvailability(slots);

      const today = component.dateGroups.find((group) => group.date === dateKeyOffset(0));
      expect(component.dateGroups.map((group) => group.date)).toEqual([
        dateKeyOffset(0),
        dateKeyOffset(1),
      ]);
      expect(today?.slots.map((slot) => slot.start_time)).toEqual(['11:00:00', '14:00:00']);
      expect(component.state).toBe('ready');
    });

    it('excludes an appointment that starts exactly now', () => {
      const slots = [
        makeSlot(dateKeyOffset(0), '10:00:00', '10:30:00'),
        makeSlot(dateKeyOffset(0), '10:01:00', '10:31:00'),
      ];
      loadAvailability(slots);

      expect(component.dateGroups[0].slots.map((slot) => slot.start_time)).toEqual(['10:01:00']);
    });

    it('advances the window and reloads when the calendar day changes', () => {
      const apiService = TestBed.inject(ApiService);
      const getReasonSlotsSpy = spyOn(apiService, 'getReasonSlots').and.returnValue(of([]) as any);

      (component as any).doctorId = 42;
      (component as any).reason = { id: 1, name: 'General consultation' };
      (component as any).currentDay = '2026-10-12';
      (component as any).loadSlots();

      expect(getReasonSlotsSpy).toHaveBeenCalledWith(
        1,
        jasmine.objectContaining({ from_date: '2026-10-12' })
      );

      // The page stays open across midnight: the clock moves to the next day.
      (component as any).now = () => new Date(2026, 9, 13, 8, 0, 0);
      component.refreshWindowIfDayChanged();

      expect(getReasonSlotsSpy).toHaveBeenCalledWith(
        1,
        jasmine.objectContaining({ from_date: '2026-10-13' })
      );

      // Refreshing again on the same day must not issue another request.
      const requestCount = getReasonSlotsSpy.calls.count();
      component.refreshWindowIfDayChanged();
      expect(getReasonSlotsSpy.calls.count()).toBe(requestCount);
    });

    it('does not request availability when no day change happened', () => {
      const apiService = TestBed.inject(ApiService);
      const getReasonSlotsSpy = spyOn(apiService, 'getReasonSlots').and.returnValue(of([]) as any);

      (component as any).doctorId = 42;
      (component as any).reason = { id: 1, name: 'General consultation' };
      (component as any).loadSlots();
      getReasonSlotsSpy.calls.reset();

      component.refreshWindowIfDayChanged();

      expect(getReasonSlotsSpy).not.toHaveBeenCalled();
    });

    it('drops a selection that the reloaded window no longer offers', () => {
      const apiService = TestBed.inject(ApiService);
      spyOn(apiService, 'getReasonSlots').and.returnValue(of([]) as any);
      (component as any).doctorId = 42;
      (component as any).doctor = {
        pk: 42,
        first_name: 'Dr',
        last_name: 'Smith',
        specialities: [{ id: 1, name: 'Cardiology' }],
      };
      (component as any).reason = { id: 1, name: 'General consultation' };

      // The patient selected the last day of the window.
      (component as any).selectedDate = dateKeyOffset(13);
      (component as any).selectedSlot = makeSlot(dateKeyOffset(13), '09:00:00', '09:30:00');

      // The rolling window advanced, so that date is no longer offered.
      (component as any).currentDay = '2026-10-13';
      (component as any).now = () => new Date(2026, 9, 14, 10, 0, 0);
      component.refreshWindowIfDayChanged();

      expect(component.selectedDate).toBeNull();
      expect(component.selectedSlot).toBeNull();
      expect(component.canContinue).toBe(false);
    });

    it('shows the empty state when no slot falls inside the window', () => {
      loadAvailability([makeSlotOffset(14), makeSlotOffset(15), makeSlotOffset(30)]);

      expect(component.dateGroups).toEqual([]);
      expect(component.state).toBe('empty');
      expect(dateButtons().length).toBe(0);
    });

    it('renders date buttons in chronological order across different weekdays from a scrambled payload', () => {
      const payloadOffsets = [3, 1, 9, 2, 13];
      loadAvailability(payloadOffsets.map((offset) => makeSlotOffset(offset)));

      expect(component.dateGroups.map((group) => group.date)).toEqual(
        payloadOffsets.slice().sort((a, b) => a - b).map((offset) => dateKeyOffset(offset))
      );
      expect(dateButtons().map((button) => button.textContent!.trim())).toEqual(
        [1, 2, 3, 9, 13].map((offset) => badgeText(dateKeyOffset(offset)))
      );
    });

    it('selects the appointment that was clicked within the displayed window', () => {
      const slots = [makeSlotOffset(2, '09:00:00'), makeSlotOffset(2, '14:00:00'), makeSlotOffset(2, '14:30:00')];
      loadAvailability(slots);

      const firstDate = component.dateGroups[0].date;
      component.selectDate(firstDate);
      fixture.detectChanges();

      const buttons = slotButtons();
      expect(buttons.length).toBe(3);
      expect(buttons[1].textContent!.replace(/\s+/g, ' ').trim()).toBe('2:00–2:30 PM');

      buttons[1].click();
      fixture.detectChanges();

      expect(component.selectedDate).toBe(firstDate);
      expect(component.selectedSlot?.date).toBe(firstDate);
      expect(component.selectedSlot?.start_time).toBe('14:00:00');
      expect(component.selectedSlot?.end_time).toBe('14:30:00');
      expect(component.canContinue).toBe(true);
    });
  });

  describe('timezone selector', () => {
    const NOW = new Date(2026, 9, 12, 10, 0, 0);

    function slotIn(zone: string, date = '2026-10-13'): any {
      return {
        date, start_time: '10:00:00', end_time: '10:30:00', duration: 30, timezone: zone,
        user_id: 42, user_email: '', user_first_name: '', user_last_name: '',
      };
    }

    function prepare(api: jasmine.Spy): void {
      spyOn(component as any, 'now').and.returnValue(NOW);
      const apiService = TestBed.inject(ApiService);
      (apiService as any).getReasonSlots = api;
      (component as any).doctorId = 42;
      (component as any).doctor = { pk: 42, first_name: 'Dr', last_name: 'Smith', specialities: [{ id: 1, name: 'Cardiology' }] };
      (component as any).reason = { id: 1, name: 'General consultation', assignment_method: 'appointment', duration: 30 };
      (component as any).timezone = 'Asia/Kolkata';
      (component as any).loadSlots();
      fixture.detectChanges();
    }

    function select(): HTMLSelectElement {
      return fixture.nativeElement.querySelector('#booking-timezone-select') as HTMLSelectElement;
    }

    function choose(zone: string): void {
      const el = select();
      el.value = zone;
      el.dispatchEvent(new Event('change'));
      fixture.detectChanges();
    }

    it('shows the detected zone as the selected option', () => {
      prepare(jasmine.createSpy('slots').and.returnValue(of([slotIn('Asia/Kolkata')])));
      expect(select().value).toBe('Asia/Kolkata');
    });

    it('keeps a manual selection after availability reloads', () => {
      const api = jasmine.createSpy('slots').and.callFake((_id: number, p: any) => of([slotIn(p.timezone)]));
      prepare(api);

      choose('Europe/Zurich');
      expect(select().value).toBe('Europe/Zurich');
      expect(api.calls.mostRecent().args[1].timezone).toBe('Europe/Zurich');

      choose('America/New_York');
      choose('Europe/Zurich');
      expect(select().value).toBe('Europe/Zurich');
      expect(component.timezone).toBe('Europe/Zurich');
    });

    it('keeps the same selector element mounted while availability reloads', () => {
      const pending = new Subject<any[]>();
      const api = jasmine.createSpy('slots').and.returnValue(of([slotIn('Asia/Kolkata')]));
      prepare(api);
      const before = select();

      api.and.returnValue(pending);
      choose('Europe/Zurich');

      expect(component.state).toBe('ready');
      expect(component.slotsLoading).toBe(true);
      expect(select()).toBe(before);
      expect(select().value).toBe('Europe/Zurich');

      pending.next([slotIn('Europe/Zurich')]);
      fixture.detectChanges();
      expect(component.slotsLoading).toBe(false);
      expect(select()).toBe(before);
      expect(select().value).toBe('Europe/Zurich');
    });

    it('ignores a late response for an earlier timezone', () => {
      const first = new Subject<any[]>();
      const second = new Subject<any[]>();
      const api = jasmine.createSpy('slots').and.returnValue(of([slotIn('Asia/Kolkata')]));
      prepare(api);

      api.and.returnValue(first);
      choose('Europe/Zurich');
      api.and.returnValue(second);
      choose('America/New_York');

      second.next([slotIn('America/New_York', '2026-10-14')]);
      first.next([slotIn('Europe/Zurich', '2026-10-15')]);
      fixture.detectChanges();

      expect(component.dateGroups.map((g) => g.date)).toEqual(['2026-10-14']);
      expect(component.slotsLoading).toBe(false);
    });

    it('stays on the ready view with an inline message when a refresh fails', () => {
      const api = jasmine.createSpy('slots').and.returnValue(of([slotIn('Asia/Kolkata')]));
      prepare(api);

      api.and.returnValue(new Subject<any[]>());
      const failing = new Subject<any[]>();
      api.and.returnValue(failing);
      choose('Europe/Zurich');
      failing.error(new Error('boom'));
      fixture.detectChanges();

      expect(component.state).toBe('ready');
      expect(component.slotsError).toBeTruthy();
      expect(select().value).toBe('Europe/Zurich');
    });

    it('does not tear the page down when a zone has no availability', () => {
      const api = jasmine.createSpy('slots').and.returnValue(of([slotIn('Asia/Kolkata')]));
      prepare(api);

      api.and.returnValue(of([]));
      choose('Pacific/Auckland');

      expect(component.state).toBe('ready');
      expect(select().value).toBe('Pacific/Auckland');
    });
  });
});
