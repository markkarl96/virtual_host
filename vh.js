"use strict";

/*
 * vh.js — плагин добавления нового виртуального хоста для локального XAMPP.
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

// Единая точка отступа для промптов: 1 пробел перед каждым вопросом
function ask(rl, prompt) {
  return rl.question(" " + prompt);
}

// ---------- Баннер ----------

// Рамка с углами, но без боковых стоек, со сдвигом на 1 пробел от левого края.
// Внутри — две строки: заголовок с версией и английский подзаголовок.
// Обе центрируются относительно одной линии: видимая длина считается без
// ANSI-кодов (цветные строки собираются отдельно от отступов).
function buildBanner() {
  const title = " Плагин добавления виртуального хоста для XAMPP";
  const ver = "v0.3.2";
  const subtitle = " Plugin for adding a virtual host to XAMPP";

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
    badLang: "Введите 1 или | or 2",
    notXampp: "Переместите файл vh.js в папку XAMPP и запустите его оттуда.",
    noHtdocs: "Папка htdocs не найдена в корне XAMPP.",
    askHost: "Введите название локального сайта, который создаёте: ",
    badHost: "Некорректное имя. Разрешены латинские буквы, цифры, точки и дефисы.",
    askDir: "Создать папку для нового проекта? Да - 1 | Нет - 2 : ",
    badChoice: "Введите 1 или 2.",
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
    flushOk: "DNS-кэш очищен (ipconfig /flushdns).",
    flushFail: "Не удалось выполнить ipconfig /flushdns. Выполните её вручную от имени администратора.",
    done: "Готово! Перезапустите Apache. Если сайт не открывается — выполните: ipconfig /flushdns",
  },
  en: {
    langPrompt: "Русский - 1 | English - 2 : ",
    badLang: "Enter 1 or 2.",
    notXampp: "Move the file vh.js to the XAMPP folder and run it from there.",
    noHtdocs: "The htdocs folder was not found in the XAMPP root.",
    askHost: "Enter the name of the local site: ",
    badHost: "Invalid name. Allowed: Latin letters, digits, dots and hyphens.",
    askDir: "Create a folder for the new project? Yes - 1 | No - 2 : ",
    badChoice: "Enter 1 or 2.",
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
    flushOk: "DNS cache flushed (ipconfig /flushdns).",
    flushFail: "Could not run ipconfig /flushdns. Run it manually as administrator.",
    done: "Done! Restart Apache. If the site does not open, run: ipconfig /flushdns",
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

// Читает файл и проверяет, есть ли подстрока; несуществующий файл — «не содержит»
function fileContains(filePath, needle) {
  try {
    return fs.readFileSync(filePath, "utf8").includes(needle);
  } catch {
    return false;
  }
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
    print(M.ru.badLang, C.lRed);
  }
}

async function pickYesNo(rl, msg) {
  while (true) {
    const answer = (await ask(rl, msg("askDir"))).trim();
    if (answer === "1") return true;
    if (answer === "2") return false;
    print(msg("badChoice"), C.lRed);
  }
}

async function pickHost(rl, msg) {
  while (true) {
    const host = (await ask(rl, msg("askHost"))).trim().toLowerCase();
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

// ---------- Основной сценарий ----------

async function main() {
  printBanner();

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

  const lang = await pickLang(rl);
  const msg = (key, vars = {}) => t(lang, key, vars);

  const { vhostPath, htdocs } = checkXampp(msg);

  const host = await pickHost(rl, msg);
  print("------------------------");

  const needDir = await pickYesNo(rl, msg);

  // Создание папки проекта — до записей, чтобы ошибка всплыла сразу
  const projectDir = path.join(htdocs, host);
  if (needDir && !fs.existsSync(projectDir)) {
    try {
      fs.mkdirSync(projectDir, { recursive: true });
      print(msg("dirCreated", { h: host }), C.lGreen);
    } catch (e) {
      print(msg("dirFail", { h: host, e: e.message }), C.lRed);
    }
  }

  const hostsPath = fs.existsSync(HOSTS_FALLBACK)
    ? HOSTS_FALLBACK
    : `${await pickDisk(rl, msg)}:\\Windows\\System32\\drivers\\etc\\hosts`;

  const inHosts = fileContains(hostsPath, `127.0.0.1 ${host}`);
  const inVhost = fileContains(vhostPath, `ServerName ${host}`);

  if (inHosts && inVhost) {
    print(msg("allExists"), C.lYellow);
    rl.close();
    return;
  }
  if (inHosts) print(msg("existsHosts"), C.lYellow);
  if (inVhost) print(msg("existsVhost"), C.lYellow);

  print("------------------------");

  // Запись в hosts
  if (!inHosts) {
    try {
      fs.appendFileSync(hostsPath, buildHostsData(host), "utf8");
      print(msg("hostsOk"), C.lGreen);
    } catch (e) {
      print(msg("hostsFail", { p: hostsPath, e: e.message }), C.lRed);
    }
  }

  // Запись в конфиг Apache
  if (!inVhost) {
    const docRoot = path.join(htdocs, host);
    try {
      fs.appendFileSync(vhostPath, buildVhostData(host, docRoot), "utf8");
      print(msg("vhostOk"), C.lGreen);
    } catch (e) {
      print(msg("vhostFail", { p: vhostPath, e: e.message }), C.lRed);
    }
  }

  print("------------------------");

  // Автоочистка DNS-кэша: выполняем только если что-то реально добавили
  if (!inHosts || !inVhost) {
    await flushDns(msg);
  }

  print(msg("done"), C.lBlue);

  rl.close();
}

main().catch((e) => {
  print(`Unexpected error: ${e.message}`, C.lRed);
  process.exitCode = 1;
});
