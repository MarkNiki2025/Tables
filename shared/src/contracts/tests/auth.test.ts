import { describe, expect, it } from 'vitest';
import { authResponseSchema, loginRequestSchema, registerRequestSchema } from '../auth.js';
import { updateProfileRequestSchema } from '../user.js';

const registration = {
  email: 'olena@example.com',
  password: 'correct horse',
  name: 'Olena',
  locale: 'uk',
};

describe('registerRequestSchema', () => {
  it('trims and lowercases the email and trims the name', () => {
    const parsed = registerRequestSchema.parse({
      ...registration,
      email: '  Olena@Example.COM ',
      name: ' Olena ',
    });

    expect(parsed).toEqual(registration);
  });

  it('keeps spaces in the password', () => {
    const password = '  spaces matter  ';

    expect(registerRequestSchema.parse({ ...registration, password }).password).toBe(password);
  });

  it.each([
    ['8 characters', 'a'.repeat(8), true],
    ['128 characters', 'a'.repeat(128), true],
    ['7 characters', 'a'.repeat(7), false],
    ['129 characters', 'a'.repeat(129), false],
  ])('checks a password of %s', (_case, password, valid) => {
    expect(registerRequestSchema.safeParse({ ...registration, password }).success).toBe(valid);
  });

  it.each([
    ['a blank name', { name: '   ' }],
    ['a name of 81 characters', { name: 'a'.repeat(81) }],
    ['an email without a domain', { email: 'olena' }],
    ['an unsupported language', { locale: 'de' }],
    ['an unknown field', { role: 'admin' }],
  ])('rejects %s', (_case, change) => {
    expect(registerRequestSchema.safeParse({ ...registration, ...change }).success).toBe(false);
  });
});

describe('loginRequestSchema', () => {
  it('normalises the email the same way as registration', () => {
    const parsed = loginRequestSchema.parse({ email: ' Olena@Example.com', password: 'x' });

    expect(parsed.email).toBe(registration.email);
  });

  it('leaves a short password to the credentials check', () => {
    expect(loginRequestSchema.safeParse({ email: registration.email, password: 'x' }).success).toBe(
      true,
    );
  });

  it('rejects a password longer than any registered one can be', () => {
    const request = { email: registration.email, password: 'a'.repeat(129) };

    expect(loginRequestSchema.safeParse(request).success).toBe(false);
  });
});

describe('authResponseSchema', () => {
  const user = {
    id: 'a3bb189e-8bf9-4888-9912-ace4e6543002',
    email: registration.email,
    name: registration.name,
    locale: 'uk',
  };

  it('accepts an access token with the user', () => {
    const response = { accessToken: 'header.payload.signature', expiresIn: 900, user };

    expect(authResponseSchema.parse(response)).toEqual(response);
  });

  it('rejects a user with a password hash', () => {
    const response = {
      accessToken: 'header.payload.signature',
      expiresIn: 900,
      user: { ...user, passwordHash: 'hash' },
    };

    expect(authResponseSchema.safeParse(response).success).toBe(false);
  });
});

describe('updateProfileRequestSchema', () => {
  it('changes only the language', () => {
    expect(updateProfileRequestSchema.safeParse({ locale: 'en' }).success).toBe(true);
    expect(updateProfileRequestSchema.safeParse({ locale: 'en', email: 'a@b.co' }).success).toBe(
      false,
    );
  });
});
