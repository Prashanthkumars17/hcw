import { BookingStateService, BOOKING_DRAFT_KEY } from './booking-state.service';
import { AppointmentInfo, PatientDetails } from '../models/booking.model';

const APPOINTMENT: AppointmentInfo = {
  doctorId: 42,
  doctorName: 'Sarah Chen',
  speciality: 'Speech Therapist',
  reasonId: 7,
  date: '2026-04-15',
  startTime: '10:30:00',
  endTime: '11:00:00',
  duration: 30,
  user_id: 99,
};

const PATIENT: PatientDetails = {
  firstName: 'Jane',
  lastName: 'Doe',
  email: 'jane@example.com',
  phone: '+33612345678',
};

/** Convenience: a complete, valid appointment half. */
function completeAppointment(): AppointmentInfo {
  return { ...APPOINTMENT };
}

function completePatient(): PatientDetails {
  return { ...PATIENT };
}

function storedDraft(): unknown {
  const raw = sessionStorage.getItem(BOOKING_DRAFT_KEY);
  return raw === null ? null : (JSON.parse(raw) as unknown);
}

describe('BookingStateService', () => {
  let service: BookingStateService;

  /**
   * The service has no dependencies, so it is instantiated directly, matching the
   * convention of `token-storage.service.spec.ts`. Each test therefore builds its
   * own instance against the storage available at that moment: the real
   * sessionStorage, or the in-memory fallback when a spec makes it unusable.
   */
  function createService(): BookingStateService {
    return new BookingStateService();
  }

  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    service = createService();
  });

  afterEach(() => {
    sessionStorage.clear();
    localStorage.clear();
  });

  describe('saving and restoring appointment details', () => {
    it('stores and returns every appointment field the booking flow uses', () => {
      service.saveAppointment(completeAppointment());

      expect(service.getDraft().appointment).toEqual(APPOINTMENT);
      expect(service.snapshot().appointment).toEqual(APPOINTMENT);
      expect(service.isComplete()).toBe(false);
    });

    it('keeps the zone the slot is expressed in, through a reload', () => {
      service.saveAppointment({ ...completeAppointment(), timeZone: 'Asia/Kolkata' });

      expect(service.getDraft().appointment?.timeZone).toBe('Asia/Kolkata');
      expect(createService().getDraft().appointment?.timeZone).toBe('Asia/Kolkata');
    });

    it('drops a zone that is not text rather than trusting it', () => {
      service.saveAppointment({ ...completeAppointment(), timeZone: 42 as unknown as string });

      // The sanitiser guards what comes back from storage.
      expect(createService().getDraft().appointment?.timeZone).toBeUndefined();
    });

    it('restores the appointment from sessionStorage in a new service instance', () => {
      service.saveAppointment(completeAppointment());

      const restored = createService();

      expect(restored.getDraft().appointment).toEqual(APPOINTMENT);
    });

    it('emits the appointment through draft$', () => {
      const emissions: unknown[] = [];
      service.draft$.subscribe((draft) => emissions.push(draft.appointment));

      service.saveAppointment(completeAppointment());

      expect(emissions).toEqual([{}, APPOINTMENT]);
    });

    it('does not default appointment fields the booking flow never supplied', () => {
      service.saveAppointment({
        doctorId: 42,
        doctorName: 'Sarah Chen',
        speciality: 'Speech Therapist',
        reasonId: 7,
        date: '2026-04-15',
        startTime: '10:30:00',
        endTime: '11:00:00',
      });

      const appointment = service.getDraft().appointment ?? {};

      expect(appointment.duration).toBeUndefined();
      expect(appointment.user_id).toBeUndefined();
    });

    it('writes nothing to localStorage', () => {
      service.saveAppointment(completeAppointment());

      expect(localStorage.length).toBe(0);
    });
  });

  describe('saving and restoring patient details', () => {
    it('stores and returns every patient field the booking flow uses', () => {
      service.savePatient(completePatient());

      expect(service.getDraft().patient).toEqual(PATIENT);
      expect(service.snapshot().patient).toEqual(PATIENT);
    });

    it('restores the patient from sessionStorage in a new service instance', () => {
      service.savePatient(completePatient());

      const restored = createService();

      expect(restored.getDraft().patient).toEqual(PATIENT);
      expect(restored.isComplete()).toBe(false);
    });

    it('drops blank patient values instead of storing whitespace', () => {
      service.savePatient({
        firstName: 'Jane',
        lastName: '   ',
        email: 'jane@example.com',
        phone: '\t\n',
      });

      const patient = service.getDraft().patient ?? {};

      expect(patient.firstName).toBe('Jane');
      expect(patient.lastName).toBeUndefined();
      expect(patient.phone).toBeUndefined();
    });
  });

  describe('partial updates', () => {
    it('preserves unrelated appointment fields when one field changes', () => {
      service.saveAppointment(completeAppointment());

      service.patch({ appointment: { duration: 45 } });

      const appointment = service.getDraft().appointment ?? {};

      expect(appointment.duration).toBe(45);
      expect(appointment.doctorId).toBe(APPOINTMENT.doctorId);
      expect(appointment.doctorName).toBe(APPOINTMENT.doctorName);
      expect(appointment.reasonId).toBe(APPOINTMENT.reasonId);
      expect(appointment.startTime).toBe(APPOINTMENT.startTime);
    });

    it('preserves the appointment half when patient details are saved', () => {
      service.saveAppointment(completeAppointment());

      service.savePatient(completePatient());

      const draft = service.getDraft();
      expect(draft.appointment).toEqual(APPOINTMENT);
      expect(draft.patient).toEqual(PATIENT);
    });

    it('preserves the patient half when appointment details are saved', () => {
      service.savePatient(completePatient());

      service.saveAppointment(completeAppointment());

      const draft = service.getDraft();
      expect(draft.patient).toEqual(PATIENT);
      expect(draft.appointment).toEqual(APPOINTMENT);
    });

    it('clears a field with an explicit null', () => {
      service.saveAppointment(completeAppointment());

      service.patch({ appointment: { user_id: null } });

      expect(service.getDraft().appointment?.user_id).toBeUndefined();
    });

    it('ignores fields passed as undefined', () => {
      service.saveAppointment(completeAppointment());

      service.patch({ appointment: { user_id: undefined } });

      expect(service.getDraft().appointment?.user_id).toBe(APPOINTMENT.user_id);
    });

    it('trims patient input before storing it', () => {
      service.savePatient({ firstName: '  Jane  ', email: ' jane@example.com ' });

      expect(service.getDraft().patient?.firstName).toBe('Jane');
      expect(service.getDraft().patient?.email).toBe('jane@example.com');
    });
  });

  describe('clearing the draft', () => {
    it('removes every field', () => {
      service.saveAppointment(completeAppointment());
      service.savePatient(completePatient());

      service.clear();

      expect(service.isEmpty()).toBe(true);
      expect(service.getDraft().appointment).toEqual({});
      expect(service.getDraft().patient).toEqual({});
    });

    it('removes the draft from sessionStorage', () => {
      service.saveAppointment(completeAppointment());

      service.clear();

      expect(service.getDraft().appointment).toEqual({});
      expect(createService().getDraft().appointment).toEqual({});
    });

    it('is safe to call when nothing is stored', () => {
      expect(() => service.clear()).not.toThrow();
      expect(service.isEmpty()).toBe(true);
    });

    it('is safe to call twice', () => {
      service.savePatient(completePatient());
      service.clear();
      service.clear();

      expect(service.isEmpty()).toBe(true);
    });
  });

  describe('missing required fields', () => {
    it('reports nothing missing for a complete draft', () => {
      service.saveAppointment(completeAppointment());
      service.savePatient(completePatient());

      expect(service.missingFields()).toEqual([]);
      expect(service.missingAppointmentFields()).toEqual([]);
      expect(service.missingPatientFields()).toEqual([]);
      expect(service.isComplete()).toBe(true);
    });

    it('reports every missing appointment field on an empty draft', () => {
      service.savePatient(completePatient());

      expect(service.missingAppointmentFields()).toEqual([
        'doctorId',
        'date',
        'startTime',
        'endTime',
        'reasonId',
      ]);
      expect(service.missingFields()).toContain('Doctor');
      expect(service.missingFields()).toContain('Time');
      expect(service.missingFields()).toContain('Reason');
    });

    it('reports every missing patient field on an appointment-only draft', () => {
      service.saveAppointment(completeAppointment());

      expect(service.missingPatientFields()).toEqual([
        'firstName',
        'lastName',
        'email',
        'phone',
      ]);
    });

    it('reports a field as missing when it is blank, null or absent', () => {
      service.saveAppointment({ doctorId: 42, date: '2026-04-15', startTime: '10:30:00', reasonId: 7, endTime: ' ' });

      expect(service.missingAppointmentFields()).toEqual(['endTime']);

      service.patch({ appointment: { doctorId: null } });

      expect(service.missingAppointmentFields()).toContain('doctorId');
    });

    it('does not invent a value for a missing field', () => {
      service.saveAppointment({ doctorId: 42, date: '2026-04-15', startTime: '10:30:00', reasonId: 7 });
      service.savePatient({ firstName: 'Jane', lastName: 'Doe' });

      const draft = service.getDraft();

      // The service never fills these in: the flow has to ask the patient.
      expect(draft.appointment?.endTime).toBeUndefined();
      expect(draft.patient?.email).toBeUndefined();
      expect(draft.patient?.phone).toBeUndefined();
      expect(service.isComplete()).toBe(false);
    });

    it('treats a whitespace-only patient field as missing', () => {
      sessionStorage.setItem(
        BOOKING_DRAFT_KEY,
        JSON.stringify({
          version: 'v1',
          appointment: { doctorId: 42, date: '2026-04-15', startTime: '10:30:00', endTime: '11:00:00', reasonId: 7 },
          patient: { firstName: '   ', lastName: 'Doe', email: 'jane@example.com', phone: '+33612345678' },
        }),
      );

      const restored = createService();

      expect(restored.missingPatientFields()).toEqual(['firstName']);
    });
  });

  describe('malformed persisted JSON', () => {
    it('starts empty when the stored value is not JSON', () => {
      sessionStorage.setItem(BOOKING_DRAFT_KEY, '{not valid json');

      const restored = createService();

      expect(restored.isEmpty()).toBe(true);
      expect(restored.missingFields().length).toBeGreaterThan(0);
    });

    it('starts empty when the stored value is an array', () => {
      sessionStorage.setItem(BOOKING_DRAFT_KEY, '[1, 2, 3]');

      expect(createService().isEmpty()).toBe(true);
    });

    it('starts empty when the stored value is a scalar', () => {
      sessionStorage.setItem(BOOKING_DRAFT_KEY, '"just a string"');

      expect(createService().isEmpty()).toBe(true);
    });

    it('overwrites the corrupt entry rather than failing to start', () => {
      sessionStorage.setItem(BOOKING_DRAFT_KEY, 'corrupt');

      const restored = createService();
      restored.saveAppointment(completeAppointment());

      expect(createService().getDraft().appointment).toEqual(APPOINTMENT);
    });
  });

  describe('unsupported schema versions', () => {
    it('discards a draft from an unknown version', () => {
      sessionStorage.setItem(
        BOOKING_DRAFT_KEY,
        JSON.stringify({
          version: 'v2',
          appointment: { doctorId: 42, date: '2026-04-15', startTime: '10:30:00', endTime: '11:00:00', reasonId: 7 },
          patient: PATIENT,
        }),
      );

      const restored = createService();

      expect(restored.isEmpty()).toBe(true);
    });

    it('discards a draft with no version at all', () => {
      sessionStorage.setItem(
        BOOKING_DRAFT_KEY,
        JSON.stringify({
          appointment: { doctorId: 42, date: '2026-04-15', startTime: '10:30:00', endTime: '11:00:00', reasonId: 7 },
          patient: PATIENT,
        }),
      );

      expect(createService().isEmpty()).toBe(true);
    });

    it('writes the draft back under the version this build understands', () => {
      service.saveAppointment(completeAppointment());

      const stored = storedDraft() as { version: string };

      expect(stored.version).toBe('v1');
    });
  });

  describe('incomplete or invalid stored data', () => {
    it('keeps the valid fields and reports the rest as missing', () => {
      sessionStorage.setItem(
        BOOKING_DRAFT_KEY,
        JSON.stringify({
          version: 'v1',
          appointment: { doctorId: 42, doctorName: 'Sarah Chen', date: '2026-04-15' },
          patient: { firstName: 'Jane', phone: '+33612345678' },
        }),
      );

      const restored = createService();

      expect(restored.getDraft().appointment?.doctorName).toBe('Sarah Chen');
      expect(restored.missingAppointmentFields()).toEqual(['startTime', 'endTime', 'reasonId']);
      expect(restored.missingPatientFields()).toEqual(['lastName', 'email']);
    });

    it('drops appointment fields whose stored type is unusable', () => {
      sessionStorage.setItem(
        BOOKING_DRAFT_KEY,
        JSON.stringify({
          version: 'v1',
          appointment: {
            doctorId: 'not-a-number',
            reasonId: '  7  ',
            date: '  ',
            startTime: '10:30:00',
            endTime: '11:00:00',
            duration: 'thirty',
          },
        }),
      );

      const restored = createService();
      const appointment = restored.getDraft().appointment ?? {};

      expect(appointment.doctorId).toBeUndefined();
      expect(appointment.reasonId).toBe(7);
      expect(appointment.date).toBeUndefined();
      expect(appointment.duration).toBeUndefined();
      expect(restored.missingAppointmentFields()).toContain('doctorId');
    });

    it('drops patient fields that are not strings', () => {
      sessionStorage.setItem(
        BOOKING_DRAFT_KEY,
        JSON.stringify({
          version: 'v1',
          patient: { firstName: 42, lastName: 'Doe', email: null, phone: ['+33612345678'] },
        }),
      );

      const restored = createService();
      const patient = restored.getDraft().patient ?? {};

      expect(patient.firstName).toBeUndefined();
      expect(patient.lastName).toBe('Doe');
      expect(patient.email).toBeUndefined();
      expect(patient.phone).toBeUndefined();
    });

    it('drops unknown fields rather than carrying them forward', () => {
      sessionStorage.setItem(
        BOOKING_DRAFT_KEY,
        JSON.stringify({
          version: 'v1',
          appointment: { doctorId: 42, date: '2026-04-15', startTime: '10:30:00', endTime: '11:00:00', reasonId: 7, unexpected: 'x' },
          patient: { firstName: 'Jane', lastName: 'Doe', email: 'jane@example.com', phone: '+33612345678', notes: 'ignore me' },
        }),
      );

      const restored = createService();

      expect('unexpected' in (restored.getDraft().appointment ?? {})).toBe(false);
      expect('notes' in (restored.getDraft().patient ?? {})).toBe(false);
      expect(restored.isComplete()).toBe(true);
    });

    it('tolerates a stored section that is not an object', () => {
      sessionStorage.setItem(
        BOOKING_DRAFT_KEY,
        JSON.stringify({ version: 'v1', appointment: 'nope', patient: 7 }),
      );

      const restored = createService();

      expect(restored.getDraft().appointment).toEqual({});
      expect(restored.getDraft().patient).toEqual({});
    });
  });

  describe('when sessionStorage is unusable', () => {
    function blockWrites(): void {
      // Safari private mode keeps the object but throws on the first write, which
      // is the case the in-memory fallback covers.
      spyOn(sessionStorage, 'setItem').and.throwError('SecurityError');
    }

    it('falls back to memory and still saves, reads and clears a draft', () => {
      blockWrites();

      const memoryOnly = createService();
      memoryOnly.saveAppointment(completeAppointment());
      memoryOnly.savePatient(completePatient());

      expect(memoryOnly.getDraft().appointment).toEqual(APPOINTMENT);
      expect(memoryOnly.getDraft().patient).toEqual(PATIENT);
      expect(memoryOnly.isComplete()).toBe(true);

      memoryOnly.clear();

      expect(memoryOnly.isEmpty()).toBe(true);
    });

    it('does not lose the draft of the current tab when storage is blocked mid-flight', () => {
      blockWrites();

      const memoryOnly = createService();
      memoryOnly.saveAppointment({ doctorId: 42, date: '2026-04-15', startTime: '10:30:00', endTime: '11:00:00', reasonId: 7 });

      expect(memoryOnly.isComplete()).toBe(false);
      expect(memoryOnly.missingAppointmentFields()).toEqual([]);
    });

    it('does not throw when reading throws', () => {
      spyOn(sessionStorage, 'getItem').and.throwError('SecurityError');

      expect(() => createService()).not.toThrow();
      expect(createService().isEmpty()).toBe(true);
    });
  });

  describe('surviving service recreation within the same tab', () => {
    it('restores the full draft across two instances', () => {
      service.saveAppointment(completeAppointment());
      service.savePatient(completePatient());

      const restored = createService();

      expect(restored.getDraft().appointment).toEqual(APPOINTMENT);
      expect(restored.getDraft().patient).toEqual(PATIENT);
      expect(restored.isComplete()).toBe(true);
    });

    it('does not restore a draft cleared by another instance', () => {
      service.savePatient(completePatient());

      service.clear();

      const restored = createService();
      expect(restored.isEmpty()).toBe(true);
      expect(restored.missingFields().length).toBeGreaterThan(0);
    });

    it('reflects a partial update made by an earlier instance', () => {
      service.saveAppointment(completeAppointment());

      createService().patch({ patient: { ...PATIENT, phone: undefined } });

      const third = createService();
      expect(third.getDraft().appointment).toEqual(APPOINTMENT);
      expect(third.getDraft().patient?.phone).toBeUndefined();
    });
  });

  describe('snapshot isolation', () => {
    it('does not let a caller mutate the stored draft', () => {
      service.savePatient(completePatient());

      const snapshot = service.snapshot();
      (snapshot.patient as PatientDetails).firstName = 'Mutated';

      expect(service.getDraft().patient?.firstName).toBe('Jane');
      expect(snapShotAgain(service).firstName).toBe('Jane');
    });
  });
});

/** Read the stored first name without letting the test touch the live draft. */
function snapShotAgain(service: BookingStateService): PatientDetails {
  return service.snapshot().patient as PatientDetails;
}

const GUEST = {
  firstName: 'Jane',
  lastName: 'Doe',
  email: 'jane.doe@example.com',
  country: 'Switzerland',
  city: 'Geneva',
  phoneNumber: '+41791234567',
  communicationMethod: 'whatsapp' as const,
};

describe('BookingStateService — guest details', () => {
  let service: BookingStateService;

  beforeEach(() => {
    sessionStorage.clear();
    service = new BookingStateService();
  });

  afterEach(() => {
    sessionStorage.clear();
  });

  it('saves and restores the guest half', () => {
    service.saveGuest({ ...GUEST });

    expect(service.getDraft().guest).toEqual(GUEST);
    expect(new BookingStateService().getDraft().guest).toEqual(GUEST);
  });

  it('keeps the appointment and patient halves when the guest half is saved', () => {
    service.saveAppointment({ doctorId: 42, reasonId: 1, date: '2026-10-15', startTime: '10:00:00' });
    service.savePatient({ firstName: 'Jane', lastName: 'Doe', email: 'jane@example.com' });

    service.saveGuest({ ...GUEST });

    const draft = service.getDraft();
    expect(draft.appointment?.doctorId).toBe(42);
    expect(draft.patient?.firstName).toBe('Jane');
    expect(draft.guest?.phoneNumber).toBe('+41791234567');
  });

  it('clears the guest half along with the rest of the draft', () => {
    service.saveGuest({ ...GUEST });

    service.clear();

    expect(service.getDraft().guest).toEqual({});
    expect(new BookingStateService().isEmpty()).toBe(true);
  });

  it('drops an unknown contact method rather than passing a bad value through', () => {
    sessionStorage.setItem(
      BOOKING_DRAFT_KEY,
      JSON.stringify({
        version: 'v1',
        guest: { ...GUEST, communicationMethod: 'carrier_pigeon' },
      }),
    );

    const restored = new BookingStateService();

    expect(restored.getDraft().guest?.communicationMethod).toBeUndefined();
  });

  it('keeps the supported contact methods', () => {
    (['email', 'sms', 'whatsapp'] as const).forEach((method) => {
      sessionStorage.clear();
      service.saveGuest({ ...GUEST, communicationMethod: method });
      expect(new BookingStateService().getDraft().guest?.communicationMethod).toBe(method);
    });
  });

  it('treats a draft holding only guest details as non-empty', () => {
    service.saveGuest({ ...GUEST });

    expect(service.isEmpty()).toBe(false);
  });
});
