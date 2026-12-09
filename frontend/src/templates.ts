import type {Graph,TypeDefinition} from './types'
export type Template={id:string;group:string;definition:TypeDefinition}
// Stable UUIDs. Never change existing IDs when adjusting the shipped catalogue.
export const templates:Template[]=[
  {
    "id": "90f7a100-4bc0-4d09-8d20-000000001000",
    "group": "Семейные события",
    "definition": {
      "category": "node",
      "name": "Свадьба",
      "retired": false,
      "fields": [
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000001001",
          "name": "Дата",
          "kind": "date"
        },
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000001002",
          "name": "Место",
          "kind": "text"
        },
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000001003",
          "name": "Традиции",
          "kind": "long_text"
        }
      ]
    }
  },
  {
    "id": "90f7a100-4bc0-4d09-8d20-000000002000",
    "group": "Семейные события",
    "definition": {
      "category": "node",
      "name": "Крестины",
      "retired": false,
      "fields": [
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000002001",
          "name": "Дата",
          "kind": "date"
        },
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000002002",
          "name": "Место",
          "kind": "text"
        },
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000002003",
          "name": "Крёстные родители",
          "kind": "text"
        }
      ]
    }
  },
  {
    "id": "90f7a100-4bc0-4d09-8d20-000000003000",
    "group": "Семейные события",
    "definition": {
      "category": "node",
      "name": "Семейная встреча",
      "retired": false,
      "fields": [
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000003001",
          "name": "Дата",
          "kind": "date"
        },
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000003002",
          "name": "Повод",
          "kind": "text"
        },
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000003003",
          "name": "Воспоминания",
          "kind": "long_text"
        }
      ]
    }
  },
  {
    "id": "90f7a100-4bc0-4d09-8d20-000000004000",
    "group": "Семейные события",
    "definition": {
      "category": "node",
      "name": "День рождения",
      "retired": false,
      "fields": [
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000004001",
          "name": "Дата",
          "kind": "date"
        },
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000004002",
          "name": "Возраст",
          "kind": "number"
        },
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000004003",
          "name": "Место",
          "kind": "text"
        }
      ]
    }
  },
  {
    "id": "90f7a100-4bc0-4d09-8d20-000000005000",
    "group": "Учёба и работа",
    "definition": {
      "category": "node",
      "name": "Образование",
      "retired": false,
      "fields": [
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000005001",
          "name": "Учебное заведение",
          "kind": "text"
        },
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000005002",
          "name": "Специальность",
          "kind": "text"
        },
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000005003",
          "name": "Начало",
          "kind": "date"
        },
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000005004",
          "name": "Окончание",
          "kind": "date"
        },
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000005005",
          "name": "Диплом получен",
          "kind": "boolean"
        }
      ]
    }
  },
  {
    "id": "90f7a100-4bc0-4d09-8d20-000000006000",
    "group": "Учёба и работа",
    "definition": {
      "category": "node",
      "name": "Трудовой период",
      "retired": false,
      "fields": [
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000006001",
          "name": "Должность",
          "kind": "text"
        },
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000006002",
          "name": "Начало",
          "kind": "date"
        },
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000006003",
          "name": "Окончание",
          "kind": "date"
        },
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000006004",
          "name": "Обязанности",
          "kind": "long_text"
        }
      ]
    }
  },
  {
    "id": "90f7a100-4bc0-4d09-8d20-000000007000",
    "group": "Учёба и работа",
    "definition": {
      "category": "node",
      "name": "Предприятие / учреждение",
      "retired": false,
      "fields": [
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000007001",
          "name": "Полное название",
          "kind": "text"
        },
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000007002",
          "name": "Город",
          "kind": "text"
        },
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000007003",
          "name": "История",
          "kind": "long_text"
        }
      ]
    }
  },
  {
    "id": "90f7a100-4bc0-4d09-8d20-000000008000",
    "group": "Места",
    "definition": {
      "category": "node",
      "name": "Семейный дом",
      "retired": false,
      "fields": [
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000008001",
          "name": "Историческое название",
          "kind": "text"
        },
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000008002",
          "name": "Период проживания",
          "kind": "text"
        },
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000008003",
          "name": "История дома",
          "kind": "long_text"
        }
      ]
    }
  },
  {
    "id": "90f7a100-4bc0-4d09-8d20-000000009000",
    "group": "Места",
    "definition": {
      "category": "node",
      "name": "Переселение",
      "retired": false,
      "fields": [
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000009001",
          "name": "Откуда",
          "kind": "text"
        },
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000009002",
          "name": "Куда",
          "kind": "text"
        },
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000009003",
          "name": "Дата",
          "kind": "date"
        },
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000009004",
          "name": "Причина",
          "kind": "long_text"
        }
      ]
    }
  },
  {
    "id": "90f7a100-4bc0-4d09-8d20-000000010000",
    "group": "Места",
    "definition": {
      "category": "node",
      "name": "Путешествие",
      "retired": false,
      "fields": [
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000010001",
          "name": "Начало",
          "kind": "date"
        },
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000010002",
          "name": "Окончание",
          "kind": "date"
        },
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000010003",
          "name": "Маршрут",
          "kind": "long_text"
        }
      ]
    }
  },
  {
    "id": "90f7a100-4bc0-4d09-8d20-000000011000",
    "group": "Источники",
    "definition": {
      "category": "node",
      "name": "Воспоминание",
      "retired": false,
      "fields": [
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000011001",
          "name": "Рассказчик",
          "kind": "text"
        },
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000011002",
          "name": "Дата рассказа",
          "kind": "date"
        },
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000011003",
          "name": "Текст",
          "kind": "long_text"
        },
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000011004",
          "name": "Уточняющие вопросы",
          "kind": "long_text"
        }
      ]
    }
  },
  {
    "id": "90f7a100-4bc0-4d09-8d20-000000012000",
    "group": "Источники",
    "definition": {
      "category": "node",
      "name": "Газетная публикация",
      "retired": false,
      "fields": [
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000012001",
          "name": "Издание",
          "kind": "text"
        },
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000012002",
          "name": "Дата",
          "kind": "date"
        },
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000012003",
          "name": "Выпуск / страница",
          "kind": "text"
        },
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000012004",
          "name": "Цитата / наблюдение",
          "kind": "long_text"
        },
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000012005",
          "name": "Ссылка",
          "kind": "text"
        }
      ]
    }
  },
  {
    "id": "90f7a100-4bc0-4d09-8d20-000000013000",
    "group": "Источники",
    "definition": {
      "category": "node",
      "name": "Письмо",
      "retired": false,
      "fields": [
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000013001",
          "name": "Дата",
          "kind": "date"
        },
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000013002",
          "name": "Отправитель",
          "kind": "text"
        },
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000013003",
          "name": "Получатель",
          "kind": "text"
        },
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000013004",
          "name": "Расшифровка",
          "kind": "long_text"
        }
      ]
    }
  },
  {
    "id": "90f7a100-4bc0-4d09-8d20-000000014000",
    "group": "Вещи и традиции",
    "definition": {
      "category": "node",
      "name": "Награда",
      "retired": false,
      "fields": [
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000014001",
          "name": "Дата вручения",
          "kind": "date"
        },
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000014002",
          "name": "Название награды",
          "kind": "text"
        },
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000014003",
          "name": "Основание",
          "kind": "long_text"
        }
      ]
    }
  },
  {
    "id": "90f7a100-4bc0-4d09-8d20-000000015000",
    "group": "Вещи и традиции",
    "definition": {
      "category": "node",
      "name": "Семейная реликвия",
      "retired": false,
      "fields": [
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000015001",
          "name": "Описание",
          "kind": "long_text"
        },
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000015002",
          "name": "Год приобретения",
          "kind": "number"
        },
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000015003",
          "name": "История передачи",
          "kind": "long_text"
        }
      ]
    }
  },
  {
    "id": "90f7a100-4bc0-4d09-8d20-000000016000",
    "group": "Вещи и традиции",
    "definition": {
      "category": "node",
      "name": "Семейная традиция",
      "retired": false,
      "fields": [
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000016001",
          "name": "Происхождение",
          "kind": "long_text"
        },
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000016002",
          "name": "Описание / рецепт",
          "kind": "long_text"
        }
      ]
    }
  },
  {
    "id": "90f7a100-4bc0-4d09-8d20-000000017000",
    "group": "Коллекции",
    "definition": {
      "category": "node",
      "name": "Фотоальбом",
      "retired": false,
      "fields": [
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000017001",
          "name": "Период",
          "kind": "text"
        },
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000017002",
          "name": "Описание",
          "kind": "long_text"
        }
      ]
    }
  },
  {
    "id": "90f7a100-4bc0-4d09-8d20-000000018000",
    "group": "Исследование",
    "definition": {
      "category": "node",
      "name": "Исследовательский вопрос",
      "retired": false,
      "fields": [
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000018001",
          "name": "Вопрос",
          "kind": "long_text"
        },
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000018002",
          "name": "Известно",
          "kind": "long_text"
        },
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000018003",
          "name": "Следующий шаг",
          "kind": "long_text"
        },
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000018004",
          "name": "Решён",
          "kind": "boolean"
        }
      ]
    }
  },
  {
    "id": "90f7a100-4bc0-4d09-8d20-000000019000",
    "group": "Источники",
    "definition": {
      "category": "node",
      "name": "Интернет-источник",
      "retired": false,
      "fields": [
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000019001",
          "name": "URL",
          "kind": "text"
        },
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000019002",
          "name": "Дата обращения",
          "kind": "date"
        },
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000019003",
          "name": "Наблюдение",
          "kind": "long_text"
        }
      ]
    }
  },
  {
    "id": "90f7a100-4bc0-4d09-8d20-000000020000",
    "group": "История",
    "definition": {
      "category": "node",
      "name": "Историческая служба",
      "retired": false,
      "fields": [
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000020001",
          "name": "Период начала",
          "kind": "date"
        },
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000020002",
          "name": "Период окончания",
          "kind": "date"
        },
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000020003",
          "name": "Звание",
          "kind": "text"
        },
        {
          "id": "90f7a100-4bc0-4d09-8d20-000000020004",
          "name": "Исторический контекст",
          "kind": "long_text"
        }
      ]
    }
  },
  {
    "id": "90f7a100-4bc0-4d09-8d20-000000100000",
    "group": "Связи",
    "definition": {
      "category": "link",
      "name": "Друзья",
      "retired": false,
      "symmetric": true,
      "from_kinds": [
        "person"
      ],
      "to_kinds": [
        "person"
      ]
    }
  },
  {
    "id": "90f7a100-4bc0-4d09-8d20-000000101000",
    "group": "Связи",
    "definition": {
      "category": "link",
      "name": "Работал на",
      "retired": false,
      "symmetric": false,
      "from_kinds": [
        "person"
      ],
      "to_kinds": [
        "record"
      ]
    }
  },
  {
    "id": "90f7a100-4bc0-4d09-8d20-000000102000",
    "group": "Связи",
    "definition": {
      "category": "link",
      "name": "Учился в",
      "retired": false,
      "symmetric": false,
      "from_kinds": [
        "person"
      ],
      "to_kinds": [
        "record"
      ]
    }
  },
  {
    "id": "90f7a100-4bc0-4d09-8d20-000000103000",
    "group": "Связи",
    "definition": {
      "category": "link",
      "name": "Участвовал в",
      "retired": false,
      "symmetric": false,
      "from_kinds": [
        "person"
      ],
      "to_kinds": [
        "record"
      ]
    }
  },
  {
    "id": "90f7a100-4bc0-4d09-8d20-000000104000",
    "group": "Связи",
    "definition": {
      "category": "link",
      "name": "Свидетель события",
      "retired": false,
      "symmetric": false,
      "from_kinds": [
        "person"
      ],
      "to_kinds": [
        "record"
      ]
    }
  },
  {
    "id": "90f7a100-4bc0-4d09-8d20-000000105000",
    "group": "Связи",
    "definition": {
      "category": "link",
      "name": "Проживал в",
      "retired": false,
      "symmetric": false,
      "from_kinds": [
        "person"
      ],
      "to_kinds": [
        "record"
      ]
    }
  },
  {
    "id": "90f7a100-4bc0-4d09-8d20-000000106000",
    "group": "Связи",
    "definition": {
      "category": "link",
      "name": "Упоминает",
      "retired": false,
      "symmetric": false,
      "from_kinds": [
        "record"
      ],
      "to_kinds": [
        "person",
        "record"
      ]
    }
  },
  {
    "id": "90f7a100-4bc0-4d09-8d20-000000107000",
    "group": "Связи",
    "definition": {
      "category": "link",
      "name": "Входит в коллекцию",
      "retired": false,
      "symmetric": false,
      "from_kinds": [
        "record"
      ],
      "to_kinds": [
        "record"
      ]
    }
  },
  {
    "id": "90f7a100-4bc0-4d09-8d20-000000108000",
    "group": "Связи",
    "definition": {
      "category": "link",
      "name": "Коллеги",
      "retired": false,
      "symmetric": true,
      "from_kinds": [
        "person"
      ],
      "to_kinds": [
        "person"
      ]
    }
  },
  {
    "id": "90f7a100-4bc0-4d09-8d20-000000109000",
    "group": "Связи",
    "definition": {
      "category": "link",
      "name": "Владел",
      "retired": false,
      "symmetric": false,
      "from_kinds": [
        "person"
      ],
      "to_kinds": [
        "record"
      ]
    }
  }
]
export function availableTemplates(graph:Graph){const types=graph.types||[];return templates.filter(t=>!types.some(s=>s.id===t.id||(s.category===t.definition.category&&s.name.trim().toLocaleLowerCase()===t.definition.name.trim().toLocaleLowerCase())))}
