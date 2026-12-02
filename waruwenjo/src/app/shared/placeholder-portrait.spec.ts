import { assignPortraits, parseGender } from './placeholder-portrait';

const FEMALE_PATH = /^images\/home\/doctors\/(doctor-(4|8|9|12)|portrait-f-0[1-7])\.webp$/;
const MALE_PATH = /^images\/home\/doctors\/(doctor-(1|2|3|5|6|7|10|11)|portrait-m-0[1-6])\.webp$/;

describe('parseGender', () => {
  it('accepts Female, Male and Other in any letter case and with spaces', () => {
    expect(parseGender('female')).toBe('Female');
    expect(parseGender(' MALE ')).toBe('Male');
    expect(parseGender('Other')).toBe('Other');
  });

  it('returns null for anything else, so gender is never guessed', () => {
    expect(parseGender(null)).toBeNull();
    expect(parseGender(undefined)).toBeNull();
    expect(parseGender('')).toBeNull();
    expect(parseGender('unknown')).toBeNull();
  });
});

describe('assignPortraits', () => {
  it('gives each doctor a portrait of the matching gender', () => {
    const map = assignPortraits([
      { pk: 1, gender: 'Female' },
      { pk: 2, gender: 'Male' },
    ]);
    expect(map.get(1)).toMatch(FEMALE_PATH);
    expect(map.get(2)).toMatch(MALE_PATH);
  });

  it('gives nothing to doctors with unknown or other gender', () => {
    const map = assignPortraits([
      { pk: 1, gender: null },
      { pk: 2, gender: 'Other' },
      { pk: 3, gender: 'whatever' },
    ]);
    expect(map.size).toBe(0);
  });

  it('skips doctors who have their own photo', () => {
    const map = assignPortraits([
      { pk: 1, gender: 'Female', picture: '/upload/a.jpg' },
      { pk: 2, gender: 'Female' },
    ]);
    expect(map.has(1)).toBeFalse();
    expect(map.has(2)).toBeTrue();
  });

  it('ranks by doctor id, whatever order the doctors arrive in', () => {
    const a = assignPortraits([{ pk: 9, gender: 'Male' }, { pk: 3, gender: 'Male' }]);
    const b = assignPortraits([{ pk: 3, gender: 'Male' }, { pk: 9, gender: 'Male' }]);
    expect(a.get(3)).toBe(b.get(3));
    expect(a.get(9)).toBe(b.get(9));
    expect(a.get(3)).not.toBe(a.get(9));
  });

  it('never shows the same face twice, and runs out cleanly instead of repeating', () => {
    const women = Array.from({ length: 30 }, (_, i) => ({ pk: i + 1, gender: 'Female' }));
    const map = assignPortraits(women);
    const used = [...map.values()];
    expect(new Set(used).size).toBe(used.length);
    expect(used.length).toBeLessThan(30);
    expect(used.length).toBeGreaterThan(0);
  });
});
