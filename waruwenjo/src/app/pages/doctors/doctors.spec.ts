import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideRouter, Router } from '@angular/router';
import { of, throwError } from 'rxjs';

import { Doctors } from './doctors';
import { ApiService } from '../../core/services/api.service';

type Field = { field_name: string; value: string | null };
const field = (field_name: string, value: string | null): Field => ({ field_name, value });

interface Make {
  pk: number;
  spec?: { id: number; name: string };
  first?: string;
  country?: string;
  picture?: string | null;
  fields?: Field[];
}

const CARDIO = { id: 1, name: 'Cardiology' };
const DERM = { id: 2, name: 'Dermatology' };
const NEURO = { id: 3, name: 'Neurology' };
const SPECIALITIES = [CARDIO, DERM, NEURO];

/** A doctor as the public API returns it. */
function apiDoctor(m: Make) {
  return {
    pk: m.pk,
    first_name: m.first ?? 'Doc' + m.pk,
    last_name: 'Tester',
    picture: m.picture ?? null,
    job_title: 'Specialist',
    specialities: [m.spec ?? CARDIO],
    main_organisation: { name: 'Org ' + m.pk, city: 'Zurich', country: 'Switzerland' },
    city: 'Zurich',
    country: m.country ?? 'Switzerland',
    public_custom_fields: m.fields ?? [],
  };
}

/** A profile with everything filled in, so it counts as a "complete" one. */
const fullFields = (years: number, gender = 'Female') => [
  field('Years of experience', String(years)),
  field('Education', 'MD'),
  field('Languages spoken', 'English'),
  field('Areas of expertise', 'Migraine'),
  field('Gender', gender),
];

describe('Doctors', () => {
  function create(lists: Record<number, ReturnType<typeof apiDoctor>[]>, specialities = SPECIALITIES) {
    const api = jasmine.createSpyObj<ApiService>('ApiService', ['getSpecialities', 'getSpecialityDoctors']);
    api.getSpecialities.and.returnValue(of(specialities) as never);
    api.getSpecialityDoctors.and.callFake(((id: number) => of(lists[id] ?? [])) as never);
    TestBed.configureTestingModule({
      imports: [Doctors],
      providers: [provideHttpClient(), provideRouter([]), { provide: ApiService, useValue: api }],
    });
    const fixture = TestBed.createComponent(Doctors);
    fixture.detectChanges();
    return { fixture, component: fixture.componentInstance, api };
  }

  describe('loading the directory', () => {
    it('lists every doctor once, merging the specialities of a doctor found in several lists', () => {
      const { component } = create({
        1: [apiDoctor({ pk: 1 })],
        2: [apiDoctor({ pk: 1, spec: DERM }), apiDoctor({ pk: 2, spec: DERM })],
      });
      expect(component.state()).toBe('ready');
      expect(component.docs().length).toBe(2);
      expect(component.docs().find((d) => d.pk === 1)!.specs).toEqual(['Cardiology', 'Dermatology']);
    });

    it('shows the error state when every request fails', () => {
      const api = jasmine.createSpyObj<ApiService>('ApiService', ['getSpecialities', 'getSpecialityDoctors']);
      api.getSpecialities.and.returnValue(of(SPECIALITIES) as never);
      api.getSpecialityDoctors.and.returnValue(throwError(() => new Error('offline')) as never);
      TestBed.configureTestingModule({
        imports: [Doctors],
        providers: [provideHttpClient(), provideRouter([]), { provide: ApiService, useValue: api }],
      });
      const fixture = TestBed.createComponent(Doctors);
      fixture.detectChanges();
      expect(fixture.componentInstance.state()).toBe('error');
    });

    it('is ready with an empty list when there are no specialities', () => {
      const { component } = create({}, []);
      expect(component.state()).toBe('ready');
      expect(component.docs()).toEqual([]);
    });
  });

  describe('profile data comes only from the doctor profile', () => {
    // Each call builds a fresh component, so the test module is reset first.
    const one = (fields: Field[]) => {
      TestBed.resetTestingModule();
      return create({ 1: [apiDoctor({ pk: 1, fields })] }).component.docs()[0];
    };

    it('leaves everything empty when the profile has no custom fields (nothing is invented)', () => {
      const d = one([]);
      expect(d.years).toBeNull();
      expect(d.quals).toBeNull();
      expect(d.langs).toEqual([]);
      expect(d.expertise).toEqual([]);
      expect(d.gender).toBeNull();
      expect(d.topRank).toBeNull();
    });

    it('reads years of experience as a number and ignores text', () => {
      expect(one([field('Years of experience', '12')]).years).toBe(12);
      expect(one([field('Years of experience', 'abc')]).years).toBeNull();
    });

    it('reads education as qualifications and ignores blank values', () => {
      expect(one([field('Education', 'MBBS, MD')]).quals).toBe('MBBS, MD');
      expect(one([field('Education', '   ')]).quals).toBeNull();
    });

    it('splits languages on commas, semicolons and slashes', () => {
      expect(one([field('Languages spoken', 'English, Hindi; French / German')]).langs).toEqual([
        'English',
        'Hindi',
        'French',
        'German',
      ]);
    });

    it('splits expertise into unique tags', () => {
      expect(one([field('Areas of expertise', 'Migraine, Epilepsy, Migraine')]).expertise).toEqual([
        'Migraine',
        'Epilepsy',
      ]);
    });

    it('accepts only Female, Male or Other as gender, in any letter case', () => {
      expect(one([field('Gender', 'female')]).gender).toBe('Female');
      expect(one([field('Gender', 'MALE')]).gender).toBe('Male');
      expect(one([field('Gender', 'Other')]).gender).toBe('Other');
      expect(one([field('Gender', 'unknown value')]).gender).toBeNull();
      expect(one([field('Gender identity', 'Female')]).gender).toBeNull();
    });

    it('reads the admin-set Top doctor rank', () => {
      expect(one([field('Top doctor rank', '3')]).topRank).toBe(3);
      expect(one([field('Top doctor rank', 'first')]).topRank).toBeNull();
    });
  });

  describe('filters', () => {
    const people = () => ({
      1: [
        apiDoctor({ pk: 1, fields: [field('Gender', 'Female'), field('Years of experience', '5'), field('Languages spoken', 'English')] }),
        apiDoctor({ pk: 2, country: 'India', fields: [field('Gender', 'Male'), field('Years of experience', '15'), field('Languages spoken', 'Hindi, English')] }),
      ],
      2: [apiDoctor({ pk: 3, spec: DERM, country: 'India', fields: [field('Gender', 'Female'), field('Years of experience', '20'), field('Languages spoken', 'Hindi')] }), apiDoctor({ pk: 4, spec: DERM })],
    });
    const pks = (c: Doctors) => c.filtered().map((d) => d.pk).sort();

    it('starts with every doctor', () => {
      expect(pks(create(people()).component)).toEqual([1, 2, 3, 4]);
    });

    it('filters by gender, and doctors with no gender are left out', () => {
      const { component } = create(people());
      component.toggleFacet('gender', 'Female');
      expect(pks(component)).toEqual([1, 3]);
    });

    it('filters by country', () => {
      const { component } = create(people());
      component.toggleFacet('country', 'India');
      expect(pks(component)).toEqual([2, 3]);
    });

    it('filters by language', () => {
      const { component } = create(people());
      component.toggleFacet('lang', 'Hindi');
      expect(pks(component)).toEqual([2, 3]);
    });

    it('filters by minimum years of experience and leaves out doctors with none listed', () => {
      const { component } = create(people());
      component.setExp(10);
      expect(pks(component)).toEqual([2, 3]);
      component.setExp(20);
      expect(pks(component)).toEqual([3]);
    });

    it('combines filters (all must match)', () => {
      const { component } = create(people());
      component.toggleFacet('gender', 'Female');
      component.toggleFacet('country', 'India');
      expect(pks(component)).toEqual([3]);
    });

    it('counts each option against the other active filters', () => {
      const { component } = create(people());
      component.toggleFacet('country', 'India');
      expect(component.facetCount('gender', 'Female')).toBe(1);
      expect(component.facetCount('gender', 'Male')).toBe(1);
    });

    it('lists applied filters as chips and clears them all', () => {
      const { component } = create(people());
      component.toggleFacet('gender', 'Female');
      component.setExp(10);
      expect(component.chips().map((c) => c.l + ':' + c.v)).toEqual(['Gender:Female', 'Experience:10+ years']);
      component.clearAll();
      expect(component.chips()).toEqual([]);
      expect(pks(component)).toEqual([1, 2, 3, 4]);
    });

    it('searches by medical condition using the expertise tags', () => {
      const { component } = create({
        1: [
          apiDoctor({ pk: 1, fields: [field('Areas of expertise', 'Migraine, Epilepsy')] }),
          apiDoctor({ pk: 2, fields: [field('Areas of expertise', 'Heart failure')] }),
        ],
      });
      component.q.update((q) => ({ ...q, cond: 'migraine' }));
      expect(pks(component)).toEqual([1]);
    });

    it('searches by doctor name', () => {
      const { component } = create({ 1: [apiDoctor({ pk: 1, first: 'Sarah' }), apiDoctor({ pk: 2, first: 'James' })] });
      component.q.update((q) => ({ ...q, name: 'sarah' }));
      expect(pks(component)).toEqual([1]);
    });

    it('sorts by experience (most first) and by name', () => {
      const { component } = create({
        1: [
          apiDoctor({ pk: 1, first: 'Zed', fields: [field('Years of experience', '5')] }),
          apiDoctor({ pk: 2, first: 'Amy', fields: [field('Years of experience', '25')] }),
        ],
      });
      component.sort.set('exp');
      expect(component.filtered().map((d) => d.pk)).toEqual([2, 1]);
      component.sort.set('name');
      expect(component.filtered().map((d) => d.pk)).toEqual([2, 1]); // Amy before Zed
    });

    it('offers no Area of expertise or Hospital filter, only the agreed ones', () => {
      const { fixture } = create(people());
      fixture.detectChanges();
      const titles = Array.from(fixture.nativeElement.querySelectorAll('.fset summary > span:first-child')).map((e) =>
        (e as HTMLElement).textContent!.trim(),
      );
      expect(titles).toContain('Gender');
      expect(titles).toContain('Country');
      expect(titles).not.toContain('Area of expertise');
      expect(titles).not.toContain('Hospital or clinic');
    });
  });

  describe('top doctors', () => {
    const many = (n: number, spec = CARDIO, start = 1) =>
      Array.from({ length: n }, (_, i) => apiDoctor({ pk: start + i, spec, fields: fullFields(5 + i) }));

    it('shows at most 10 doctors', () => {
      const { component } = create({ 1: many(15) });
      expect(component.topDocs().length).toBe(10);
    });

    it('is empty when there are no doctors', () => {
      expect(create({}).component.topDocs()).toEqual([]);
    });

    it('puts admin-ranked doctors first, in rank order', () => {
      const lists = {
        1: [
          ...many(12),
          apiDoctor({ pk: 101, fields: [field('Top doctor rank', '2')] }),
          apiDoctor({ pk: 102, fields: [field('Top doctor rank', '1')] }),
          apiDoctor({ pk: 103, fields: [field('Top doctor rank', '3')] }),
        ],
      };
      const { component } = create(lists);
      expect(component.topDocs().slice(0, 3).map((d) => d.pk)).toEqual([102, 101, 103]);
    });

    it('gives the same list every time, whatever order the doctors arrive in', () => {
      const { component } = create({ 1: many(8), 2: many(8, DERM, 20), 3: many(8, NEURO, 40) });
      const before = component.topDocs().map((d) => d.pk);
      component.docs.set([...component.docs()].reverse());
      expect(component.topDocs().map((d) => d.pk)).toEqual(before);
    });

    it('does not change when filters are applied to the list below it', () => {
      const { component } = create({ 1: many(8), 2: many(8, DERM, 20) });
      const before = component.topDocs().map((d) => d.pk);
      component.toggleFacet('gender', 'Male');
      expect(component.filtered().length).toBe(0);
      expect(component.topDocs().map((d) => d.pk)).toEqual(before);
    });

    it('keeps the strip varied: at most 3 per speciality while other specialities can fill the row', () => {
      const { component } = create({ 1: many(12), 2: many(3, DERM, 30), 3: many(3, NEURO, 40) });
      const count = (name: string) => component.topDocs().filter((d) => d.spec === name).length;
      expect(count('Dermatology')).toBe(3);
      expect(count('Neurology')).toBe(3);
      expect(count('Cardiology')).toBeLessThanOrEqual(4); // 3 by the cap, +1 to complete the row
    });

    it('fills the row even when only one speciality exists', () => {
      expect(create({ 1: many(12) }).component.topDocs().length).toBe(10);
    });

    it('prefers profiles with more details filled in', () => {
      const { component } = create({ 1: [...many(10), apiDoctor({ pk: 99 })] });
      expect(component.topDocs().map((d) => d.pk)).not.toContain(99);
    });
  });

  describe('photos', () => {
    it('gives doctors without a photo a stock portrait of the same gender, and never one to a real photo', () => {
      const { component } = create({
        1: [
          apiDoctor({ pk: 1, fields: [field('Gender', 'Female')] }),
          apiDoctor({ pk: 2, fields: [field('Gender', 'Male')] }),
          apiDoctor({ pk: 3, picture: '/upload/real.jpg', fields: [field('Gender', 'Male')] }),
          apiDoctor({ pk: 4 }),
        ],
      });
      const byPk = (pk: number) => component.docs().find((d) => d.pk === pk)!;
      expect(byPk(1).stock).toMatch(/images\/home\/doctors\/(doctor-(4|8|9|12)|portrait-f-0[1-7])\.webp$/);
      expect(byPk(2).stock).toMatch(/images\/home\/doctors\/(doctor-(1|2|3|5|6|7|10|11)|portrait-m-0[1-6])\.webp$/);
      expect(byPk(3).stock).toBeNull();
      expect(byPk(4).stock).toBeNull(); // gender unknown: initials, never a guessed photo
    });
  });

  describe('booking', () => {
    it('hands over to the existing booking flow with the chosen doctor', () => {
      const { component } = create({ 1: [apiDoctor({ pk: 42 })] });
      const router = TestBed.inject(Router);
      const navigate = spyOn(router, 'navigate').and.resolveTo(true);
      component.request(component.docs()[0]);
      expect(navigate).toHaveBeenCalledWith(['/booking'], { queryParams: { doctorId: 42 } });
    });
  });
});
