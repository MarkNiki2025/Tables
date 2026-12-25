import type { Texts } from './uk';

export const en: Texts = {
  common: {
    loading: 'Loading…',
    retry: 'Try again',
    pageFailed: 'This page could not be shown',
    cancel: 'Cancel',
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
    edited: 'Edited {{when}}',
    actions: 'Actions for “{{name}}”',
    name: 'Name',
    create: 'New sheet',
    createSubmit: 'Create',
    created: 'Sheet “{{name}}” created',
    rename: 'Rename',
    renameTitle: 'Rename sheet',
    renamed: 'Sheet renamed to “{{name}}”',
    delete: 'Delete',
    deleteTitle: 'Delete sheet “{{name}}”?',
    deleteWarning: 'It will disappear for all members. This cannot be undone.',
    deleted: 'Sheet “{{name}}” deleted',
  },
  toast: {
    close: 'Close',
  },
  editor: {
    back: 'Back to sheets',
    cell: 'Cell {{address}}',
    saving: 'Saving…',
    offline: 'No connection. Saving again…',
    conflict:
      'Your change in {{address}} was not saved because it was just changed by: {{author}}.',
    conflictMany_one:
      'Your {{count}} change ({{cells}}) was not saved because it was just changed by: {{author}}.',
    conflictMany_few:
      'Your {{count}} changes ({{cells}}) were not saved because they were just changed by: {{author}}.',
    conflictMany_many:
      'Your {{count}} changes ({{cells}}) were not saved because they were just changed by: {{author}}.',
    conflictMany_other:
      'Your {{count}} changes ({{cells}}) were not saved because they were just changed by: {{author}}.',
    restore: 'Restore my value',
    restoreMany: 'Restore my values',
    moveConflict_one:
      'The cells were not moved: {{author}} has just changed {{count}} of them. The sheet is unchanged.',
    moveConflict_few:
      'The cells were not moved: {{author}} has just changed {{count}} of them. The sheet is unchanged.',
    moveConflict_many:
      'The cells were not moved: {{author}} has just changed {{count}} of them. The sheet is unchanged.',
    moveConflict_other:
      'The cells were not moved: {{author}} has just changed {{count}} of them. The sheet is unchanged.',
    moveAgain: 'Move again',
    cellName: 'Cell name',
    formulaBar: 'Cell content',
    refused: {
      TOO_MANY_CELLS: 'One action can change at most {{max}} cells. Select fewer.',
      REQUEST_TOO_LARGE: 'Too much text for one action. Select fewer cells.',
      PAST_LAST_COLUMN: 'This does not fit: the sheet ends at column Z.',
      PAST_LAST_ROW: 'This does not fit: a sheet can have at most 100,000 rows.',
      BROKEN_FORMULA: 'Nothing was pasted: the formula for {{address}} has a mistake.',
      CONTENT_TOO_LONG:
        'Nothing was pasted: the text for {{address}} is longer than 2,000 characters.',
      MOVE_SOURCE_CHANGED: 'These cells have changed since, so they were not moved again.',
    },
    liveDown: 'Changes from other people are not arriving. Reconnecting…',
    peopleHere: 'Also in this sheet',
    personAt: 'in {{address}}',
    sheetDeleted: 'This sheet was deleted. Changes to it are no longer saved.',
    calculationStopped:
      'Calculating the formulas took longer than 5 seconds and was stopped. Change any cell to calculate again.',
  },
  roles: {
    OWNER: 'Owner',
    EDITOR: 'Editor',
    VIEWER: 'Viewer',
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
    FORMULA_SYNTAX: 'The formula has a mistake. Check how it is written',
    FORMULA_TOO_LONG: 'The formula is too long',
    FORMULA_TOO_DEEP: 'The formula has too many nested parentheses',
    SHEET_OUTDATED: 'The sheet has changed a lot. Reload it and try again',
    RATE_LIMITED: 'Too many attempts. Wait a minute and try again',
    INTERNAL_ERROR: 'Server error. Try again',
    SERVER_UNAVAILABLE: 'The server is unavailable. Try again',
  },
};
