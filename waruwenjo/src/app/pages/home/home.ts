import { afterNextRender, Component, effect, ElementRef, inject, NgZone, OnDestroy, viewChild } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { ApiService } from '../../core/services/api.service';
import { environment } from '../../../environments/environment';
import { assignPortraits, parseGender } from '../../shared/placeholder-portrait';
import { Marquee, prefersReducedMotion, pvFor, setupFamily, setupJourney, setupRoom } from './home-motion';
import { AvifPipe } from '../../shared/image-format';

interface Speciality {
  id: number;
  name: string;
  icon?: string | null;
}

interface Doctor {
  pk: number;
  first_name?: string | null;
  last_name?: string | null;
  picture?: string | null;
  job_title?: string | null;
  specialities?: Speciality[];
  main_organisation?: { name?: string | null; city?: string | null } | null;
  city?: string | null;
  country?: string | null;
  public_custom_fields?: { field_name: string; value: string | null }[] | null;
}

type LoadState = 'idle' | 'loading' | 'error';

const SPEC_ICONS: [RegExp, string][] = [
  [/cardi/i, 'cardiology'],
  [/derm|skin/i, 'dermatology'],
  [/neuro/i, 'neurology'],
  [/ortho/i, 'orthopedics'],
  [/gyn|obstet|women/i, 'pregnant_woman'],
  [/paed|pedia|child/i, 'child_care'],
  [/pulmo|respir|chest/i, 'pulmonology'],
];

// FAQ copy from the approved Home design. "note" marks a statement that still needs business confirmation.
const FAQ_ITEMS: { q: string; a: string; note?: string }[] = [
  { q: 'How can I book an appointment?', a: 'Choose a speciality, pick a doctor and select an available time, then add your details and confirm. After you confirm, you continue in the patient app.' },
  { q: 'Can I consult through video or audio?', a: 'Yes. Both video and audio consultations are supported, and you can message in real time during the session.' },
  { q: 'Can I share medical reports?', a: 'Yes. You can share documents and images during a consultation, and uploaded files are scanned with antivirus software.' },
  { q: 'Is the doctor qualified?', a: 'Each doctor’s profile lists their qualifications and experience, so you can review them before you book.', note: 'how qualifications are verified: to be confirmed' },
  { q: 'Will there be a time-zone difference?', a: 'Appointment times are shown in your own time zone, so you can see exactly when your slot starts.', note: 'wording to be confirmed' },
  { q: 'Is payment secure?', a: 'Payment is part of the booking process. Details of the payment provider and its security measures will be added once confirmed, and no security certification is claimed.', note: 'details to be confirmed' },
];

@Component({
  selector: 'app-home',
  imports: [RouterLink, AvifPipe],
  templateUrl: './home.html',
})
export class Home implements OnDestroy {
  private readonly apiService = inject(ApiService);
  private readonly router = inject(Router);

  specialities: Speciality[] = [];
  allDoctors: Doctor[] = [];
  displayedDoctors: Doctor[] = [];
  doctorsState: LoadState = 'loading';
  doctorsError = false;
  specialitiesState: LoadState = 'loading';
  specialitiesError = false;

  readonly faqItems = FAQ_ITEMS;
  openFaq: number | null = 0;
  // Interactive consultation-room preview (illustrative, no real session).
  roomTab: 'chat' | 'files' | 'people' = 'chat';
  micOff = false;
  camOff = false;
  private readonly document = inject(DOCUMENT);
  private styleLink?: HTMLLinkElement;
  canScrollPrev = false;
  canScrollNext = false;

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private revealObserver?: IntersectionObserver;
  private drag: { x: number; left: number; moved: boolean } | null = null;

  constructor() {
    afterNextRender(() => {
      this.initReveal();
      const root = this.host.nativeElement;
      this.pv = pvFor(window.innerWidth);
      this.zone.runOutsideAngular(() => {
        this.motionCleanups.push(setupJourney(root), setupFamily(root), setupRoom(root));
      });
      window.addEventListener('resize', this.onResize);
    });
    // The marquee needs the rendered track; (re)start it whenever the doctors list changes.
    effect(() => {
      const track = this.track();
      this.marquee?.destroy();
      this.marquee = undefined;
      if (track && this.looping) {
        this.zone.runOutsideAngular(() => {
          this.marquee = new Marquee(track.nativeElement, this.displayedDoctors.length, (k) =>
            this.zone.run(() => (this.dotIndex = k)),
          );
          this.marquee.paused = this.paused;
        });
      }
    });
  }

  private readonly zone = inject(NgZone);
  private readonly motionCleanups: (() => void)[] = [];
  private marquee?: Marquee;
  pv = 4;
  mid = 1;
  paused = false;
  dotIndex = 0;
  private loopCache: { src: Doctor[]; out: { d: Doctor; i: number; copy: number }[] } | null = null;

  /** Fewer doctors than fit in view cannot loop meaningfully, so they are shown once, without drift. */
  get looping(): boolean {
    return this.displayedDoctors.length > 5 && !prefersReducedMotion() ? true : this.displayedDoctors.length > 5;
  }

  /** Three identical copies of the doctors let the marquee wrap seamlessly (copy 1 is the focusable set). */
  get loopDoctors(): { d: Doctor; i: number; copy: number }[] {
    const src = this.displayedDoctors;
    if (this.loopCache?.src === src) return this.loopCache.out;
    const copies = this.looping ? [0, 1, 2] : [1];
    const out = copies.flatMap((copy) => src.map((d, i) => ({ d, i, copy })));
    this.loopCache = { src, out };
    return out;
  }

  togglePause() {
    this.paused = !this.paused;
    if (this.marquee) this.marquee.paused = this.paused;
  }

  stepMarquee(dir: number) {
    this.marquee?.step(dir);
  }

  goTo(j: number) {
    this.marquee?.goTo(j);
  }

  private customValue(d: Doctor, re: RegExp): string | null {
    const f = d.public_custom_fields?.find((x) => re.test(x.field_name) && x.value && String(x.value).trim());
    return f ? String(f.value).trim() : null;
  }

  qualifications(d: Doctor): string | null {
    return this.customValue(d, /qualif|degree|education|diploma/i);
  }

  experience(d: Doctor): string | null {
    const v = this.customValue(d, /experience/i);
    return v ? (/^\d+$/.test(v) ? `${v} years of experience` : v) : null;
  }

  languages(d: Doctor): string | null {
    return this.customValue(d, /language/i);
  }

  private readonly onResize = () => {
    const pv = pvFor(window.innerWidth);
    if (pv !== this.pv) {
      this.zone.run(() => (this.pv = pv));
      this.marquee?.resize();
    }
  };

  ngOnDestroy() {
    this.styleLink?.remove();
    this.marquee?.destroy();
    this.motionCleanups.forEach((fn) => fn());
    window.removeEventListener('resize', this.onResize);
    this.revealObserver?.disconnect();
  }

  // Gentle fade/slide-in as sections enter the viewport. Content stays visible
  // when IntersectionObserver is unavailable or motion is reduced.
  private initReveal() {
    const root = this.host.nativeElement;
    if (
      typeof IntersectionObserver === 'undefined' ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }
    root.classList.add('js-reveal');
    this.revealObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-in');
            this.revealObserver?.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.12, rootMargin: '0px 0px -6% 0px' },
    );
    root.querySelectorAll('.reveal').forEach((el) => this.revealObserver?.observe(el));
  }

  specTiles(): Speciality[] {
    return this.specialities.slice(0, 7);
  }

  iconFor(name: string): string {
    return SPEC_ICONS.find(([re]) => re.test(name))?.[1] ?? 'stethoscope';
  }

  bookDoctor(event: Event, doctor: Doctor) {
    event.preventDefault();
    this.bookConsultation(doctor);
  }

  toggleFaq(index: number) {
    this.openFaq = this.openFaq === index ? null : index;
  }

  updateScrollState() {
    const el = this.track()?.nativeElement;
    this.canScrollPrev = !!el && el.scrollLeft > 4;
    this.canScrollNext = !!el && el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
  }

  // Mouse drag-to-scroll for the specialist row; touch and trackpads scroll natively.
  dragStart(event: PointerEvent) {
    if (event.pointerType !== 'mouse') return;
    const el = this.track()?.nativeElement;
    if (el) this.drag = { x: event.clientX, left: el.scrollLeft, moved: false };
  }

  dragMove(event: PointerEvent) {
    const el = this.track()?.nativeElement;
    if (!this.drag || !el) return;
    const dx = event.clientX - this.drag.x;
    if (Math.abs(dx) > 5) {
      this.drag.moved = true;
      el.classList.add('dragging');
    }
    if (this.drag.moved) el.scrollLeft = this.drag.left - dx;
  }

  dragEnd() {
    const el = this.track()?.nativeElement;
    this.drag = null;
    el?.classList.remove('dragging');
  }
  selectedSpecialityId: number | null = null;
  mobileMenuOpen = false;

  private readonly doctorSpecialities = new Map<number, Set<number>>();
  // Gender-matched placeholder portrait per photo-less doctor (shared rule with the Doctors page).
  private portraits = new Map<number, string>();
  private readonly track = viewChild<ElementRef<HTMLElement>>('doctorTrack');

  ngOnInit() {
    // The approved Home design ships its own stylesheet; it is attached only while Home is on screen.
    this.styleLink = this.document.createElement('link');
    this.styleLink.rel = 'stylesheet';
    this.styleLink.href = 'css/home.css';
    this.document.head.appendChild(this.styleLink);
    this.loadSpecialities();
  }

  loadSpecialities() {
    this.specialitiesState = 'loading';
    this.apiService.getSpecialities().subscribe({
      next: (response: any) => {
        this.specialities = Array.isArray(response) ? response : [];
        this.specialitiesState = 'idle';
        if (this.specialities.length > 0) {
          this.loadDoctorsFromMultipleSpecialities();
        } else {
          this.doctorsState = 'idle';
        }
      },
      error: () => {
        this.specialitiesState = 'error';
        this.specialitiesError = true;
        this.doctorsState = 'error';
        this.doctorsError = true;
      },
    });
  }

  loadDoctorsFromMultipleSpecialities() {
    this.doctorsState = 'loading';
    this.doctorsError = false;

    const doctorMap = new Map<number, Doctor>();
    let completedRequests = 0;
    const totalRequests = this.specialities.length;

    const checkComplete = () => {
      completedRequests++;
      if (completedRequests === totalRequests) {
        const combinedDoctors = Array.from(doctorMap.values());
        this.shuffleArray(combinedDoctors);
        this.portraits = assignPortraits(
          combinedDoctors.map((d) => ({ pk: d.pk, picture: d.picture, gender: parseGender(this.customValue(d, /^gender$/i)) })),
        );
        this.allDoctors = combinedDoctors;
        this.displayedDoctors = combinedDoctors;
        setTimeout(() => this.updateScrollState());
        this.doctorsState = 'idle';
      }
    };

    for (const speciality of this.specialities) {
      this.apiService.getSpecialityDoctors(speciality.id).subscribe({
        next: (response: any) => {
          const doctors = Array.isArray(response) ? response : [];
          for (const doctor of doctors) {
            if (!doctorMap.has(doctor.pk)) {
              doctorMap.set(doctor.pk, doctor);
            }
            const ids = this.doctorSpecialities.get(doctor.pk) ?? new Set<number>();
            ids.add(speciality.id);
            this.doctorSpecialities.set(doctor.pk, ids);
          }
          checkComplete();
        },
        error: () => {
          checkComplete();
        },
      });
    }
  }

  private shuffleArray<T>(array: T[]): void {
    for (let i = array.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [array[i], array[j]] = [array[j], array[i]];
    }
  }

  selectSpeciality(id: number | null) {
    this.selectedSpecialityId = id;
    this.displayedDoctors =
      id === null
        ? this.allDoctors
        : this.allDoctors.filter((d) => this.doctorSpecialities.get(d.pk)?.has(id));
    this.track()?.nativeElement.scrollTo({ left: 0 });
    setTimeout(() => this.updateScrollState(), 50);
  }

  scrollDoctors(direction: 1 | -1) {
    const el = this.track()?.nativeElement;
    if (el) {
      // One full page of cards (plus the 20px gap) so the next set lands flush with the edge.
      const pad = parseFloat(getComputedStyle(el).paddingLeft) * 2;
      el.scrollBy({ left: direction * (el.clientWidth - pad + 20), behavior: 'smooth' });
    }
  }

  navigateToDoctors() {
    this.router.navigate(['/doctors']);
  }

  navigateToBooking(doctorPk?: number) {
    const queryParams = doctorPk ? { doctorId: doctorPk } : {};
    this.router.navigate(['/booking'], { queryParams });
  }

  bookConsultation(doctor: Doctor) {
    this.router.navigate(['/booking'], { queryParams: { doctorId: doctor.pk } });
  }

  navigateToPatientLogin() {
    window.location.href = `${environment.patientAppUrl}/login`;
  }

  navigateToPatientRegister() {
    window.location.href = `${environment.patientAppUrl}/register`;
  }

  navigateToPractitionerLogin() {
    window.location.href = `${environment.practitionerAppUrl}/auth`;
  }

  getDoctorName(doctor: Doctor): string {
    return [doctor.first_name, doctor.last_name].filter(Boolean).join(' ') || 'Doctor';
  }

  /** The doctor's own photo, else an illustrative portrait, else empty (the card then shows initials). */
  getDoctorPhoto(doctor: Doctor): string {
    return doctor.picture || this.portraits.get(doctor.pk) || '';
  }

  getInitials(name: string | null | undefined): string {
    if (!name) return '?';
    const parts = name.trim().split(/\s+/);
    if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
    return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
  }

  getDoctorLocation(doctor: Doctor): string | null {
    const org = doctor.main_organisation;
    const parts = [org?.city ?? doctor.city, doctor.country].filter(Boolean);
    return parts.length ? parts.join(', ') : null;
  }

  getOrganisationName(doctor: Doctor): string | null {
    return doctor.main_organisation?.name ?? null;
  }

  getFirstSpecialityName(doctor: Doctor): string | null {
    return doctor.specialities && doctor.specialities.length > 0 ? doctor.specialities[0].name : null;
  }

  trackByDoctorPk(_index: number, item: Doctor): number {
    return item.pk;
  }
}
