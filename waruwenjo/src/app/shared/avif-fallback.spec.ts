import { installAvifFallback } from './avif-fallback';

describe('installAvifFallback', () => {
  function picture(doc: Document, currentSrc: string, withPicture = true) {
    const img = doc.createElement('img');
    img.setAttribute('src', 'images/x.webp');
    Object.defineProperty(img, 'currentSrc', { value: currentSrc });
    const source = doc.createElement('source');
    source.setAttribute('type', 'image/avif');
    source.setAttribute('srcset', 'images/x.avif');
    const wrapper = doc.createElement(withPicture ? 'picture' : 'div');
    wrapper.append(source, img);
    doc.body.append(wrapper);
    return { img, wrapper };
  }

  let doc: Document;
  beforeEach(() => {
    doc = document.implementation.createHTMLDocument('test');
    installAvifFallback(doc);
  });

  it('removes the AVIF source when the AVIF fails to load, so the original is used', () => {
    const { img, wrapper } = picture(doc, 'http://localhost/images/x.avif');
    img.dispatchEvent(new Event('error'));
    expect(wrapper.querySelectorAll('source[type="image/avif"]').length).toBe(0);
    expect(wrapper.querySelector('img')).toBe(img);
  });

  it('leaves the picture alone when the failed file was not an AVIF', () => {
    const { img, wrapper } = picture(doc, 'http://localhost/images/x.webp');
    img.dispatchEvent(new Event('error'));
    expect(wrapper.querySelectorAll('source[type="image/avif"]').length).toBe(1);
  });

  it('ignores images that are not inside a <picture>', () => {
    const { img, wrapper } = picture(doc, 'http://localhost/images/x.avif', false);
    img.dispatchEvent(new Event('error'));
    expect(wrapper.querySelectorAll('source[type="image/avif"]').length).toBe(1);
  });
});
