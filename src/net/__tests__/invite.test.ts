import { expect, it } from 'vitest';
import { inviteCode, inviteUrl } from '../invite';

it('NEONDRIFT-T71 a link gives back the code it was made with', () => {
  const link = inviteUrl('https://neon.example/play', 'PQRSZ');
  expect(link).toBe('https://neon.example/play?race=PQRSZ');
  expect(inviteCode(new URL(link).search)).toBe('PQRSZ');

  const linkWithSeed = inviteUrl('https://neon.example/play?seed=123', 'pqrsz');
  expect(linkWithSeed).toBe('https://neon.example/play?seed=123&race=pqrsz');
  expect(inviteCode(new URL(linkWithSeed).search)).toBe('PQRSZ');
});

it('NEONDRIFT-T71 an address without a proper code invites nobody', () => {
  for (const search of ['', '?seed=123', '?race=', '?race=PQRS', '?race=PQRSZZ', '?race=PQRSO', '?race=PQR%C5%BFZ']) {
    expect(inviteCode(search), search).toBeNull();
  }
});
