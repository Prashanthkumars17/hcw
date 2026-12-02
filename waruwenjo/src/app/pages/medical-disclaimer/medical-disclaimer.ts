import { afterNextRender, Component, ElementRef, inject, OnDestroy } from '@angular/core';
import { RouterLink } from '@angular/router';
import { initLegalDoc } from '../../shared/legal-doc';

@Component({
  selector: 'app-medical-disclaimer',
  imports: [RouterLink],
  templateUrl: './medical-disclaimer.html',
  styleUrl: './medical-disclaimer.scss',
})
export class MedicalDisclaimer implements OnDestroy {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private cleanup: (() => void) | null = null;

  constructor() {
    afterNextRender(() => {
      this.cleanup = initLegalDoc(this.host.nativeElement);
    });
  }

  ngOnDestroy() {
    this.cleanup?.();
  }
}
