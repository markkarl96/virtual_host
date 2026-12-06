"use strict";

/*
 * vh.js — плагин добавления и удаления виртуального хоста для локального XAMPP.
 * Только для Windows. Запуск от имени администратора обязателен (запись в hosts).
 * Требуется Node.js 17+ (используется readline/promises).
 *
 * Запуск: bat-файл командой  node "%~dp0vh.js"
 */

const fs = require("fs");
const path = require("path");
const { exec } = require("child_process");
const readline = require("readline/promises");

const SCRIPT_DIR = __dirname;
const HOSTS_FALLBACK = "C:\\Windows\\System32\\drivers\\etc\\hosts";

// Имя хоста: латиница, цифры, точки и дефисы, не начинается и не кончается точкой/дефисом
const HOST_RE = /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/i;
const DISK_RE = /^[a-z]$/i;

const C = {
  lCyan: "\x1b[96m",
  yellow: "\x1b[93m",
  lYellow: "\x1b[93m",
  lBlue: "\x1b[94m",
  lRed: "\x1b[91m",
  lGreen: "\x1b[92m",
  default: "\x1b[39m",
  reset: "\x1b[0m",
};

// Единая точка отступа: каждый вывод через print получает 1 пробел слева
function print(value = "", color = null) {
  console.log(" " + (color ?? "") + value + C.reset);
}

// Полоса-разделитель цветом lCyan. Ширина — динамическая, чтобы обрамлять таблицу
// любой ширины; при null используется стандартные 30 символов (для списков)
function printBar(width = 30) {
  console.log(" " + C.lCyan + "-".repeat(width) + C.reset);
}

// Подсветка цифр цветом lCyan: цифра выделяется, после неё возвращается базовый
// цвет строки (C.default), поэтому в цветных сообщениях остальной текст не меняется
function num(s) {
  return s.replace(/\d+/g, (m) => C.lCyan + m + C.default);
}

// Единая точка отступа для промптов: 1 пробел перед каждым вопросом, цифры подсвечены
function ask(rl, prompt) {
  return rl.question(" " + num(prompt));
}

// Экранирование спецсимволов регулярок для безопасной сборки шаблонов из имени хоста
function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Видимая длина строки без ANSI-кодов — нужна для выравнивания колонок таблицы,
// в которых часть текста окрашена (красное «Нет»)
const ANSI_RE = /\x1b\[[0-9;]*m/g;

function visibleLength(s) {
  return s.replace(ANSI_RE, "").length;
}

// Дополняет строку пробелами до заданной видимой ширины (цвет не учитывается)
function padColored(s, width) {
  return s + " ".repeat(Math.max(0, width - visibleLength(s)));
}

// ---------- Баннер ----------

// Рамка с углами, но без боковых стоек, со сдвигом на 1 пробел от левого края.
// Внутри — две строки: заголовок с версией и английский подзаголовок.
// Обе центрируются относительно одной линии: видимая длина считается без
// ANSI-кодов (цветные строки собираются отдельно от отступов).
function buildBanner() {
  const title = " Плагин добавления и удаления виртуального хоста для XAMPP";
  const ver = "v0.6.1";
  const subtitle = " Plugin for adding/removing a virtual host to XAMPP";

  // Строки баннера: text — видимая длина, colored — строка с цветами
  const rows = [
    {
      text: `${title}  ${ver}`,
      colored: C.lCyan + title + C.default + "  " + C.yellow + ver + C.reset,
    },
    {
      text: subtitle,
      colored: C.default + subtitle + C.reset,
    },
  ];

  // Ширина линии — по самой длинной строке + запас по 3 пробела с каждой стороны
  const W = Math.max(...rows.map((r) => r.text.length)) + 6;
  const line = "─".repeat(W);

  // Каждая строка центрируется независимо: лишний символ при нечётной разнице — вправо
  const body = rows
    .map((r) => {
      const padLeft = Math.floor((W - r.text.length) / 2);
      const padRight = W - r.text.length - padLeft;
      return " " + " ".repeat(padLeft) + r.colored + " ".repeat(padRight);
    })
    .join("\n");

  const top = " " + C.lCyan + "┌" + line + "┐" + C.reset;
  const bottom = " " + C.lCyan + "└" + line + "┘" + C.reset;

  return "\n" + top + "\n" + body + "\n" + bottom + "\n";
}

function printBanner() {
  console.log(buildBanner());
}

// ---------- Сообщения ----------

const M = {
  ru: {
    langPrompt: "Русский - 1 | English - 2 : ",
    badLang: "Введите 1 или 2 | Enter 1 or 2",
    actionPrompt: "Добавить - 1 | Удалить - 2 : ",
    badAction: "Введите 1 или 2",
    notXampp: "Переместите файл vh.js в папку XAMPP и запустите его оттуда.",
    noHtdocs: "Папка htdocs не найдена в корне XAMPP.",
    listHeader: "Зарегистрированные хосты ( {n} )",
    colXampp: "XAMPP",
    colWindows: "Windows",
    noEntry: "Нет",
    noHosts: "Зарегистрированных хостов не найдено.",
    noHostsWin: "В файле hosts нет пользовательских записей.",
    askHost: "Введите название локального сайта, который создаёте: ",
    askHostRemove: "Введите название локального сайта, который хотите удалить: ",
    badHost: "Некорректное имя. Разрешены латинские буквы, цифры, точки и дефисы.",
    askDir: "Создать папку для нового проекта? Да - 1 | Нет - 2 : ",
    askDelDir: "Удалить папку проекта со всем содержимым? Нет - 1 | Удалить - 2 : ",
    confirmDelDir: "Подтвердите удаление каталога проекта: Да - 1 | Нет - 2 : ",
    badChoice: "Введите 1 или 2",
    allExists: "Такой хост уже есть в hosts и в конфиге Apache. Ничего не изменено.",
    existsHosts: "Хост уже есть в hosts — запись туда пропущена.",
    existsVhost: "Хост уже есть в httpd-vhosts.conf — запись туда пропущена.",
    askDisk: "Системный каталог Windows находится на диске 'C'? Да - 1 | Укажите букву диска: ",
    badDisk: "Некорректный диск. Введите одну латинскую букву диска, где установлен Windows.",
    dirCreated: "Папка htdocs/{h} создана.",
    dirFail: "Не удалось создать папку htdocs/{h}: {e}",
    hostsOk: "Данные добавлены в hosts.",
    hostsFail: "Не удалось записать в {p}. Причина: {e}. Запустите bat-файл от имени администратора.",
    vhostOk: "Виртуальный хост добавлен в httpd-vhosts.conf.",
    vhostFail: "Не удалось записать в {p}. Причина: {e}.",
    // Удаление
    folderDeleted: "Папка проекта htdocs/{h} удалена.",
    folderDeleteFail: "Не удалось удалить папку htdocs/{h}: {e}",
    folderKept: "Папка проекта сохранена. Удалены только записи хостов.",
    notInHosts: "Записи для {h} в hosts не найдены.",
    notInVhost: "Записи для {h} в httpd-vhosts.conf не найдены.",
    nothingFound: "Хост {h} не найден ни в hosts, ни в httpd-vhosts.conf. Удалять нечего.",
    hostsRemoved: "Данные для {h} удалены из hosts.",
    hostsRemoveFail: "Не удалось изменить {p}. Причина: {e}. Запустите bat-файл от имени администратора.",
    vhostRemoved: "Виртуальный хост {h} удалён из httpd-vhosts.conf.",
    vhostRemoveFail: "Не удалось изменить {p}. Причина: {e}.",
    flushOk: "DNS-кэш очищен (ipconfig /flushdns).",
    flushFail: "Не удалось выполнить ipconfig /flushdns. Выполните её вручную от имени администратора.",
    doneAdd: "Готово! Перезапустите Apache. Если сайт не открывается — выполните: ipconfig /flushdns",
    doneRemove: "Готово! Перезапустите Apache. Если сайт всё ещё открывается — выполните: ipconfig /flushdns",
  },
  en: {
    langPrompt: "Русский - 1 | English - 2 : ",
    badLang: "Enter 1 or 2",
    actionPrompt: "Add - 1 | Remove - 2 : ",
    badAction: "Enter 1 or 2",
    notXampp: "Move the file vh.js to the XAMPP folder and run it from there.",
    noHtdocs: "The htdocs folder was not found in the XAMPP root.",
    listHeader: "Registered hosts ( {n} )",
    colXampp: "XAMPP",
    colWindows: "Windows",
    noEntry: "No",
    noHosts: "No registered hosts found.",
    noHostsWin: "No custom entries found in the hosts file.",
    askHost: "Enter the name of the local site: ",
    askHostRemove: "Enter the name of the local site to remove: ",
    badHost: "Invalid name. Allowed: Latin letters, digits, dots and hyphens.",
    askDir: "Create a folder for the new project? Yes - 1 | No - 2 : ",
    askDelDir: "Delete the project folder with all its contents? No - 1 | Delete - 2 : ",
    confirmDelDir: "Confirm deletion of the project directory: Yes - 1 | No - 2 : ",
    badChoice: "Enter 1 or 2",
    allExists: "This host is already present in hosts and the Apache config. Nothing changed.",
    existsHosts: "Host already present in hosts — appending there skipped.",
    existsVhost: "Host already present in httpd-vhosts.conf — appending there skipped.",
    askDisk: "Is the Windows system directory on the 'C' drive? Yes - 1 | Enter the drive letter: ",
    badDisk: "Invalid drive. Enter a single letter of the drive where Windows is installed.",
    dirCreated: "Folder htdocs/{h} created.",
    dirFail: "Failed to create folder htdocs/{h}: {e}",
    hostsOk: "Data added to the hosts file.",
    hostsFail: "Failed to write to {p}. Reason: {e}. Run the bat file as administrator.",
    vhostOk: "Virtual host added to httpd-vhosts.conf.",
    vhostFail: "Failed to write to {p}. Reason: {e}.",
    // Removal
    folderDeleted: "Project folder htdocs/{h} removed.",
    folderDeleteFail: "Failed to remove folder htdocs/{h}: {e}",
    folderKept: "Project folder kept. Only host entries were removed.",
    notInHosts: "No entries for {h} found in hosts.",
    notInVhost: "No entries for {h} found in httpd-vhosts.conf.",
    nothingFound: "Host {h} was not found in hosts or httpd-vhosts.conf. Nothing to remove.",
    hostsRemoved: "Entries for {h} removed from hosts.",
    hostsRemoveFail: "Failed to modify {p}. Reason: {e}. Run the bat file as administrator.",
    vhostRemoved: "Virtual host {h} removed from httpd-vhosts.conf.",
    vhostRemoveFail: "Failed to modify {p}. Reason: {e}.",
    flushOk: "DNS cache flushed (ipconfig /flushdns).",
    flushFail: "Could not run ipconfig /flushdns. Run it manually as administrator.",
    doneAdd: "Done! Restart Apache. If the site does not open, run: ipconfig /flushdns",
    doneRemove: "Done! Restart Apache. If the site still opens, run: ipconfig /flushdns",
  },
};

function t(lang, key, vars = {}) {
  let s = M[lang][key];
  for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, v);
  return s;
}

// ---------- Генерация данных ----------

function buildHostsData(host) {
  return `\r\n127.0.0.1 ${host}\r\n127.0.0.1 www.${host}\r\n`;
}

function buildVhostData(host, docRoot) {
  return "\r\n<VirtualHost *:80>\r\n" +
    `    ServerAdmin webmaster@${host}\r\n` +
    `    DocumentRoot "${docRoot}"\r\n` +
    `    ServerName ${host}\r\n` +
    `    ServerAlias www.${host}\r\n` +
    `    ErrorLog "logs/${host}-error.log"\r\n` +
    `    CustomLog "logs/${host}-access.log" common\r\n` +
    "</VirtualHost>\r\n";
}

// Строка hosts-записи для этого хоста: 127.0.0.1 host или 127.0.0.1 www.host
function hostsLineRe(host) {
  return new RegExp(
    `^\\s*127\\.0\\.0\\.1\\s+(?:www\\.)?${escapeRegExp(host)}\\s*$`,
    "mi"
  );
}

// Блок vhosts с этим хостом ищем по ServerName (ServerAlias удаляется вместе с блоком)
function vhostBlockRe(host) {
  return new RegExp(
    `\\bServerName\\s+(?:www\\.)?${escapeRegExp(host)}\\b`,
    "i"
  );
}

// ---------- Добавление: проверки ----------

function checkHostsEntry(hostsPath, host) {
  try {
    return hostsLineRe(host).test(fs.readFileSync(hostsPath, "utf8"));
  } catch {
    return false;
  }
}

function checkVhostBlock(vhostPath, host) {
  try {
    return vhostBlockRe(host).test(fs.readFileSync(vhostPath, "utf8"));
  } catch {
    return false;
  }
}

// ---------- Удаление записей ----------

// Построчный фильтр: убирает 127.0.0.1 <host> и 127.0.0.1 www.<host>.
// Возвращает true, если файл был изменён; false — записей не было (файл не трогаем).
function removeHostsEntries(hostsPath, host) {
  const re = hostsLineRe(host);
  let content;
  try {
    content = fs.readFileSync(hostsPath, "utf8");
  } catch {
    return false;
  }
  if (!re.test(content)) return false;
  const filtered = content
    .split(/\r\n|\n/)
    .filter((line) => !re.test(line))
    .join("\r\n");
  fs.writeFileSync(hostsPath, filtered, "utf8");
  return true;
}

// Вырезает все блоки <VirtualHost ...>...</VirtualHost>, где ServerName совпадает
// с именем хоста. Возвращает true, если файл был изменён; false — блоков не было.
function removeVhostBlock(vhostPath, host) {
  const re = vhostBlockRe(host);
  let content;
  try {
    content = fs.readFileSync(vhostPath, "utf8");
  } catch {
    return false;
  }

  // Разрезаем файл по началу каждого блока <VirtualHost: кусок до первого блока
  // — служебный текст (комментарии, NameVirtualHost), остальные — сами блоки
  const chunks = content.split(/(?=^\s*<VirtualHost\b)/m);
  const isHostChunk = (chunk) => chunk.includes("<VirtualHost") && re.test(chunk);

  if (!chunks.some(isHostChunk)) return false;
  fs.writeFileSync(vhostPath, chunks.filter((c) => !isHostChunk(c)).join(""), "utf8");
  return true;
}

// ---------- Список зарегистрированных хостов ----------

// Парсит httpd-vhosts.conf и возвращает имена хостов из активных (не закомментированных)
// блоков <VirtualHost ...>. Строки, начинающиеся с #, пропускаются: закомментированный
// пример-блок из стандартного конфига не попадает в список. ServerName берётся только
// из незакомментированных строк — "# ServerName dummy-host..." игнорируется.
function getRegisteredHosts(vhostPath) {
  let lines;
  try {
    lines = fs.readFileSync(vhostPath, "utf8").split(/\r\n|\n/);
  } catch {
    return [];
  }

  const hosts = [];
  let inBlock = false;
  let nameFound = false;

  for (const line of lines) {
    if (!inBlock) {
      // Активное открытие блока: <VirtualHost ...> без # в начале строки
      if (/^\s*<VirtualHost\b/.test(line)) {
        inBlock = true;
        nameFound = false;
      }
      continue;
    }

    // Внутри блока: имя берём из первой незакомментированной строки ServerName
    if (!nameFound) {
      const m = line.match(/^\s*ServerName\s+(\S+)/);
      if (m) {
        hosts.push(m[1].replace(/#.*$/, "").trim().toLowerCase());
        nameFound = true;
      }
    }

    if (/^\s*<\/VirtualHost>/.test(line)) inBlock = false;
  }

  // На случай дубликатов (один и тот же хост прописан дважды)
  return [...new Set(hosts)];
}

// Читает файл hosts с учётом кодировки: системный hosts иногда хранится в
// UTF-16 LE (BOM FF FE). Чтение такого файла как utf8 дало бы мусор.
function readHostsFile(hostsPath) {
  const buf = fs.readFileSync(hostsPath);
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    return buf.toString("utf16le");
  }
  return buf.toString("utf8");
}

// Парсит Windows-файл hosts: незакомментированные записи. localhost и www.*
// исключаются — иначе у каждого хоста появился бы «двойник» и сверка
// с конфигом XAMPP всегда показывала бы расхождение.
function getWindowsHosts(hostsPath) {
  let content;
  try {
    content = readHostsFile(hostsPath);
  } catch {
    return [];
  }

  const hosts = new Set();

  for (const rawLine of content.split(/\r\n|\n/)) {
    // Часть строки после # — комментарий
    const line = rawLine.split("#")[0].trim();
    if (!line) continue;

    const parts = line.split(/\s+/);
    if (parts.length < 2) continue;

    const host = parts[parts.length - 1].toLowerCase();
    if (host === "localhost" || host.startsWith("www.")) continue;
    hosts.add(host);
  }

  return [...hosts];
}

// ---------- Сводная таблица: XAMPP | Windows ----------

// Заголовок с количеством уникальных хостов (цифра подсвечена), полоса,
// шапка колонок, строки: в левой колонке — хосты из httpd-vhosts.conf,
// в правой — из hosts. Отсутствующий с одной из сторон — красное «Нет».
// Сверка на идентичность без учёта регистра (оба списка уже в нижнем регистре).
function printHostsTable(msg, vhostPath, hostsPath) {
  const vHosts = getRegisteredHosts(vhostPath);
  const wHosts = getWindowsHosts(hostsPath);

  print("");

  if (vHosts.length === 0 && wHosts.length === 0) {
    print(msg("noHosts"), C.lYellow);
    return;
  }
  if (vHosts.length === 0) print(msg("noHosts"), C.lYellow);
  if (wHosts.length === 0) print(msg("noHostsWin"), C.lYellow);

  // Объединение и сортировка: ключи уникальны, всё в нижнем регистре
  const keys = [...new Set([...vHosts, ...wHosts])].sort();

  const col1 = Math.max(msg("colXampp").length, ...keys.map((k) => k.length)) + 4;
  const col2 = Math.max(msg("colWindows").length, ...keys.map((k) => k.length));
  const barWidth = col1 + col2;

  // Красное «Нет» как фрагмент строки: цвет включается и возвращается к базовому
  const noRed = C.lRed + msg("noEntry") + C.default;

  print(num(msg("listHeader", { n: keys.length })));
  printBar(barWidth);
  print(padColored(msg("colXampp"), col1) + msg("colWindows"));
  printBar(barWidth);

  for (const key of keys) {
    const left = vHosts.includes(key) ? key : noRed;
    const right = wHosts.includes(key) ? key : noRed;
    print(padColored(left, col1) + right);
  }

  printBar(barWidth);
}

// ---------- Проверки окружения ----------

function checkXampp(msg) {
  if (!fs.existsSync(path.join(SCRIPT_DIR, "apache", "conf", "extra"))) {
    print(msg("notXampp"), C.lRed);
    process.exit(1);
  }
  const htdocs = path.join(SCRIPT_DIR, "htdocs");
  if (!fs.existsSync(htdocs)) {
    print(msg("noHtdocs"), C.lRed);
    process.exit(1);
  }
  return {
    vhostPath: path.join(SCRIPT_DIR, "apache", "conf", "extra", "httpd-vhosts.conf"),
    htdocs,
  };
}

// ---------- Ввод с валидацией ----------

async function pickLang(rl) {
  while (true) {
    const answer = (await ask(rl, M.ru.langPrompt)).trim();
    if (answer === "1") return "ru";
    if (answer === "2") return "en";
    print(num(M.ru.badLang), C.lRed);
  }
}

// Универсальный выбор из двух вариантов: «первый - 1 | второй - 2»
async function pickTwo(rl, prompt, msg, badKey) {
  while (true) {
    const answer = (await ask(rl, prompt)).trim();
    if (answer === "1") return 1;
    if (answer === "2") return 2;
    print(num(msg(badKey)), C.lRed);
  }
}

async function pickHost(rl, msg, prompt) {
  while (true) {
    const host = (await ask(rl, prompt)).trim().toLowerCase();
    if (HOST_RE.test(host)) return host;
    print(msg("badHost"), C.lRed);
  }
}

async function pickDisk(rl, msg) {
  while (true) {
    const answer = (await ask(rl, msg("askDisk"))).trim();
    if (answer === "1") return "C";
    if (DISK_RE.test(answer)) {
      const candidate = `${answer.toUpperCase()}:\\Windows\\System32\\drivers\\etc\\hosts`;
      if (fs.existsSync(candidate)) return answer.toUpperCase();
    }
    print(msg("badDisk"), C.lRed);
  }
}

// hosts на C:, если он там есть; иначе — вопрос о букве диска с проверкой пути
async function resolveHostsPath(rl, msg) {
  return fs.existsSync(HOSTS_FALLBACK)
    ? HOSTS_FALLBACK
    : `${await pickDisk(rl, msg)}:\\Windows\\System32\\drivers\\etc\\hosts`;
}

// ---------- Автоочистка DNS-кэша ----------

function flushDns(msg) {
  return new Promise((resolve) => {
    // shell: true безопасен — команда фиксированная, без пользовательского ввода
    exec("ipconfig /flushdns", { windowsHide: true }, (error) => {
      if (error) {
        print(msg("flushFail"), C.lYellow);
      } else {
        print(msg("flushOk"), C.lGreen);
      }
      resolve();
    });
  });
}

// ---------- Сценарий: добавить ----------

async function addFlow(rl, msg, paths, hostsPath) {
  const host = await pickHost(rl, msg, msg("askHost"));
  print("------------------------");

  const needDir = (await pickTwo(rl, msg("askDir"), msg, "badChoice")) === 1;

  // Создание папки проекта — до записей, чтобы ошибка всплыла сразу
  const projectDir = path.join(paths.htdocs, host);
  if (needDir && !fs.existsSync(projectDir)) {
    try {
      fs.mkdirSync(projectDir, { recursive: true });
      print(msg("dirCreated", { h: host }), C.lGreen);
    } catch (e) {
      print(msg("dirFail", { h: host, e: e.message }), C.lRed);
    }
  }

  const inHosts = checkHostsEntry(hostsPath, host);
  const inVhost = checkVhostBlock(paths.vhostPath, host);

  if (inHosts && inVhost) {
    print(msg("allExists"), C.lYellow);
    return;
  }
  if (inHosts) print(msg("existsHosts"), C.lYellow);
  if (inVhost) print(msg("existsVhost"), C.lYellow);

  print("------------------------");

  let changed = false;

  // Запись в hosts
  if (!inHosts) {
    try {
      fs.appendFileSync(hostsPath, buildHostsData(host), "utf8");
      print(msg("hostsOk"), C.lGreen);
      changed = true;
    } catch (e) {
      print(msg("hostsFail", { p: hostsPath, e: e.message }), C.lRed);
    }
  }

  // Запись в конфиг Apache
  if (!inVhost) {
    const docRoot = path.join(paths.htdocs, host);
    try {
      fs.appendFileSync(paths.vhostPath, buildVhostData(host, docRoot), "utf8");
      print(msg("vhostOk"), C.lGreen);
      changed = true;
    } catch (e) {
      print(msg("vhostFail", { p: paths.vhostPath, e: e.message }), C.lRed);
    }
  }

  print("------------------------");

  // Очистка DNS-кэша — только если что-то реально добавили
  if (changed) {
    await flushDns(msg);
  }

  print(msg("doneAdd"), C.lBlue);
}

// ---------- Сценарий: удалить ----------

async function removeFlow(rl, msg, paths, hostsPath) {
  const host = await pickHost(rl, msg, msg("askHostRemove"));
  print("------------------------");

  // Папка проекта: спрашиваем только если она существует.
  // Удаление — в два шага: выбор действия и подтверждение.
  const projectDir = path.join(paths.htdocs, host);
  if (fs.existsSync(projectDir) && fs.statSync(projectDir).isDirectory()) {
    const delDir = (await pickTwo(rl, msg("askDelDir"), msg, "badChoice")) === 2;

    if (delDir) {
      // Подтверждение: Да - 1 удаляет папку, Нет - 2 оставляет её
      const confirmed = (await pickTwo(rl, msg("confirmDelDir"), msg, "badChoice")) === 1;

      if (confirmed) {
        try {
          fs.rmSync(projectDir, { recursive: true, force: true });
          print(msg("folderDeleted", { h: host }), C.lGreen);
        } catch (e) {
          print(msg("folderDeleteFail", { h: host, e: e.message }), C.lRed);
        }
      } else {
        print(msg("folderKept"), C.lYellow);
      }
    }
  }

  // Проверки: что реально есть в hosts и в конфиге Apache
  const inHosts = checkHostsEntry(hostsPath, host);
  const inVhost = checkVhostBlock(paths.vhostPath, host);

  // Ничего не найдено ни в hosts, ни в конфиге — сообщаем и выходим без итога
  if (!inHosts && !inVhost) {
    print(msg("nothingFound", { h: host }), C.lYellow);
    return;
  }
  if (!inHosts) print(msg("notInHosts", { h: host }), C.lYellow);
  if (!inVhost) print(msg("notInVhost", { h: host }), C.lYellow);

  print("------------------------");

  let changed = false;

  // Удаление из hosts
  if (inHosts) {
    try {
      removeHostsEntries(hostsPath, host);
      print(msg("hostsRemoved", { h: host }), C.lGreen);
      changed = true;
    } catch (e) {
      print(msg("hostsRemoveFail", { p: hostsPath, e: e.message }), C.lRed);
    }
  }

  // Удаление из конфига Apache
  if (inVhost) {
    try {
      removeVhostBlock(paths.vhostPath, host);
      print(msg("vhostRemoved", { h: host }), C.lGreen);
      changed = true;
    } catch (e) {
      print(msg("vhostRemoveFail", { p: paths.vhostPath, e: e.message }), C.lRed);
    }
  }

  print("------------------------");

  // Очистка DNS-кэша — только если что-то реально удалили
  if (changed) {
    await flushDns(msg);
  }

  print(msg("doneRemove"), C.lBlue);
}

// ---------- Основной сценарий ----------

async function main() {
  printBanner();

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

  const lang = await pickLang(rl);
  const msg = (key, vars = {}) => t(lang, key, vars);

  const paths = checkXampp(msg);

  // hostsPath определяется один раз на всю сессию и переиспользуется
  // в статистике и обоих сценариях — вопрос о диске не повторяется
  const hostsPath = await resolveHostsPath(rl, msg);

  // Сводная таблица зарегистрированных хостов до выбора действия
  // (пустая строка перед заголовком печатается внутри printHostsTable)
  printHostsTable(msg, paths.vhostPath, hostsPath);

  // Добавить - 1 | Удалить - 2
  const action = await pickTwo(rl, msg("actionPrompt"), msg, "badAction");

  if (action === 1) {
    await addFlow(rl, msg, paths, hostsPath);
  } else {
    await removeFlow(rl, msg, paths, hostsPath);
  }

  rl.close();
}

main().catch((e) => {
  print(`Unexpected error: ${e.message}`, C.lRed);
  process.exitCode = 1;
});
