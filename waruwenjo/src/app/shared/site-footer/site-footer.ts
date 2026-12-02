import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { environment } from '../../../environments/environment';
import { WjImg } from '../wj-img/wj-img';

@Component({
  selector: 'app-site-footer',
  imports: [RouterLink, WjImg],
  templateUrl: './site-footer.html',
  styleUrl: './site-footer.scss',
})
export class SiteFooter {
  navigateToPatientLogin(event: Event) {
    event.preventDefault();
    window.location.href = `${environment.patientAppUrl}/login`;
  }

  navigateToPractitionerLogin(event: Event) {
    event.preventDefault();
    window.location.href = `${environment.practitionerAppUrl}/auth`;
  }
}
