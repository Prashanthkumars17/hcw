// Used only by the production build (see angular.json fileReplacements).
// Local development keeps using environment.ts.
export const environment = {
  production: true,
  // Same address as the website: its nginx forwards /api to the backend (BACKEND_URL).
  apiBaseUrl: '/api',
  patientAppUrl: 'https://user.waruwenjo.com',
  practitionerAppUrl: 'https://doctor.waruwenjo.com'
};
