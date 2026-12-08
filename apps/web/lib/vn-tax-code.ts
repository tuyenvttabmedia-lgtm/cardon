/** Vietnam enterprise MST: 10 digits, or branch 10+3 (e.g. 0101243150-731). */
const MST_RE = /^\d{10}(-\d{3})?$/;

export function normalizeVnTaxCode(raw: string): string {
  return raw.trim().replace(/\s+/g, '');
}

export function isValidVnTaxCode(raw: string): boolean {
  return MST_RE.test(normalizeVnTaxCode(raw));
}
