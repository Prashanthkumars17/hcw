/**
 * Illustrative portraits used ONLY for doctors who have no photo in their profile. They are stock
 * photographs, not the doctors themselves.
 *
 * A portrait is shown only when the doctor's public "Gender" profile field says Female or Male, and it
 * always comes from the matching pool, so a man's photo is never shown on a woman's profile or the
 * other way round. A doctor with no gender in their profile (or "Other") shows their initials instead:
 * gender is never guessed from a name. Doctors are ranked by id, the same rule on Home and on the
 * Doctors page, so each doctor keeps one distinct face and no face is shown twice. Once a pool is
 * used up the remaining doctors show their initials.
 */
const FEMALE = [
  'doctor-4', 'doctor-8', 'doctor-9', 'doctor-12',
  'portrait-f-01', 'portrait-f-02', 'portrait-f-03', 'portrait-f-04', 'portrait-f-05', 'portrait-f-06', 'portrait-f-07',
];
const MALE = [
  'doctor-1', 'doctor-2', 'doctor-3', 'doctor-5', 'doctor-6', 'doctor-7', 'doctor-10', 'doctor-11',
  'portrait-m-01', 'portrait-m-02', 'portrait-m-03', 'portrait-m-04', 'portrait-m-05', 'portrait-m-06',
];

const path = (name: string) => `images/home/doctors/${name}.webp`;

/** Normalises the profile's gender text to Female / Male / Other, or null when missing or unrecognised. */
export function parseGender(raw: string | null | undefined): 'Female' | 'Male' | 'Other' | null {
  const g = (raw ?? '').trim().toLowerCase();
  return g === 'female' ? 'Female' : g === 'male' ? 'Male' : g === 'other' ? 'Other' : null;
}

/** Gives every photo-less doctor of known gender a distinct, gender-matched stock portrait. */
export function assignPortraits(
  doctors: { pk: number; gender: string | null; picture?: string | null }[],
): Map<number, string> {
  const out = new Map<number, string>();
  const byRank = (a: { pk: number }, b: { pk: number }) => a.pk - b.pk;
  const give = (gender: 'Female' | 'Male', pool: string[]) =>
    doctors
      .filter((d) => !d.picture && parseGender(d.gender) === gender)
      .sort(byRank)
      .forEach((d, i) => i < pool.length && out.set(d.pk, path(pool[i])));
  give('Female', FEMALE);
  give('Male', MALE);
  return out;
}
