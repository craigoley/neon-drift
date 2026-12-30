import { NET } from '../utils/constants';

const codeLettersAndDigits = NET.codeAlphabet + NET.codeAlphabet.toLowerCase();

export function inviteUrl(base: string, code: string): string {
  const url = new URL(base);
  url.searchParams.set('race', code);
  return url.href;
}

export function inviteCode(search: string): string | null {
  const code = new URLSearchParams(search).get('race');
  if (code?.length !== NET.codeLength) return null;
  if (![...code].every((char) => codeLettersAndDigits.includes(char))) return null;
  return code.toUpperCase();
}
