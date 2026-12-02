import { afterNextRender, Component, ElementRef, inject, OnDestroy } from '@angular/core';
import { RouterLink } from '@angular/router';
import { initLegalDoc } from '../../shared/legal-doc';

@Component({
  selector: 'app-refund-policy',
  imports: [RouterLink],
  templateUrl: './refund-policy.html',
  styleUrl: './refund-policy.scss',
})
export class RefundPolicy implements OnDestroy {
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
