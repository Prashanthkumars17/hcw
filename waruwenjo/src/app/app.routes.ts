import { Routes } from '@angular/router';

import { Doctors } from './pages/doctors/doctors';
import { DoctorProfile } from './pages/doctor-profile/doctor-profile';
import { Booking } from './pages/booking/booking';

export const routes: Routes = [
  {
    path: '',
    loadComponent: () => import('./pages/home/home').then((m) => m.Home),
  },
  {
    path: 'doctors',
    component: Doctors,
  },
  {
    path: 'doctors/:id',
    component: DoctorProfile,
  },
  {
    path: 'booking',
    component: Booking,
  },
  {
    // The patient-details step carries the guest form as well as the sign-in
    // choice, and is reached after the calendar, so it is loaded on demand
    // rather than on app start.
    path: 'booking/details',
    loadComponent: () =>
      import('./pages/booking-details/booking-details').then((m) => m.BookingDetails),
  },
  {
    // The submission step is reached once the patient has chosen a time, so it
    // is loaded on demand rather than on app start.
    path: 'booking/payment',
    loadComponent: () =>
      import('./pages/booking-payment/booking-payment').then((m) => m.BookingPayment),
  },
  {
    // Patient authentication for the booking journey. The booking draft lives in
    // sessionStorage for the whole tab, so these routes carry no patient details:
    // everything the patient already chose is restored from application state.
    //
    // Loaded on demand: reaching the booking journey does not need the sign-in or
    // registration forms, and keeping them out of the initial bundle holds the
    // production budget.
    path: 'booking/login',
    loadComponent: () => import('./pages/booking-login/booking-login').then((m) => m.BookingLogin),
  },
  {
    path: 'booking/register',
    loadComponent: () =>
      import('./pages/booking-register/booking-register').then((m) => m.BookingRegister),
  },
  {
    // Reached only once a booking request has been created, so it is loaded on
    // demand like the authentication pages.
    path: 'booking/confirmation',
    loadComponent: () =>
      import('./pages/booking-confirmation/booking-confirmation').then(
        (m) => m.BookingConfirmation,
      ),
  },
  // Public information pages. Each is loaded on demand so the initial bundle stays small.
  {
    path: 'about',
    title: 'About Us | WaruWenJo',
    loadComponent: () => import('./pages/about/about').then((m) => m.About),
  },
  {
    path: 'resources',
    title: 'Resources | WaruWenJo',
    loadComponent: () => import('./pages/resources/resources').then((m) => m.Resources),
  },
  {
    path: 'resources/:key',
    title: 'Resources | WaruWenJo',
    loadComponent: () => import('./pages/resource-article/resource-article').then((m) => m.ResourceArticle),
  },
  {
    path: 'faqs',
    title: 'FAQs | WaruWenJo',
    loadComponent: () => import('./pages/faqs/faqs').then((m) => m.Faqs),
  },
  {
    path: 'contact',
    title: 'Contact Us | WaruWenJo',
    loadComponent: () => import('./pages/contact/contact').then((m) => m.Contact),
  },
  {
    path: 'privacy-policy',
    title: 'Privacy Policy | WaruWenJo',
    loadComponent: () => import('./pages/privacy-policy/privacy-policy').then((m) => m.PrivacyPolicy),
  },
  {
    path: 'terms',
    title: 'Terms & Conditions | WaruWenJo',
    loadComponent: () => import('./pages/terms/terms').then((m) => m.Terms),
  },
  {
    path: 'medical-disclaimer',
    title: 'Medical Disclaimer | WaruWenJo',
    loadComponent: () => import('./pages/medical-disclaimer/medical-disclaimer').then((m) => m.MedicalDisclaimer),
  },
  {
    path: 'refund-policy',
    title: 'Refund Policy | WaruWenJo',
    loadComponent: () => import('./pages/refund-policy/refund-policy').then((m) => m.RefundPolicy),
  },
  {
    path: '**',
    redirectTo: '',
  },
];
