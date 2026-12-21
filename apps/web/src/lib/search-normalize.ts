// Arabic & English search normalization + Egyptian shopping synonyms.
const DIACRITICS = /[\u064B-\u065F\u0670\u0640]/g;

const SYNONYMS: Record<string, string[]> = {
  'ايفون': ['iphone'],
  'iphone': ['ايفون'],
  'بلايستيشن': ['playstation', 'ps5', 'ps4'],
  'ps5': ['بلايستيشن', 'playstation'],
  'ايربودز': ['airpods'],
  'airpods': ['ايربودز'],
  'سامسونج': ['samsung'],
  'samsung': ['سامسونج'],
  'شاومي': ['xiaomi', 'redmi'],
  'xiaomi': ['شاومي'],
  'لابتوب': ['laptop', 'notebook'],
  'laptop': ['لابتوب'],
  'غساله': ['washing machine', 'washer'],
  'ثلاجه': ['fridge', 'refrigerator'],
  'شاشه': ['tv', 'monitor'],
};

export function normalizeQuery(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(DIACRITICS, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim();
}

export function expandQueryTerms(raw: string): string[] {
  const norm = normalizeQuery(raw);
  if (!norm) return [];
  const out = new Set<string>([norm]);
  for (const token of norm.split(' ')) {
    const syns = SYNONYMS[token];
    if (syns) for (const s of syns) out.add(normalizeQuery(s));
  }
  return [...out];
}
