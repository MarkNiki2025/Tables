export const uk = {
  common: {
    loading: 'Завантаження…',
    retry: 'Спробувати ще раз',
    pageFailed: 'Не вдалося показати сторінку',
    language: 'Мова',
    signOut: 'Вийти',
  },
  theme: {
    useLight: 'Увімкнути світлу тему',
    useDark: 'Увімкнути темну тему',
  },
  auth: {
    show: 'Показати',
    hide: 'Сховати',
    showPassword: 'Показати пароль',
    hidePassword: 'Сховати пароль',
  },
  login: {
    title: 'Вхід',
    submit: 'Увійти',
    noAccount: 'Ще немає облікового запису?',
    register: 'Створити обліковий запис',
  },
  register: {
    title: 'Реєстрація',
    submit: 'Створити обліковий запис',
    hasAccount: 'Уже маєте обліковий запис?',
    login: 'Увійти',
  },
  sheets: {
    title: 'Мої таблиці',
    empty: 'Тут поки немає таблиць.',
  },
  status: {
    title: 'Стан системи',
    checking: 'Перевіряємо стан…',
    serverUp: 'Сервер працює',
    serverDown: 'Сервер недоступний',
    databaseUp: 'База даних працює',
    databaseDown: 'База даних недоступна',
  },
  fields: {
    name: 'Ім’я',
    email: 'Електронна пошта',
    password: 'Пароль',
  },
  fieldErrors: {
    REQUIRED: 'Заповніть це поле',
    TOO_SHORT: 'Мінімальна кількість символів: {{limit}}',
    TOO_LONG: 'Максимальна кількість символів: {{limit}}',
    INVALID_EMAIL: 'Введіть правильну електронну адресу',
    INVALID_VALUE: 'Неправильне значення',
  },
  errors: {
    VALIDATION_FAILED: 'Перевірте введені дані',
    INVALID_CREDENTIALS: 'Неправильна пошта або пароль',
    UNAUTHENTICATED: 'Увійдіть, щоб продовжити',
    REFRESH_INVALID: 'Сеанс завершився. Увійдіть ще раз',
    FORBIDDEN: 'У вас немає прав на цю дію',
    NOT_FOUND: 'Нічого не знайдено',
    EMAIL_TAKEN: 'Ця пошта вже зареєстрована',
    RATE_LIMITED: 'Забагато спроб. Зачекайте хвилину і спробуйте ще раз',
    INTERNAL_ERROR: 'Помилка сервера. Спробуйте ще раз',
    SERVER_UNAVAILABLE: 'Сервер недоступний. Спробуйте ще раз',
  },
};

export type Texts = typeof uk;
