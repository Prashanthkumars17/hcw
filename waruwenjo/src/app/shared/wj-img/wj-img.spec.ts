import { TestBed } from '@angular/core/testing';
import { WjImg } from './wj-img';

describe('WjImg', () => {
  function render(inputs: Record<string, unknown>) {
    const fixture = TestBed.createComponent(WjImg);
    for (const [k, v] of Object.entries(inputs)) fixture.componentRef.setInput(k, v);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    return { source: el.querySelector('source'), img: el.querySelector('img')! };
  }

  it('offers the AVIF copy first and keeps the original as the fallback image', () => {
    const { source, img } = render({ src: 'images/home/hero.webp', alt: 'Doctor on a call', width: 640, height: 480 });
    expect(source!.getAttribute('type')).toBe('image/avif');
    expect(source!.getAttribute('srcset')).toBe('images/home/hero.avif');
    expect(img.getAttribute('src')).toBe('images/home/hero.webp');
    expect(img.getAttribute('alt')).toBe('Doctor on a call');
    expect(img.getAttribute('width')).toBe('640');
    expect(img.getAttribute('height')).toBe('480');
    expect(img.getAttribute('loading')).toBe('lazy');
  });

  it('keeps an empty alt for decorative pictures', () => {
    expect(render({ src: 'images/a/b.webp' }).img.getAttribute('alt')).toBe('');
  });

  it('skips the AVIF source for pictures that are not local website images', () => {
    const { source, img } = render({ src: 'https://example.com/photo.jpg' });
    expect(source!.hasAttribute('srcset')).toBeFalse();
    expect(img.getAttribute('src')).toBe('https://example.com/photo.jpg');
  });

  it('passes classes and loading hints to the image', () => {
    const { img } = render({ src: 'images/a/b.webp', imgClass: 'round', loading: 'eager', priority: 'high' });
    expect(img.className).toBe('round');
    expect(img.getAttribute('loading')).toBe('eager');
    expect(img.getAttribute('fetchpriority')).toBe('high');
  });
});
