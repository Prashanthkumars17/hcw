import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { ActivatedRoute } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { of, Subject, throwError } from 'rxjs';

import { DoctorProfile } from './doctor-profile';
import { ApiService } from '../../core/services/api.service';

describe('DoctorProfile', () => {
  let component: DoctorProfile;
  let fixture: ComponentFixture<DoctorProfile>;
  let apiService: jasmine.SpyObj<ApiService>;
  let routeParams: { id: string | null };

  const practitioner = {
    pk: 42,
    first_name: 'Sarah',
    last_name: 'Chen',
    email: 'sarah.chen@example.com',
    mobile_phone_number: '+250 788 123 456',
    picture: null,
    job_title: 'Cardiologist',
    specialities: [
      { id: 1, name: 'Cardiology', icon: 'favorite' },
      { id: 5, name: 'Internal Medicine', icon: 'medical_services' },
    ],
    main_organisation: {
      id: 7,
      name: 'WaruWenjo Heart Centre',
      logo_color: null,
      logo_white: null,
      favicon: null,
      primary_color_patient: null,
      primary_color_practitioner: null,
      location: null,
      street: 'KN 4 Ave',
      city: 'Kigali',
      postal_code: '1234',
      country: 'Rwanda',
      phone: '+250 788 000 000',
      login_text_patient: null,
      login_text_practitioner: null,
      footer: null,
      default_term: null,
    },
    location: null,
    street: null,
    city: null,
    postal_code: null,
    country: null,
    public_custom_fields: [
      { field: 1, field_name: 'Languages', field_type: 'text', value: 'English, Kinyarwanda', options: null },
      { field: 2, field_name: 'Experience', field_type: 'text', value: '12 years', options: null },
      { field: 3, field_name: 'Biography', field_type: 'textarea', value: null, options: null },
      { field: 4, field_name: 'Awards', field_type: 'text', value: '', options: null },
    ],
  };

  const activatedRouteMock = {
    snapshot: {
      paramMap: {
        get: (key: string) => (key === 'id' ? routeParams.id : null),
      },
    },
  };

  const createComponent = (): ComponentFixture<DoctorProfile> => {
    const newFixture = TestBed.createComponent(DoctorProfile);
    newFixture.detectChanges();
    return newFixture;
  };

  beforeEach(async () => {
    apiService = jasmine.createSpyObj<ApiService>('ApiService', [
      'getConfig',
      'getSpecialities',
      'getSpecialityDoctors',
      'getPractitionerPublic',
      'getReasonSlots',
    ]);
    apiService.getPractitionerPublic.and.returnValue(of(practitioner));

    routeParams = { id: '42' };

    await TestBed.configureTestingModule({
      imports: [DoctorProfile, RouterTestingModule],
      providers: [
        provideHttpClient(),
        { provide: ApiService, useValue: apiService },
        { provide: ActivatedRoute, useValue: activatedRouteMock },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(DoctorProfile);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  describe('practitioner loading', () => {
    it('reads the doctor ID from the route and calls getPractitionerPublic with it', () => {
      expect(apiService.getPractitionerPublic).toHaveBeenCalledTimes(1);
      expect(apiService.getPractitionerPublic).toHaveBeenCalledWith(42);
    });

    it('stores the practitioner, reaches the success state and renders the profile', () => {
      expect(component.state).toBe('success');
      expect(component.practitioner).toEqual(practitioner);
      expect(component.fullName).toBe('Sarah Chen');
      const text = fixture.nativeElement.textContent;
      expect(text).toContain('Sarah Chen');
      expect(text).toContain('Cardiologist');
    });

    it('shows the loading skeleton while the practitioner is being fetched', () => {
      const practitioner$ = new Subject<any>();
      apiService.getPractitionerPublic.and.returnValue(practitioner$.asObservable());

      const loadingFixture = createComponent();
      const loadingComponent = loadingFixture.componentInstance;

      expect(loadingComponent.state).toBe('loading');
      expect(loadingFixture.nativeElement.querySelector('.animate-pulse')).toBeTruthy();

      practitioner$.next(practitioner);
      loadingFixture.detectChanges();
      expect(loadingComponent.state).toBe('success');
    });
  });

  describe('error handling', () => {
    it('sets the error state and message when practitioner loading fails', () => {
      apiService.getPractitionerPublic.and.returnValue(throwError(() => new Error('API error')));

      const errorFixture = createComponent();
      const errorComponent = errorFixture.componentInstance;

      expect(errorComponent.state).toBe('error');
      expect(errorComponent.errorMessage).toBe(
        'Unable to load specialist profile. Please check your connection and try again.',
      );
      expect(errorFixture.nativeElement.textContent).toContain('Unable to load specialist');
    });

    it('shows a back to specialists link on error', () => {
      apiService.getPractitionerPublic.and.returnValue(throwError(() => new Error('API error')));

      const errorFixture = createComponent();

      const anchors = errorFixture.nativeElement.querySelectorAll('a') as NodeListOf<Element>;
      const hrefs = Array.from(anchors).map((anchor) => anchor.getAttribute('href'));

      expect(hrefs).toEqual(['/doctors']);
    });

    it('shows the not-found error when the response has no practitioner pk', () => {
      apiService.getPractitionerPublic.and.returnValue(of({}));

      const emptyFixture = createComponent();
      const emptyComponent = emptyFixture.componentInstance;

      expect(emptyComponent.state).toBe('error');
      expect(emptyComponent.errorMessage).toBe('Specialist not found.');
    });
  });

  describe('invalid route ID', () => {
    it('shows the invalid ID error and skips the API call when the route ID is missing', () => {
      apiService.getPractitionerPublic.calls.reset();
      routeParams.id = null;

      const invalidFixture = createComponent();
      const invalidComponent = invalidFixture.componentInstance;

      expect(invalidComponent.state).toBe('error');
      expect(invalidComponent.errorMessage).toBe('Invalid specialist ID.');
      expect(apiService.getPractitionerPublic).not.toHaveBeenCalled();
    });

    it('shows the invalid ID error when the route ID is not numeric', () => {
      apiService.getPractitionerPublic.calls.reset();
      routeParams.id = 'not-a-number';

      const invalidFixture = createComponent();
      const invalidComponent = invalidFixture.componentInstance;

      expect(invalidComponent.state).toBe('error');
      expect(invalidComponent.errorMessage).toBe('Invalid specialist ID.');
      expect(apiService.getPractitionerPublic).not.toHaveBeenCalled();
    });

    it('shows the invalid ID error when the route ID is zero or negative', () => {
      apiService.getPractitionerPublic.calls.reset();

      routeParams.id = '0';
      const zeroFixture = createComponent();
      expect(zeroFixture.componentInstance.state).toBe('error');
      expect(zeroFixture.componentInstance.errorMessage).toBe('Invalid specialist ID.');

      routeParams.id = '-1';
      const negativeFixture = createComponent();
      expect(negativeFixture.componentInstance.state).toBe('error');
      expect(negativeFixture.componentInstance.errorMessage).toBe('Invalid specialist ID.');

      expect(apiService.getPractitionerPublic).not.toHaveBeenCalled();
    });
  });

  describe('profile picture', () => {
    it('renders the practitioner picture when present', () => {
      const withPicture = { ...practitioner, picture: '/upload/waruwenjo/users/sarah-chen.jpg' };
      apiService.getPractitionerPublic.and.returnValue(of(withPicture));

      const pictureFixture = createComponent();

      const img = pictureFixture.nativeElement.querySelector('img');
      expect(img).toBeTruthy();
      expect(img.getAttribute('src')).toBe('/upload/waruwenjo/users/sarah-chen.jpg');
    });

    it('falls back to initials when the practitioner has no picture', () => {
      expect(component.practitioner?.picture).toBeNull();
      expect(fixture.nativeElement.querySelector('img')).toBeNull();
      expect(fixture.nativeElement.textContent).toContain('SC');
    });
  });

  describe('specialities', () => {
    it('renders the practitioner specialities', () => {
      expect(component.specialitiesList).toEqual(practitioner.specialities);
      const text = fixture.nativeElement.textContent;
      expect(text).toContain('Cardiology');
      expect(text).toContain('Internal Medicine');
    });
  });

  describe('organisation and location', () => {
    it('renders the organisation name, address and phone', () => {
      expect(component.organisationName).toBe('WaruWenjo Heart Centre');
      expect(component.addressLines).toEqual(['KN 4 Ave', 'Kigali 1234', 'Rwanda']);
      expect(component.organisationPhone).toBe('+250 788 000 000');
      const text = fixture.nativeElement.textContent;
      expect(text).toContain('WaruWenjo Heart Centre');
      expect(text).toContain('KN 4 Ave');
      expect(text).toContain('Kigali 1234');
      expect(text).toContain('Rwanda');
      expect(text).toContain('+250 788 000 000');
    });
  });

  describe('public custom fields', () => {
    it('displays public custom field names and values and hides empty values', () => {
      expect(component.publicCustomFieldEntries).toEqual([
        { field: 1, field_name: 'Languages', field_type: 'text', value: 'English, Kinyarwanda', options: null },
        { field: 2, field_name: 'Experience', field_type: 'text', value: '12 years', options: null },
      ]);
      const text = fixture.nativeElement.textContent;
      expect(text).toContain('Additional Information');
      expect(text).toContain('Languages');
      expect(text).toContain('English, Kinyarwanda');
      expect(text).toContain('Experience');
      expect(text).toContain('12 years');
      expect(text).not.toContain('Biography');
      expect(text).not.toContain('Awards');
    });

    it('hides the additional information section when there are no usable public custom fields', () => {
      const noCustomFields = { ...practitioner, public_custom_fields: [] };
      apiService.getPractitionerPublic.and.returnValue(of(noCustomFields));

      const emptyFieldsFixture = createComponent();

      expect(emptyFieldsFixture.componentInstance.publicCustomFieldEntries).toEqual([]);
      expect(emptyFieldsFixture.nativeElement.textContent).not.toContain('Additional Information');
    });

    it('handles a null public_custom_fields response', () => {
      const nullCustomFields = { ...practitioner, public_custom_fields: null };
      apiService.getPractitionerPublic.and.returnValue(of(nullCustomFields));

      const nullFieldsFixture = createComponent();

      expect(nullFieldsFixture.componentInstance.publicCustomFieldEntries).toEqual([]);
      expect(nullFieldsFixture.nativeElement.textContent).not.toContain('Additional Information');
    });
  });

  describe('book consultation CTA', () => {
    it('builds the booking query with the real practitioner ID only', () => {
      expect(component.bookingQueryParams).toEqual({ doctorId: 42 });
    });

    it('links the Book Consultation CTA to /booking with the practitioner ID', () => {
      expect(component.primaryActionLabel).toBe('Book Consultation');
      expect(fixture.nativeElement.textContent).toContain('Book Consultation');

      const anchors = fixture.nativeElement.querySelectorAll('a') as NodeListOf<Element>;
      const hrefs = Array.from(anchors).map((anchor) => anchor.getAttribute('href'));

      expect(hrefs).toEqual(['/booking?doctorId=42']);
    });
  });

  describe('display helpers', () => {
    it('builds the full name with a specialist fallback', () => {
      expect(component.fullName).toBe('Sarah Chen');

      const unnamed = { ...practitioner, first_name: null, last_name: null };
      apiService.getPractitionerPublic.and.returnValue(of(unnamed));

      const unnamedFixture = createComponent();
      expect(unnamedFixture.componentInstance.fullName).toBe('Specialist');
    });

    it('builds initials from the practitioner name', () => {
      expect(component.initials).toBe('SC');

      const singleName = { ...practitioner, first_name: 'Madonna', last_name: null };
      apiService.getPractitionerPublic.and.returnValue(of(singleName));

      const singleNameFixture = createComponent();
      expect(singleNameFixture.componentInstance.initials).toBe('M');
    });

    it('falls back to the practitioner address when organisation address fields are missing', () => {
      const noOrg = {
        ...practitioner,
        main_organisation: null,
        street: 'KG 7 St',
        city: 'Kigali',
        postal_code: null,
        country: 'Rwanda',
      };
      apiService.getPractitionerPublic.and.returnValue(of(noOrg));

      const noOrgFixture = createComponent();
      const noOrgComponent = noOrgFixture.componentInstance;

      expect(noOrgComponent.organisationName).toBeNull();
      expect(noOrgComponent.organisationPhone).toBeNull();
      expect(noOrgComponent.addressLines).toEqual(['KG 7 St', 'Kigali', 'Rwanda']);
    });
  });
});
