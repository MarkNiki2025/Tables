export const uk = {
  common: {
    loading: 'Завантаження…',
    retry: 'Спробувати ще раз',
    pageFailed: 'Не вдалося показати сторінку',
    cancel: 'Скасувати',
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
    edited: 'Змінено {{when}}',
    actions: 'Дії з таблицею «{{name}}»',
    name: 'Назва',
    create: 'Нова таблиця',
    createSubmit: 'Створити',
    created: 'Таблицю «{{name}}» створено',
    rename: 'Перейменувати',
    renameTitle: 'Перейменування таблиці',
    renamed: 'Таблицю перейменовано на «{{name}}»',
    delete: 'Видалити',
    deleteTitle: 'Видалити таблицю «{{name}}»?',
    deleteWarning: 'Вона зникне для всіх учасників. Відновити її не можна.',
    deleted: 'Таблицю «{{name}}» видалено',
  },
  toast: {
    close: 'Закрити',
  },
  editor: {
    back: 'До списку таблиць',
    cell: 'Комірка {{address}}',
    saving: 'Зберігаємо…',
    offline: 'Немає зв’язку. Зберігаємо ще раз…',
    conflict: 'Не збережено вашу зміну в {{address}}, бо її щойно змінили: {{author}}.',
    conflictMany_one:
      'Не збережено {{count}} вашу зміну ({{cells}}), бо її щойно змінили: {{author}}.',
    conflictMany_few:
      'Не збережено {{count}} ваші зміни ({{cells}}), бо їх щойно змінили: {{author}}.',
    conflictMany_many:
      'Не збережено {{count}} ваших змін ({{cells}}), бо їх щойно змінили: {{author}}.',
    conflictMany_other:
      'Не збережено {{count}} ваших змін ({{cells}}), бо їх щойно змінили: {{author}}.',
    restore: 'Відновити моє значення',
    restoreMany: 'Відновити мої значення',
    moveConflict_one:
      'Комірки не переміщено: {{author}} щойно змінив {{count}} з них. Таблиця лишилася як була.',
    moveConflict_few:
      'Комірки не переміщено: {{author}} щойно змінив {{count}} з них. Таблиця лишилася як була.',
    moveConflict_many:
      'Комірки не переміщено: {{author}} щойно змінив {{count}} з них. Таблиця лишилася як була.',
    moveConflict_other:
      'Комірки не переміщено: {{author}} щойно змінив {{count}} з них. Таблиця лишилася як була.',
    moveAgain: 'Перемістити ще раз',
    cellName: 'Назва комірки',
    formulaBar: 'Вміст комірки',
    refused: {
      TOO_MANY_CELLS: 'Одна дія може змінити щонайбільше {{max}} комірок. Виділіть менше.',
      REQUEST_TOO_LARGE: 'Забагато тексту для однієї дії. Виділіть менше комірок.',
      PAST_LAST_COLUMN: 'Вставлене не вміщається: таблиця закінчується на стовпці Z.',
      PAST_LAST_ROW: 'Вставлене не вміщається: у таблиці може бути щонайбільше 100 000 рядків.',
      BROKEN_FORMULA: 'Нічого не вставлено: у формулі для {{address}} помилка.',
      CONTENT_TOO_LONG: 'Нічого не вставлено: текст для {{address}} довший за 2000 символів.',
      MOVE_SOURCE_CHANGED: 'Ці комірки вже змінилися, тому їх не переміщено ще раз.',
    },
    liveDown: 'Зміни інших людей зараз не надходять. Підключаємося знову…',
    peopleHere: 'Також у таблиці',
    personAt: 'у {{address}}',
    sheetDeleted: 'Цю таблицю видалили. Зміни в ній більше не зберігаються.',
    calculationStopped:
      'Обчислення формул тривало понад 5 секунд і зупинилося. Змініть будь-яку комірку, щоб обчислити знову.',
  },
  roles: {
    OWNER: 'Власник',
    EDITOR: 'Редактор',
    VIEWER: 'Перегляд',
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
    FORMULA_SYNTAX: 'У формулі помилка. Перевірте її запис',
    FORMULA_TOO_LONG: 'Формула задовга',
    FORMULA_TOO_DEEP: 'У формулі забагато вкладених дужок',
    RATE_LIMITED: 'Забагато спроб. Зачекайте хвилину і спробуйте ще раз',
    INTERNAL_ERROR: 'Помилка сервера. Спробуйте ще раз',
    SERVER_UNAVAILABLE: 'Сервер недоступний. Спробуйте ще раз',
  },
};

export type Texts = typeof uk;
