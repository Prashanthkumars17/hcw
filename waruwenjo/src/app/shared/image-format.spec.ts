import { avifOf, AvifPipe } from './image-format';

describe('avifOf', () => {
  it('points a local WebP, PNG or JPG at its AVIF copy', () => {
    expect(avifOf('images/home/hero.webp')).toBe('images/home/hero.avif');
    expect(avifOf('images/brand/mark.png')).toBe('images/brand/mark.avif');
    expect(avifOf('images/a/b.JPG')).toBe('images/a/b.avif');
    expect(avifOf('images/a/b.jpeg')).toBe('images/a/b.avif');
  });

  it('returns null for pictures that have no AVIF copy', () => {
    expect(avifOf(null)).toBeNull();
    expect(avifOf(undefined)).toBeNull();
    expect(avifOf('')).toBeNull();
    expect(avifOf('https://example.com/photo.webp')).toBeNull(); // backend or external photo
    expect(avifOf('/upload/doctor.jpg')).toBeNull();
    expect(avifOf('images/home/hero.avif')).toBeNull(); // already AVIF
    expect(avifOf('images/about/story-alive-a.webp')).toBeNull(); // loaded by script, kept as is
  });
});

describe('AvifPipe', () => {
  it('works the same way in a template', () => {
    const pipe = new AvifPipe();
    expect(pipe.transform('images/x/y.webp')).toBe('images/x/y.avif');
    expect(pipe.transform('/upload/z.jpg')).toBeNull();
  });
});
