import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractFirebaseUserPhotoUrl,
  isPhotoUrl,
  makeInitialsAvatar,
  resolvePreferredAvatar,
} from './avatars';
import { upsertAccountRecord, type ConnectedAccountRecord } from './accountsStore';

test('extractFirebaseUserPhotoUrl falls back to providerData when top-level photoURL is null', () => {
  assert.equal(
    extractFirebaseUserPhotoUrl({
      photoURL: null,
      providerData: [
        { photoURL: 'https://lh3.googleusercontent.com/a/ACg8oc-example=s96-c' },
      ],
    }),
    'https://lh3.googleusercontent.com/a/ACg8oc-example=s96-c',
  );

  assert.equal(
    extractFirebaseUserPhotoUrl({
      photoURL: 'https://lh3.googleusercontent.com/a/top-level=s96-c',
      providerData: [{ photoURL: 'https://lh3.googleusercontent.com/a/provider=s96-c' }],
    }),
    'https://lh3.googleusercontent.com/a/top-level=s96-c',
  );

  assert.equal(extractFirebaseUserPhotoUrl({ photoURL: null, providerData: [] }), undefined);
});

test('resolvePreferredAvatar always prefers real https photo URL over SVG initials fallback', () => {
  const svgFallback = makeInitialsAvatar('Chrisllan');
  const googlePhoto = 'https://lh3.googleusercontent.com/a/real-photo=s96-c';

  assert.equal(isPhotoUrl(googlePhoto), true);
  assert.equal(isPhotoUrl(svgFallback), false);

  assert.equal(resolvePreferredAvatar([svgFallback, googlePhoto], 'Chrisllan'), googlePhoto);
  assert.equal(resolvePreferredAvatar([googlePhoto, svgFallback], 'Chrisllan'), googlePhoto);
  assert.equal(resolvePreferredAvatar([undefined, null, ''], 'Chrisllan'), svgFallback);
});

test('upsertAccountRecord upgrades SVG avatar to Google photo and never downgrades a real photo', () => {
  const svgAvatar = makeInitialsAvatar('Chrisllan');
  const googlePhoto = 'https://lh3.googleusercontent.com/a/user-photo=s96-c';

  const initial: ConnectedAccountRecord[] = upsertAccountRecord([], {
    provider: 'google',
    identifier: 'chrisllan.santos@gmail.com',
    email: 'chrisllan.santos@gmail.com',
    name: 'Chrisllan',
    avatar: svgAvatar,
  });
  assert.equal(initial[0].avatar, svgAvatar);

  const upgraded = upsertAccountRecord(initial, {
    provider: 'google',
    identifier: 'chrisllan.santos@gmail.com',
    email: 'chrisllan.santos@gmail.com',
    name: 'Chrisllan',
    avatar: googlePhoto,
  });
  assert.equal(upgraded[0].avatar, googlePhoto);

  const preserved = upsertAccountRecord(upgraded, {
    provider: 'google',
    identifier: 'chrisllan.santos@gmail.com',
    email: 'chrisllan.santos@gmail.com',
    name: 'Chrisllan',
    avatar: svgAvatar,
  });
  assert.equal(preserved[0].avatar, googlePhoto);
});
