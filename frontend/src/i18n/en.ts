import type { Texts } from './uk';

export const en: Texts = {
  common: {
    loading: 'Loading…',
    retry: 'Try again',
    pageFailed: 'This page could not be shown',
    language: 'Language',
    signOut: 'Sign out',
  },
  theme: {
    useLight: 'Switch to light theme',
    useDark: 'Switch to dark theme',
  },
  auth: {
    show: 'Show',
    hide: 'Hide',
    showPassword: 'Show password',
    hidePassword: 'Hide password',
  },
  login: {
    title: 'Sign in',
    submit: 'Sign in',
    noAccount: 'No account yet?',
    register: 'Create account',
  },
  register: {
    title: 'Create your account',
    submit: 'Create account',
    hasAccount: 'Already have an account?',
    login: 'Sign in',
  },
  sheets: {
    title: 'My sheets',
    empty: 'There are no sheets here yet.',
  },
  status: {
    title: 'System status',
    checking: 'Checking status…',
    serverUp: 'The server is running',
    serverDown: 'The server is unavailable',
    databaseUp: 'The database is running',
    databaseDown: 'The database is unavailable',
  },
  fields: {
    name: 'Name',
    email: 'Email',
    password: 'Password',
  },
  fieldErrors: {
    REQUIRED: 'Fill in this field',
    TOO_SHORT: 'Minimum number of characters: {{limit}}',
    TOO_LONG: 'Maximum number of characters: {{limit}}',
    INVALID_EMAIL: 'Enter a valid email address',
    INVALID_VALUE: 'This value is not valid',
  },
  errors: {
    VALIDATION_FAILED: 'Check the details you entered',
    INVALID_CREDENTIALS: 'Wrong email or password',
    UNAUTHENTICATED: 'Sign in to continue',
    REFRESH_INVALID: 'Your session has ended. Sign in again',
    FORBIDDEN: 'You do not have permission to do this',
    NOT_FOUND: 'Nothing was found',
    EMAIL_TAKEN: 'This email is already registered',
    RATE_LIMITED: 'Too many attempts. Wait a minute and try again',
    INTERNAL_ERROR: 'Server error. Try again',
    SERVER_UNAVAILABLE: 'The server is unavailable. Try again',
  },
};
