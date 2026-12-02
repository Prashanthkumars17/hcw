import { Injectable } from '@angular/core';
import { Observable, BehaviorSubject } from 'rxjs';

import {
  AppointmentInfo,
  BookingDraft,
  GuestDetails,
  PatientDetails,
  RequiredAppointmentField,
  RequiredPatientField,
} from '../models/booking.model';

/** Storage key, namespaced for WaruWenJo and versioned for schema evolution. */
export const BOOKING_DRAFT_KEY = 'waruwenjo.bookingDraft.v1';

/**
 * The only schema version this build understands. A stored draft carrying any
 * other version is discarded rather than partially read, so a half-covered
 * older format can never look like a complete booking.
 */
const SUPPORTED_VERSION = 'v1';

/** Persisted envelope, so the version travels with the data. */
interface StoredDraft {
  version: string;
  appointment?: AppointmentInfo;
  patient?: PatientDetails;
  guest?: GuestDetails;
}

/** Labels used by `missingFields()`, matching the ones the pages already show. */
const APPOINTMENT_LABELS: Record<RequiredAppointmentField, string> = {
  doctorId: 'Doctor',
  date: 'Date',
  startTime: 'Time',
  endTime: 'Time',
  reasonId: 'Reason',
};

const PATIENT_LABELS: Record<RequiredPatientField, string> = {
  firstName: 'First name',
  lastName: 'Last name',
  email: 'Email',
  phone: 'Phone',
};

/** Ordered lists, so a missing-field report reads in the same order every time. */
const APPOINTMENT_REQUIRED: RequiredAppointmentField[] = [
  'doctorId',
  'date',
  'startTime',
  'endTime',
  'reasonId',
];

const PATIENT_REQUIRED: RequiredPatientField[] = [
  'firstName',
  'lastName',
  'email',
  'phone',
];

function isBlank(value: unknown): boolean {
  return (
    value === undefined ||
    value === null ||
    (typeof value === 'string' && value.trim().length === 0)
  );
}

/** A field is missing when it is absent, null, or whitespace. Zero is valid. */
function isMissing(
  section: Record<string, unknown> | AppointmentInfo | PatientDetails,
  field: string,
  labels: Record<string, string>,
): boolean {
  if (!(field in labels)) {
    return false;
  }

  const value = (section as Record<string, unknown>)[field];
  return isBlank(value);
}

/**
 * Both sections are always present, in memory and in storage.
 *
 * Without this the shape of an empty draft would depend on how it got there:
 * `{}` from the constructor or `clear()`, but `{appointment: {}, patient: {}}`
 * from `patch()`. Normalising means a consumer can always read
 * `draft.appointment` as an object instead of testing for `undefined`.
 */
function createEmptyDraft(): BookingDraft {
  return { appointment: {}, patient: {}, guest: {} };
}

/**
 * SessionStorage is unavailable in some contexts (private mode, embedded
 * webviews) even though the object exists, so reads and writes are guarded
 * everywhere. The in-memory copy is what keeps the service usable in that case.
 */
@Injectable({
  providedIn: 'root',
})
export class BookingStateService {
  private readonly storage: Storage;

  private readonly draft = new BehaviorSubject<BookingDraft>(createEmptyDraft());

  /** Current draft, replayed to every new subscriber. */
  readonly draft$: Observable<BookingDraft> = this.draft.asObservable();

  constructor() {
    this.storage = BookingStateService.resolveStorage();
    this.restore();
  }

  private static resolveStorage(): Storage {
    try {
      const candidate = globalThis.sessionStorage;
      const probeKey = 'waruwenjo.storage.probe';
      candidate.setItem(probeKey, '1');
      candidate.removeItem(probeKey);
      return candidate;
    } catch {
      return BookingStateService.createMemoryStorage();
    }
  }

  /** In-memory stand-in used only when sessionStorage is unusable. */
  private static createMemoryStorage(): Storage {
    const values = new Map<string, string>();
    return {
      get length() {
        return values.size;
      },
      clear: () => values.clear(),
      getItem: (key: string) => (values.has(key) ? (values.get(key) as string) : null),
      key: (index: number) => Array.from(values.keys())[index] ?? null,
      removeItem: (key: string) => values.delete(key),
      setItem: (key: string, value: string) => {
        values.set(key, String(value));
      },
    };
  }

  /** Current draft, without subscribing to the observable. */
  getDraft(): BookingDraft {
    return this.draft.value;
  }

  /** Deep-enough snapshot, so a caller cannot mutate the stored draft. */
  snapshot(): BookingDraft {
    const current = this.draft.value;
    return {
      appointment: { ...(current.appointment ?? {}) },
      patient: { ...(current.patient ?? {}) },
      guest: { ...(current.guest ?? {}) },
    };
  }

  /** True when the draft holds neither appointment nor patient information. */
  isEmpty(): boolean {
    const current = this.draft.value;
    return (
      Object.keys(current.appointment ?? {}).length === 0 &&
      Object.keys(current.patient ?? {}).length === 0 &&
      Object.keys(current.guest ?? {}).length === 0
    );
  }

  /**
   * Replace the appointment half. Only the fields that are actually provided are
   * taken; a field the calendar never supplies (duration, user_id) stays absent
   * instead of being defaulted to a value the backend did not send.
   */
  saveAppointment(appointment: AppointmentInfo): void {
    this.patch({ appointment });
  }

  /** Replace the patient half. Blank values are dropped rather than stored. */
  savePatient(patient: PatientDetails): void {
    this.patch({ patient });
  }

  /** Replace the guest half, used when the patient books without an account. */
  saveGuest(guest: GuestDetails): void {
    this.patch({ guest });
  }

  /**
   * Merge the given fields into the draft, leaving everything else untouched.
   *
   * A `null` value clears that field, which is how a caller removes something
   * that is no longer relevant. A blank string never reaches storage, so a
   * draft can never end up holding whitespace instead of a real name.
   */
  patch(
    changes: { appointment?: AppointmentInfo; patient?: PatientDetails; guest?: GuestDetails },
  ): void {
    const merged: BookingDraft = {
      appointment: { ...(this.draft.value.appointment ?? {}) },
      patient: { ...(this.draft.value.patient ?? {}) },
      guest: { ...(this.draft.value.guest ?? {}) },
    };

    this.mergeSection(merged, 'appointment', changes.appointment);
    this.mergeSection(merged, 'patient', changes.patient);
    this.mergeSection(merged, 'guest', changes.guest);

    this.commit(merged);
  }

  /** Forget the draft entirely. */
  clear(): void {
    this.commit(createEmptyDraft());
  }

  /** Appointment fields without which the flow cannot continue. */
  missingAppointmentFields(): RequiredAppointmentField[] {
    const appointment = this.draft.value.appointment ?? {};

    return APPOINTMENT_REQUIRED.filter((field) => isMissing(appointment, field, APPOINTMENT_LABELS));
  }

  /** Patient fields without which the flow cannot continue. */
  missingPatientFields(): RequiredPatientField[] {
    const patient = this.draft.value.patient ?? {};

    return PATIENT_REQUIRED.filter((field) => isMissing(patient, field, PATIENT_LABELS));
  }

  /**
   * Human-readable labels for every missing field, in a stable order.
   *
   * This is a report, never a repair: nothing here fills a gap, so a caller that
   * gets an empty list knows the draft is genuinely complete.
   */
  missingFields(): string[] {
    const appointment = this.draft.value.appointment ?? {};
    const patient = this.draft.value.patient ?? {};

    return [
      ...APPOINTMENT_REQUIRED.filter((field) => isMissing(appointment, field, APPOINTMENT_LABELS)).map(
        (field) => APPOINTMENT_LABELS[field],
      ),
      ...PATIENT_REQUIRED.filter((field) => isMissing(patient, field, PATIENT_LABELS)).map(
        (field) => PATIENT_LABELS[field],
      ),
    ];
  }

  /** True when every required appointment and patient field is present. */
  isComplete(): boolean {
    return this.missingFields().length === 0;
  }

  /**
   * Re-read the stored draft, discarding anything unreadable.
   *
   * Called from the constructor so a page reload restores the draft. A corrupt
   * payload, an unknown schema version, or a total write failure all resolve to
   * an empty draft: the flow then asks the patient to start again, which is the
   * only safe outcome when the previous selection cannot be trusted.
   */
  private restore(): void {
    let raw: string | null = null;

    try {
      raw = this.storage.getItem(BOOKING_DRAFT_KEY);
    } catch {
      raw = null;
    }

    if (raw === null) {
      return;
    }

    this.commit(this.parse(raw), { persist: false });
  }

  /**
   * Turn stored text into a draft, or an empty draft.
   *
   * Defensive on purpose: the value may be malformed JSON, may belong to a
   * schema this build does not understand, or may carry fields of the wrong
   * shape. Nothing here throws, because a bad payload must not break startup.
   */
  private parse(raw: string): BookingDraft {
    const asEmpty = createEmptyDraft();

    let parsed: unknown;

    try {
      parsed = JSON.parse(raw);
    } catch {
      return asEmpty;
    }

    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return asEmpty;
    }

    const stored = parsed as StoredDraft;

    if (stored.version !== SUPPORTED_VERSION) {
      return asEmpty;
    }

    return {
      appointment: this.sanitizeAppointment(stored.appointment),
      patient: this.sanitizePatient(stored.patient),
      guest: this.sanitizeGuest(stored.guest),
    };
  }

  private mergeSection(
    draft: BookingDraft,
    section: 'appointment' | 'patient' | 'guest',
    changes: AppointmentInfo | PatientDetails | GuestDetails | undefined,
  ): void {
    if (!changes) {
      return;
    }

    const base = { ...((draft[section] as Record<string, unknown>) ?? {}) };
    const entries = Object.entries(changes as Record<string, unknown>) as [
      string,
      unknown,
    ][];

    for (const [key, value] of entries) {
      if (value === undefined) {
        continue;
      }
      if (value === null) {
        delete base[key];
        continue;
      }
      if (typeof value === 'string') {
        const trimmed = value.trim();
        if (trimmed.length === 0) {
          delete base[key];
        } else {
          base[key] = trimmed;
        }
        continue;
      }
      base[key] = value;
    }

    (draft as Record<string, unknown>)[section] = base;
  }

  /**
   * Keep only the appointment fields this build understands, coerced to the
   * right type. Anything unexpected in stored data is dropped, so the draft can
   * never grow a field the pages do not read.
   */
  private sanitizeAppointment(appointment: unknown): AppointmentInfo {
    if (typeof appointment !== 'object' || appointment === null) {
      return {};
    }

    const raw = appointment as Record<string, unknown>;
    // Intermediate record: writing through a union of optional keys narrows the
    // target to `undefined`, so the fields are collected unchecked and cast once
    // at the end.
    const clean: Record<string, unknown> = {};

    const takeNumber = (key: string, ...names: string[]): void => {
      for (const name of names) {
        const value = raw[name];
        if (typeof value === 'number' && Number.isFinite(value)) {
          clean[key] = value;
          return;
        }
        if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
          clean[key] = Number(value.trim());
          return;
        }
      }
    };

    const takeText = (key: string, ...names: string[]): void => {
      for (const name of names) {
        const value = raw[name];
        if (typeof value === 'string' && value.trim().length > 0) {
          clean[key] = value.trim();
          return;
        }
      }
    };

    takeNumber('doctorId', 'doctorId', 'doctor_id');
    takeNumber('reasonId', 'reasonId', 'reason_id');
    takeNumber('duration', 'duration');
    takeNumber('user_id', 'user_id', 'userId');
    takeNumber('specialityId', 'specialityId', 'speciality_id');

    takeText('doctorName', 'doctorName', 'doctor_name');
    takeText('speciality', 'speciality');
    takeText('date', 'date');
    takeText('startTime', 'startTime', 'start_time');
    takeText('endTime', 'endTime', 'end_time');
    takeText('timeZone', 'timeZone', 'time_zone');

    return clean as AppointmentInfo;
  }

  /**
   * Keep only the guest fields this build understands, trimmed, so nothing a
   * later schema revision renamed can be misread as a detail the patient gave.
   */
  private sanitizeGuest(guest: unknown): GuestDetails {
    if (typeof guest !== 'object' || guest === null) {
      return {};
    }

    const raw = guest as Record<string, unknown>;
    const clean: GuestDetails = {} as GuestDetails;

    const setText = (key: keyof GuestDetails): void => {
      const value = raw[key];
      if (typeof value === 'string' && value.trim().length > 0) {
        (clean[key] as unknown) = value.trim();
      }
    };

    // Previous guest field: whatsappPhoneNumber.
    // New guest field: phoneNumber, matching the generic Phone Number label.
    (['firstName', 'lastName', 'email', 'country', 'city', 'phoneNumber'] as const).forEach(
      setText,
    );

    const method = raw['communicationMethod'];
    if (method === 'email' || method === 'sms') {
      clean.communicationMethod = method;
    } else if (method === 'whatsapp') {
      clean.communicationMethod = 'whatsapp';
    }

    return clean;
  }

  private sanitizePatient(patient: unknown): PatientDetails {
    if (typeof patient !== 'object' || patient === null) {
      return {};
    }

    const raw = patient as Record<string, unknown>;
    const clean: PatientDetails = {};

    (['firstName', 'lastName', 'email', 'phone'] as const).forEach((key) => {
      const value = raw[key];
      if (typeof value === 'string' && value.trim().length > 0) {
        clean[key] = value.trim();
      }
    });

    return clean;
  }

  /** Replace the in-memory draft and, unless told otherwise, persist it. */
  private commit(draft: BookingDraft, options: { persist?: boolean } = {}): void {
    this.draft.next(draft);

    if (options.persist === false) {
      return;
    }

    const stored: StoredDraft = {
      version: SUPPORTED_VERSION,
      appointment: draft.appointment,
      patient: draft.patient,
      guest: draft.guest,
    };

    try {
      this.storage.setItem(BOOKING_DRAFT_KEY, JSON.stringify(stored));
    } catch {
      // Storage full or blocked: the in-memory draft stays authoritative for
      // this tab, and the next restore simply finds nothing to read.
    }
  }
}
