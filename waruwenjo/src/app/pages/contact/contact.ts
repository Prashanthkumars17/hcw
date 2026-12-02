import { Component, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

type FieldId = 'name' | 'email' | 'phone' | 'type' | 'subject' | 'message' | 'privacy';

interface SummaryItem {
  id: FieldId;
  label: string;
  message: string;
}

const LABELS: Record<FieldId, string> = {
  name: 'Full name',
  email: 'Email address',
  phone: 'Phone number',
  type: 'Enquiry type',
  subject: 'Subject',
  message: 'Message',
  privacy: 'Privacy Policy acknowledgement',
};

const MESSAGES: Record<FieldId, string> = {
  name: 'Enter your full name.',
  email: 'Enter a valid email address, for example name@example.com.',
  phone: 'Enter digits only, between 6 and 15 numbers.',
  type: 'Choose the enquiry type that fits best.',
  subject: 'Add a short subject.',
  message: 'Write a message so we know how to help.',
  privacy: 'Please confirm that you have read the Privacy Policy.',
};

const SUPPORT_EMAIL = 'contact@waruwenjo.com';

/**
 * Contact page. The platform has no endpoint for general enquiries, so the form validates the
 * visitor's input and then opens their email app with the enquiry written out, addressed to the
 * care desk. Nothing is sent from the page itself and it never claims otherwise.
 */
@Component({
  selector: 'app-contact',
  imports: [RouterLink],
  templateUrl: './contact.html',
  styleUrl: './contact.scss',
})
export class Contact {
  readonly errors = signal<Partial<Record<FieldId, boolean>>>({});
  readonly summaryItems = signal<SummaryItem[]>([]);
  readonly sent = signal(false);

  private values(form: HTMLFormElement): Record<FieldId, string | boolean> {
    const f = new FormData(form);
    const s = (k: string) => String(f.get(k) ?? '');
    return {
      name: s('name'),
      email: s('email'),
      phone: s('phone'),
      type: s('type'),
      subject: s('subject'),
      message: s('message'),
      privacy: f.get('privacy') !== null,
    };
  }

  private valid(id: FieldId, v: string | boolean): boolean {
    const text = typeof v === 'string' ? v : '';
    switch (id) {
      case 'name':
      case 'subject':
      case 'message':
        return text.trim().length > 1;
      case 'email':
        return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(text.trim());
      case 'phone': {
        const digits = text.replace(/[\s\-()]/g, '');
        return digits === '' || /^\d{6,15}$/.test(digits);
      }
      case 'type':
        return text !== '';
      case 'privacy':
        return v === true;
    }
  }

  /** Once a field has been flagged, re-check it as the visitor corrects it. */
  onChange(event: Event) {
    const el = event.target as HTMLInputElement | null;
    const id = el?.name as FieldId | undefined;
    if (!el || !id || !(id in LABELS) || !this.errors()[id] || !el.form) return;
    const ok = this.valid(id, this.values(el.form)[id]);
    this.errors.update((e) => ({ ...e, [id]: !ok }));
    this.summaryItems.update((items) => items.filter((i) => i.id !== id || !ok));
  }

  onSubmit(event: Event, form: HTMLFormElement) {
    event.preventDefault();
    const values = this.values(form);
    const bad = (Object.keys(LABELS) as FieldId[]).filter((id) => !this.valid(id, values[id]));
    this.errors.set(Object.fromEntries(bad.map((id) => [id, true])));
    this.summaryItems.set(bad.map((id) => ({ id, label: LABELS[id], message: MESSAGES[id] })));
    if (bad.length) {
      setTimeout(() => document.getElementById('summary')?.focus());
      return;
    }

    const phone = String(values.phone).trim();
    const cc = String(new FormData(form).get('cc') ?? '');
    const body = [
      String(values.message).trim(),
      '',
      '---',
      `Name: ${String(values.name).trim()}`,
      `Email: ${String(values.email).trim()}`,
      phone ? `Phone: ${cc} ${phone}` : '',
      `Enquiry type: ${String(values.type)}`,
    ]
      .filter((line, i, all) => line !== '' || all[i - 1] !== '')
      .join('\n');
    const subject = `[${String(values.type)}] ${String(values.subject).trim()}`;
    this.sent.set(true);
    window.location.href = `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    setTimeout(() => document.getElementById('stOk')?.focus({ preventScroll: true }));
  }

  editAgain() {
    this.sent.set(false);
    setTimeout(() => document.getElementById('name')?.focus());
  }

  focusField(id: string, event: Event) {
    event.preventDefault();
    document.getElementById(id)?.focus();
  }

  jump(id: string, event: Event) {
    const el = document.getElementById(id);
    if (!el) return;
    event.preventDefault();
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
    if (id === 'main') el.focus({ preventScroll: true });
  }

  copy(value: string, event: Event) {
    const label = (event.currentTarget as HTMLElement).querySelector<HTMLElement>('span:last-child');
    const original = label?.textContent ?? '';
    const done = (ok: boolean) => {
      if (!label) return;
      label.textContent = ok ? 'Copied' : 'Select the text above';
      setTimeout(() => (label.textContent = original), 1800);
    };
    try {
      navigator.clipboard.writeText(value).then(
        () => done(true),
        () => done(false),
      );
    } catch {
      done(false);
    }
  }
}
