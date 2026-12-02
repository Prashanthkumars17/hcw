import { Component, inject } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ApiService } from '../../core/services/api.service';

interface Speciality {
  id: number;
  name: string;
  icon?: string | null;
}

interface PublicCustomField {
  field: number;
  field_name: string;
  field_type?: string | null;
  value: string | null;
  options?: any;
}

interface PractitionerPublic {
  pk: number;
  first_name?: string | null;
  last_name?: string | null;
  email?: string | null;
  mobile_phone_number?: string | null;
  picture?: string | null;
  job_title?: string | null;
  specialities?: Speciality[];
  main_organisation?: {
    id?: number | null;
    name?: string | null;
    logo_color?: string | null;
    logo_white?: string | null;
    favicon?: string | null;
    primary_color_patient?: string | null;
    primary_color_practitioner?: string | null;
    location?: string | null;
    street?: string | null;
    city?: string | null;
    postal_code?: string | null;
    country?: string | null;
    phone?: string | null;
    login_text_patient?: string | null;
    login_text_practitioner?: string | null;
    footer?: string | null;
    default_term?: string | null;
  } | null;
  location?: string | null;
  street?: string | null;
  city?: string | null;
  postal_code?: string | null;
  country?: string | null;
  public_custom_fields?: PublicCustomField[] | null;
}

type LoadState = 'idle' | 'loading' | 'success' | 'error';

@Component({
  selector: 'app-doctor-profile',
  imports: [RouterLink],
  templateUrl: './doctor-profile.html',
  styleUrl: './doctor-profile.scss',
})
export class DoctorProfile {
  private readonly apiService = inject(ApiService);
  private readonly activatedRoute = inject(ActivatedRoute);
  private readonly router = inject(Router);

  state: LoadState = 'loading';
  errorMessage: string | null = null;
  practitioner: PractitionerPublic | null = null;

  ngOnInit(): void {
    const idParam = this.activatedRoute.snapshot.paramMap.get('id');
    if (!idParam) {
      this.state = 'error';
      this.errorMessage = 'Invalid specialist ID.';
      return;
    }

    const id = Number(idParam);
    if (!Number.isInteger(id) || id <= 0) {
      this.state = 'error';
      this.errorMessage = 'Invalid specialist ID.';
      return;
    }

    this.state = 'loading';
    this.apiService.getPractitionerPublic(id).subscribe({
      next: (response: any) => {
        if (!response || !response.pk) {
          this.state = 'error';
          this.errorMessage = 'Specialist not found.';
          return;
        }
        this.practitioner = response as PractitionerPublic;
        this.state = 'success';
      },
      error: () => {
        this.state = 'error';
        this.errorMessage = 'Unable to load specialist profile. Please check your connection and try again.';
      },
    });
  }

  get fullName(): string {
    if (!this.practitioner) return '';
    const parts = [this.practitioner.first_name, this.practitioner.last_name].filter(Boolean) as string[];
    return parts.join(' ') || 'Specialist';
  }

  get initials(): string {
    if (!this.practitioner) return '?';
    const name = this.fullName || 'Specialist';
    const parts = name.trim().split(/\s+/);
    if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
    return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
  }

  get specialitiesList(): Speciality[] {
    return this.practitioner?.specialities && this.practitioner.specialities.length > 0
      ? this.practitioner.specialities
      : [];
  }

  get organisationName(): string | null {
    return this.practitioner?.main_organisation?.name ?? null;
  }

  get addressLines(): string[] {
    const lines: string[] = [];
    const org = this.practitioner?.main_organisation;
    const raw = [
      org?.street ?? this.practitioner?.street,
      [org?.city ?? this.practitioner?.city, org?.postal_code ?? this.practitioner?.postal_code].filter(Boolean).join(' '),
      org?.country ?? this.practitioner?.country,
    ];
    for (const line of raw) {
      if (line && line.trim()) lines.push(line.trim());
    }
    return lines;
  }

  get organisationPhone(): string | null {
    const org = this.practitioner?.main_organisation;
    const phone = org?.phone ?? null;
    return phone && phone.trim() ? phone.trim() : null;
  }

  get publicCustomFieldEntries(): PublicCustomField[] {
    if (!this.practitioner?.public_custom_fields) return [];
    return this.practitioner.public_custom_fields.filter((field) => {
      return field.value !== null && field.value !== undefined && String(field.value).trim() !== '';
    });
  }

  get primaryActionLabel(): string {
    return 'Book Consultation';
  }

  get bookingQueryParams(): { doctorId?: number } {
    const params: { doctorId?: number } = {};

    if (this.practitioner?.pk) {
      params.doctorId = this.practitioner.pk;
    }
    return params;
  }
}
