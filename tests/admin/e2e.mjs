// Browser walkthrough of the admin app against the in-memory Supabase mock.
// Usage: node tests/admin/e2e.mjs [screenshotDir]
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// CommonJS require resolves globally installed Playwright too (NODE_PATH).
const { chromium } = createRequire(import.meta.url)('playwright');

const here = dirname(fileURLToPath(import.meta.url));
const adminDir = resolve(here, '../../admin');
const shots = process.argv[2] || here;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
                '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

const server = createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const file = join(adminDir, path.endsWith('/') ? `${path}index.html` : path);
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' });
    res.end(body);
  } catch {
    res.writeHead(404); res.end();
  }
}).listen(0);
const base = `http://127.0.0.1:${server.address().port}/`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });

// Children and PCs live under Settings now.
async function openSetup(name) {
  await page.getByRole('link', { name: 'Настройки', exact: true }).click();
  await page.locator('.nav-row', { hasText: name }).click();
  await page.locator('.back-link').waitFor();
}
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error' && !/Invalid login|user not found/.test(m.text())) errors.push(`console: ${m.text()}`); });
await page.route('https://cdn.jsdelivr.net/**', async (route) => route.fulfill({
  contentType: 'text/javascript', body: await readFile(join(here, 'mock-supabase.js')),
}));

const step = (name) => console.log(`ok   ${name}`);
const fail = (msg) => { throw new Error(`FAIL: ${msg}`); };
const store = () => page.evaluate(() => window.__store);

// ---------- login ----------
await page.goto(base);
await page.getByLabel('Email').fill('admin@pc.home');
await page.getByLabel('Пароль').fill('wrong');
await page.getByRole('button', { name: 'Войти' }).click();
await page.getByText('Неверный email или пароль').waitFor();
step('wrong password shows error');
await page.screenshot({ path: `${shots}/01-login.png` });

await page.getByLabel('Пароль').fill('secret');
await page.getByRole('button', { name: 'Войти' }).click();
await page.getByRole('heading', { name: 'Главная' }).waitFor();
await page.getByText('Добавь детей: ⚙ Настройки → Дети.').waitFor();
step('login lands on home with no requests');
await openSetup('Компьютеры');
await page.getByRole('heading', { name: 'Компьютеры' }).waitFor();

// ---------- devices before children ----------
await page.getByText('Онлайн').waitFor();
await page.getByText('Часы ПК сбиты на 7 мин').waitFor();
await page.getByText(/Ждёт установки · код до/).waitFor();
step('device status and flags render');
await page.screenshot({ path: `${shots}/02-devices.png`, fullPage: true });

// ---------- children ----------
await openSetup('Дети');
await page.getByText('Пока никого нет.').waitFor();
for (const [name, emoji] of [['Миша', '🦊'], ['Аня', '']]) {
  await page.getByRole('button', { name: '+ Добавить ребёнка' }).click();
  await page.getByLabel('Имя').fill(name);
  if (emoji) await page.getByLabel('Эмодзи (необязательно)').fill(emoji);
  await page.getByRole('radio').nth(name === 'Аня' ? 3 : 0).click();
  await page.getByRole('button', { name: 'Сохранить' }).click();
  await page.getByRole('button', { name: `Изменить: ${name}` }).waitFor();
}
if ((await store()).children.length !== 2) fail('two children stored');
step('children added');
await page.screenshot({ path: `${shots}/03-children.png` });

// rename + delete roundtrip
await page.getByRole('button', { name: 'Изменить: Аня' }).click();
await page.getByLabel('Имя').fill('Анна');
await page.getByRole('button', { name: 'Сохранить' }).click();
await page.getByRole('button', { name: 'Изменить: Анна' }).waitFor();
step('child renamed');

// ---------- bind account ----------
await openSetup('Компьютеры');
if ((await page.getByLabel(/papa/).inputValue()) !== '') fail('reviewed account shows "no limits"');
if ((await page.getByLabel(/misha/).inputValue()) !== '__new') fail('new account asks for a choice');
await page.getByText('Есть непривязанная учётка').waitFor();
await page.getByLabel(/misha/).selectOption({ label: 'Миша' });
await page.getByText('Учётка привязана').waitFor();
await page.waitForFunction(() => !document.body.innerText.includes('Есть непривязанная учётка'));
{
  const s = await store();
  const misha = s.children.find((c) => c.name === 'Миша');
  if (s.device_accounts.find((a) => a.windows_user === 'misha').child_id !== misha.id) fail('account bound');
}
step('account bound to child');

// ---------- add device ----------
await page.getByRole('button', { name: '+ Добавить компьютер' }).click();
await page.getByLabel('Название').fill('Комп Ани');
await page.getByRole('button', { name: 'Сохранить' }).click();
const code = await page.locator('.code').textContent();
if (!/^[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(code)) fail(`code format: ${code}`);
step(`device added, code ${code}`);
await page.screenshot({ path: `${shots}/04-device-code.png` });
await page.getByRole('button', { name: 'Готово' }).click();

// menu: disable with confirm
await page.getByRole('group').filter({ hasText: '⋯' }).first();
await page.getByLabel('Действия: Комп в детской').click();
await page.getByRole('button', { name: 'Отключить' }).click();
await page.getByRole('dialog').getByRole('button', { name: 'Отключить' }).click();
await page.getByText('Отключён', { exact: true }).first().waitFor();
if ((await store()).devices[0].is_enabled !== false) fail('device disabled');
step('device disabled via menu + confirm');
await page.screenshot({ path: `${shots}/05-devices-after.png`, fullPage: true });

await page.getByLabel('Действия: Комп в детской').click();
await page.getByRole('button', { name: 'Обновить сейчас' }).click();
await page.getByText(/ПК проверит обновление/).waitFor();
if (!(await store()).devices[0].update_requested_at) fail('update requested');
step('update now');
await page.getByLabel('Действия: Комп в детской').click();
await page.getByRole('button', { name: 'Выключить автообновление' }).click();
await page.getByText('Автообновление выключено', { exact: true }).waitFor();
if ((await store()).devices[0].auto_update !== false) fail('auto update switched off');
step('auto update toggle');

// remote log: request, PC answers, open it
await page.getByLabel('Действия: Комп в детской').click();
await page.getByRole('button', { name: 'Прислать журнал' }).click();
await page.getByText(/Журнал: ждём ПК/).waitFor();
if (!(await store()).devices[0].logs_requested_at) fail('log requested');
await page.evaluate(() => {
  const s = window.__store;
  s.devices[0].logs_requested_at = null;
  s.device_logs.push({ id: 7, device_id: s.devices[0].id, uploaded_at: new Date().toISOString(), size_bytes: 2048,
    content: '===== guard-20261122.log =====\n22:07:28 WRN LogonBlocker: Sign-in of nicya denied' });
});
await page.getByText(/Журнал от .* · 2 КБ/).waitFor({ timeout: 15000 });
await page.getByRole('button', { name: 'Открыть' }).click();
await page.getByRole('dialog').getByText(/Sign-in of nicya denied/).waitFor();
await page.screenshot({ path: `${shots}/05b-device-log.png`, fullPage: true });
await page.getByRole('dialog').getByRole('button', { name: 'Готово' }).click();
step('remote log request + view');


// ---------- security ----------
await page.getByText('Заблокирован после вмешательства').first().waitFor();
await page.getByText('Конфиг восстановлен').waitFor();
step('device shows tamper state');
if ((await page.locator('#security-badge').textContent()) !== '2') fail('security badge shows 2 unread');
await page.getByRole('link', { name: /Защита/ }).click();
await page.getByRole('heading', { name: 'Безопасность' }).waitFor();
await page.getByText('Удалены файлы программы (регистрация, настройки и учёт) — восстановлены').waitFor();
await page.getByText('Изменён часовой пояс: W. Europe Standard Time → Hawaiian Standard Time').waitFor();
if (await page.getByText('Значок в трее закрыт больше 5 минут').count()) fail('handled event hidden under "Новые"');
step('security feed shows unread events');
await page.screenshot({ path: `${shots}/14-security.png`, fullPage: true });

await page.getByRole('button', { name: /^Прочитано: Изменён часовой пояс/ }).click();
await page.locator('[data-event="2"]').waitFor({ state: 'detached' });
if (!(await store()).tamper_events.find((e) => e.id === 2).handled_at) fail('event marked handled');
await page.getByRole('button', { name: 'Все', exact: true }).click();
await page.getByText('Значок в трее закрыт больше 5 минут').waitFor();
step('mark one handled, show all');

await page.getByRole('button', { name: 'Разблокировать' }).click();
await page.getByRole('dialog').getByRole('button', { name: 'Разблокировать' }).click();
await page.getByText('Все компьютеры в порядке').waitFor();
if ((await store()).devices[0].tamper_locked_since !== null) fail('tamper lock cleared');
step('tamper lock cleared');

await page.getByText('Только оповещать').click();
await page.getByText('Только оповещения').waitFor();
if ((await store()).settings[0].tamper_action !== 'notify') fail('tamper action saved');
step('tamper action switched to notify');

await page.getByRole('button', { name: 'Прочитать все' }).click();
await page.getByText('Отмечено').waitFor();
await page.waitForFunction(() => document.getElementById('security-badge').hidden);
step('mark all read clears badge');

// ---------- time requests ----------
await page.evaluate(() => {
  const s = window.__store;
  const misha = s.children.find((c) => c.name === 'Миша');
  const anna = s.children.find((c) => c.name === 'Анна');
  const ago = (m) => new Date(Date.now() - m * 60e3).toISOString();
  s.time_requests.push(
    { id: 1, child_id: misha.id, device_id: s.devices[0].id, minutes: 30, reason: 'доиграть катку', status: 'pending', created_at: ago(2) },
    { id: 2, child_id: anna.id, device_id: s.devices[0].id, minutes: 20, reason: null, status: 'pending', created_at: ago(1) });
});
await page.getByRole('link', { name: /Главная/ }).click();
await page.getByText('Миша просит 30 мин').waitFor();
await page.getByText('«доиграть катку»').waitFor();
await page.screenshot({ path: `${shots}/08-requests.png`, fullPage: true });
{
  const card = page.locator('li.request', { hasText: 'Миша' });
  await card.getByRole('button', { name: 'Подтвердить +30 мин' }).waitFor(); // defaults to the asked amount
  await card.getByRole('button', { name: '60 минут' }).click();
  await card.getByRole('button', { name: '15 минут' }).click();
  await card.getByRole('button', { name: 'Подтвердить +15 мин' }).click();
}
await page.getByText('Миша: открыто на 15 мин').waitFor();
await page.locator('li.request', { hasText: 'Анна' }).getByRole('button', { name: 'Отклонить' }).click();
await page.locator('li.request').first().waitFor({ state: 'detached' });
await page.getByText('добавлено 15').waitFor();
{
  const s = await store();
  if (s.bonuses.length !== 1 || s.bonuses[0].minutes !== 15) fail('approve creates bonus with chosen amount');
  if (s.time_requests.find((r) => r.id === 2).status !== 'denied') fail('deny');
}
if (await page.locator('main').evaluate((m) => /\bnull\b|undefined/.test(m.innerText))) fail('stray null/undefined text');
step('requests approved and denied');
await page.screenshot({ path: `${shots}/09-requests-after.png`, fullPage: true });

// ---------- locked by default (per child) ----------
for (const name of ['Миша', 'Анна']) {
  await openSetup('Дети');
  await page.getByRole('button', { name: `Изменить: ${name}` }).click();
  await page.getByRole('switch').check();
  await page.getByRole('button', { name: 'Сохранить' }).click();
  await page.getByText(`${name} · закрыт по умолчанию`).waitFor();
}
await page.getByRole('link', { name: /Главная/ }).click();
const mishaCard = page.locator('.child-card[data-child="Миша"]');
const annaCard = page.locator('.child-card[data-child="Анна"]');
await mishaCard.getByText('Доступ закрыт').waitFor();
await page.evaluate(() => {
  const s = window.__store;
  const anna = s.children.find((c) => c.name === 'Анна');
  s.time_requests.push({ id: 3, child_id: anna.id, device_id: s.devices[0].id, kind: 'unlock', minutes: 5,
    reason: 'уроки сделала', status: 'pending', created_at: new Date().toISOString() });
});
await page.getByRole('button', { name: 'Обновить' }).click();
await page.getByText('Анна просит открыть доступ').waitFor();
await page.screenshot({ path: `${shots}/10-access.png`, fullPage: true });
await mishaCard.getByRole('button', { name: 'Открыть доступ' }).click();
await page.getByText('Миша: доступ открыт').waitFor();
await page.locator('li.request', { hasText: 'Анна' }).getByRole('button', { name: 'Открыть доступ' }).click();
await page.getByText('Анна: доступ открыт').waitFor();
await annaCard.getByText('Доступ открыт').waitFor();
if ((await store()).day_unlocks.length !== 2) fail('two day unlocks');
await mishaCard.getByRole('button', { name: 'Закрыть доступ' }).click();
await mishaCard.getByText('Доступ закрыт').waitFor();
await openSetup('Дети');
await page.getByRole('button', { name: 'Изменить: Анна' }).click();
await page.getByRole('switch').uncheck();
await page.getByRole('button', { name: 'Сохранить' }).click();
await page.getByText('Анна · закрыт по умолчанию').waitFor({ state: 'detached' });
await page.getByRole('link', { name: /Главная/ }).click();
await annaCard.waitFor();
if (await annaCard.getByRole('button', { name: /доступ/ }).count()) fail('no access buttons when flag off');
await mishaCard.getByRole('button', { name: 'Открыть доступ' }).waitFor();
step('locked by default per child: toggle, open/close, unlock request');

// ---------- dashboard quick actions ----------
await mishaCard.getByText('Minecraft').waitFor();
await mishaCard.getByText('За «Комп в детской»').waitFor();
await mishaCard.getByRole('button', { name: 'Добавить 30 минут: Миша' }).click();
await page.getByText('Миша: +30 мин').waitFor();
await mishaCard.getByText('(бонус +45)').waitFor();
await mishaCard.getByRole('button', { name: /с причиной/ }).click();
await page.getByRole('dialog').getByRole('button', { name: '− Забрать' }).click();
await page.getByRole('button', { name: 'Меньше на 5 минут' }).click(); // 30 -> 25
await page.getByLabel('Минуты').fill('15');
await page.getByRole('button', { name: 'Меньше на 5 минут' }).click(); // 15 -> 10
await page.getByLabel('Причина (необязательно)').fill('не убрал комнату');
await page.screenshot({ path: `${shots}/19-custom-time.png` });
await page.getByRole('dialog').getByRole('button', { name: 'Забрать 10 мин' }).click();
await page.getByText('Миша: -10 мин').waitFor();
await mishaCard.getByText('(бонус +35)').waitFor();

await mishaCard.getByRole('button', { name: 'Заблокировать', exact: true }).click();
await page.getByRole('dialog').getByRole('button', { name: 'Заблокировать', exact: true }).click();
await page.getByText('Миша: заблокирован до конца дня').waitFor();
await mishaCard.getByText('Заблокирован до 00:00').waitFor();
await page.screenshot({ path: `${shots}/12-dashboard-locked.png`, fullPage: true });
await mishaCard.getByRole('button', { name: 'Снять блокировку' }).click();
await page.getByText('Миша: блокировка снята').waitFor();
await annaCard.getByRole('button', { name: 'Через 5 мин' }).click();
await annaCard.getByText(/Блокировка в \d\d:\d\d/).waitFor();

await annaCard.getByRole('button', { name: 'Сообщение' }).click();
await page.getByLabel('Появится на экране в течение минуты').fill('Ужинать!');
await page.getByRole('dialog').getByRole('button', { name: 'Отправить' }).click();
await page.getByText('Сообщение отправлено').waitFor();
{
  const s = await store();
  const anna = s.children.find((c) => c.name === 'Анна');
  const msg = s.commands.find((k) => k.kind === 'message');
  if (!msg || msg.child_id !== anna.id || msg.message !== 'Ужинать!') fail('message command');
  const lock = s.commands.find((k) => k.kind === 'lock' && k.child_id !== anna.id);
  if (!lock || !lock.cancelled_at) fail('lock cancelled');
  const reasonBonus = s.bonuses.find((b) => b.minutes === -10);
  if (!reasonBonus || reasonBonus.reason !== 'не убрал комнату') fail('negative bonus with reason');
}
step('dashboard actions');

// app block from the current app, then lift it
{
  const card = page.locator('[data-child="Миша"]');
  await card.getByRole('button', { name: 'Заблокировать «Minecraft»: Миша' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '2 часа' }).click();
  await card.getByRole('button', { name: 'Снять блокировку «Minecraft»' }).waitFor();
  const b = (await store()).app_blocks[0];
  if (!b || b.group_name !== 'Minecraft' || Math.abs(Date.parse(b.until) - Date.now() - 2 * 3600e3) > 120e3) fail('app block for 2 h');
  await page.screenshot({ path: `${shots}/13b-app-block.png`, fullPage: true });
  await card.getByRole('button', { name: 'Снять блокировку «Minecraft»' }).click();
  await card.getByRole('button', { name: 'Заблокировать «Minecraft»: Миша' }).waitFor();
  if (!(await store()).app_blocks[0].cancelled_at) fail('app block lifted');
  step('app block from home + lift');
}
await page.screenshot({ path: `${shots}/13-dashboard.png`, fullPage: true });
step('dashboard: bonus, custom bonus, lock/unlock, lock in 5 min, message');

// ---------- schedule ----------
await page.getByRole('link', { name: /Расписание/ }).click();
await page.getByRole('heading', { name: 'Каждую неделю' }).waitFor();
await page.getByRole('tab', { name: /Миша/ }).click();
await page.waitForTimeout(300);
// Monday: ∞ -> 2:00, then +15 twice -> 2:30
await page.getByRole('button', { name: 'Понедельник: без лимита' }).click();
await page.getByRole('button', { name: 'Понедельник: больше на 15 минут' }).click();
await page.getByRole('button', { name: 'Понедельник: больше на 15 минут' }).click();
await page.getByLabel('Понедельник: с').selectOption('15:00');
await page.getByLabel('Понедельник: до').selectOption('20:00');
await page.getByRole('button', { name: 'Пн → на все будни' }).click();
await page.getByRole('button', { name: 'Сохранить' }).click();
await page.getByText('Расписание сохранено').waitFor();
{
  const s = await store();
  const misha = s.children.find((c) => c.name === 'Миша');
  const rows = s.schedule_weekly.filter((r) => r.child_id === misha.id).sort((a, b) => a.weekday - b.weekday);
  if (rows.length !== 7) fail(`7 weekly rows, got ${rows.length}`);
  for (const r of rows.slice(0, 5)) {
    if (r.limit_minutes !== 150 || r.window_from !== '15:00:00' || r.window_to !== '20:00:00') fail(`weekday ${r.weekday}: ${JSON.stringify(r)}`);
  }
  if (rows[5].limit_minutes !== null || rows[6].window_to !== '24:00:00') fail('weekend untouched');
}
step('weekly schedule saved (Mon copied to weekdays)');

// reload view: values come back from "server"
await openSetup('Дети');
await page.getByRole('link', { name: /Расписание/ }).click();
await page.getByLabel('Пятница: с').waitFor();
if (await page.getByLabel('Пятница: с').inputValue() !== '15:00') fail('friday window reloaded');
step('schedule reload keeps values');

// override
await page.getByRole('button', { name: '+ Добавить' }).click();
await page.getByLabel('Лимит', { exact: true }).selectOption('none');
await page.getByLabel('Окно', { exact: true }).selectOption('set');
await page.getByLabel('Заметка').fill('каникулы');
await page.getByRole('dialog').getByRole('button', { name: 'Сохранить' }).click();
await page.getByText('Исключение сохранено').waitFor();
await page.getByText(/без лимита · 10:00–20:00 · каникулы/).waitFor();
step('override added');
await page.screenshot({ path: `${shots}/06-schedule.png`, fullPage: true });

// second child chip switches data
await page.getByRole('tab', { name: /Анна/ }).click();
await page.getByText(/Праздники, каникулы/).waitFor();
step('child switch loads empty schedule');

// desktop width sanity
await page.setViewportSize({ width: 1100, height: 900 });
await page.getByRole('tab', { name: /Миша/ }).click();
await page.getByText(/каникулы/).first().waitFor();
await page.screenshot({ path: `${shots}/07-schedule-desktop.png`, fullPage: true });

// ---------- history & app groups ----------
await page.setViewportSize({ width: 390, height: 844 });
await page.getByRole('link', { name: /^История$/ }).click();
await page.getByRole('heading', { name: 'Экранное время' }).waitFor();
if ((await page.locator('.chart .col').count()) !== 7) fail('7 day columns');
await page.getByText('дней сверх лимита').waitFor();
await page.getByRole('button', { name: '30 дней' }).click();
await page.waitForFunction(() => document.querySelectorAll('.chart .col').length === 30);
await page.getByRole('button', { name: '7 дней' }).click();
await page.waitForFunction(() => document.querySelectorAll('.chart .col').length === 7);
await page.getByText('Google Chrome').first().waitFor();
// pick one day, then back to the whole period
await page.locator('.chart .col').nth(4).click();
await page.locator('.day-scope').waitFor();
if (!(await page.evaluate(() => window.__calls.some((c) => c.rpc === 'admin_history' && c.args.p_from === c.args.p_to)))) fail('day details requested');
await page.locator('.app-name', { hasText: 'Google Chrome' }).click();
await page.getByText('YouTube — Google Chrome').waitFor();
await page.screenshot({ path: `${shots}/22-history-day.png`, fullPage: true });
await page.getByRole('button', { name: 'Весь период' }).click();
await page.locator('.day-scope').waitFor({ state: 'detached' });
step('history: chart, periods, day filter, app windows, sessions');
await page.screenshot({ path: `${shots}/15-history.png`, fullPage: true });

await page.getByRole('button', { name: 'В группу: Java(TM) Platform SE' }).click();
if ((await page.getByLabel('Группа').inputValue()) !== 'Java Platform SE') fail('group name suggested from product');
await page.getByLabel('Группа').fill('Minecraft');
// drag-select text and release outside the sheet: the sheet must stay open
{
  const box = await page.getByLabel('Группа').boundingBox();
  await page.mouse.move(box.x + box.width - 5, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(5, 60, { steps: 5 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  if (!(await page.getByRole('dialog').isVisible())) fail('drag-select outside closed the sheet');
}
await page.getByText(/За 7 дней попадает 5 ч 40 мин/).waitFor();
await page.screenshot({ path: `${shots}/16-rule.png` });
await page.getByRole('button', { name: 'Сохранить' }).click();
await page.getByText('Группа сохранена').waitFor();
await page.locator('.apps').getByText('Minecraft', { exact: true }).waitFor();
step('history: app added to a group with preview');

await page.getByRole('link', { name: 'Группы и режимы' }).click();
await page.getByRole('heading', { name: 'Группы и режимы' }).waitFor();
await page.locator('[data-group="Minecraft"]').waitFor();
await page.getByRole('button', { name: 'В группу: Google Chrome' }).click();
await page.getByLabel('Группа').fill('Браузер');
await page.getByRole('button', { name: 'Сохранить' }).click();
await page.locator('[data-group="Браузер"]').waitFor();
if (await page.getByRole('button', { name: 'В группу: Google Chrome' }).count()) fail('chrome left ungrouped list');
await page.getByRole('button', { name: '+ Новая группа' }).click();
await page.getByLabel('Как сравнивать').selectOption('regex');
await page.getByLabel('Текст').fill('(');
await page.getByText('Ошибка в регулярном выражении').waitFor();
await page.keyboard.press('Escape');
if ((await store()).app_groups.length !== 2) fail('two rules stored');
step('groups: rules, ungrouped list, regex error');

// block profile "Учёба": create on the groups page, start from home, lift
await page.getByRole('button', { name: '+ Новый режим' }).click();
await page.getByLabel('Название').fill('Учёба');
await page.getByRole('dialog').locator('.check', { hasText: 'Minecraft' }).click();
await page.getByRole('dialog').locator('.check', { hasText: 'Браузер' }).click();
await page.getByRole('button', { name: 'Сохранить' }).click();
await page.locator('[data-profile="Учёба"]').getByText('Закрыто: Браузер, Minecraft').waitFor();
await page.screenshot({ path: `${shots}/17-groups.png`, fullPage: true });
{
  const p = (await store()).block_profiles[0];
  if (!p || p.groups.join() !== 'Браузер,Minecraft') fail('profile stored with groups');
}
await page.getByRole('link', { name: /Главная/ }).click();
{
  const card = page.locator('[data-child="Миша"]');
  await card.getByRole('button', { name: 'Режим: Миша' }).click();
  await page.getByRole('dialog').getByText('Закрыто: Браузер, Minecraft').waitFor();
  await page.getByRole('dialog').getByRole('button', { name: '1 час' }).click();
  await card.getByRole('button', { name: 'Снять блокировку Учёба' }).waitFor();
  const rows = (await store()).app_blocks.filter((b) => b.profile_name === 'Учёба' && !b.cancelled_at);
  if (rows.length !== 2) fail('profile created a block per group');
  await page.screenshot({ path: `${shots}/17b-profile-on.png`, fullPage: true });
  await card.getByRole('button', { name: 'Снять блокировку Учёба' }).click();
  await page.getByText('Режим «Учёба» выключен').waitFor();
  // "until switched off": stays on with no end time shown
  await card.getByRole('button', { name: 'Режим: Миша' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Пока не выключу' }).click();
  await card.getByText('⏸ Учёба постоянно ✕').waitFor();
  if (!(await store()).app_blocks.some((b) => b.profile_name === 'Учёба' && !b.cancelled_at && b.until.startsWith('2100'))) fail('profile on until switched off');
  await card.getByRole('button', { name: 'Снять блокировку Учёба' }).click();
  await page.getByText('Режим «Учёба» выключен').waitFor();
  if ((await store()).app_blocks.some((b) => b.profile_name === 'Учёба' && !b.cancelled_at)) fail('profile lifted as one');
}
step('block profile: create, start, lift');
await page.getByRole('link', { name: /История/ }).click();
await page.getByRole('link', { name: 'Группы и режимы' }).click();
await page.getByRole('heading', { name: 'Группы и режимы' }).waitFor();

// ---------- settings: telegram ----------
await page.getByRole('link', { name: 'Настройки', exact: true }).click();
await page.getByRole('heading', { name: 'Telegram' }).waitFor();
await page.getByText('Семья').waitFor();
await page.getByRole('button', { name: '+ Подключить чат' }).click();
await page.getByText('A1B2C3', { exact: true }).waitFor();
if ((await page.getByRole('link', { name: /Открыть @Parent_control_zrb_bot/ }).getAttribute('href')) !== 'https://t.me/Parent_control_zrb_bot?start=A1B2C3') fail('deep link with code');
await page.screenshot({ path: `${shots}/18-telegram.png` });
await page.getByRole('button', { name: 'Готово' }).click();

// chat hears about chosen children only
await page.getByRole('group', { name: 'Дети в чате Семья' }).getByRole('button', { name: 'Анна' }).click();
await page.waitForFunction(() => JSON.stringify(window.__store.tg_chats[0].children) !== 'null');
if ((await store()).tg_chats[0].children.length !== 1) fail('chat narrowed to one child');
await page.waitForFunction(() => document.querySelector('[aria-label="Дети в чате Семья"] button[aria-pressed="false"]'));
step('settings: chat children');

// adults
await page.getByLabel('Email взрослого').fill('nobody@pc.home');
await page.getByRole('button', { name: 'Добавить', exact: true }).click();
await page.getByText(/Такого пользователя нет в Supabase/).waitFor();
await page.getByLabel('Email взрослого').fill('sister@pc.home');
await page.getByRole('button', { name: 'Добавить', exact: true }).click();
await page.locator('#adults-title').locator('..').getByText('sister@pc.home').waitFor();
await page.screenshot({ path: `${shots}/20-settings-adults.png`, fullPage: true });
step('settings: adult added by email');

await openSetup('Дети');
await page.getByRole('button', { name: 'Изменить: Анна' }).click();
await page.getByLabel('Добавить взрослого').selectOption({ label: 'sister@pc.home' });
await page.getByText('Взрослый добавлен').waitFor();
await page.getByRole('button', { name: 'Убрать: sister@pc.home' }).waitFor();
await page.screenshot({ path: `${shots}/21-child-adults.png` });
await page.getByRole('button', { name: 'Убрать: sister@pc.home' }).click();
await page.getByRole('dialog', { name: /Убрать sister/ }).getByRole('button', { name: 'Убрать' }).click();
await page.getByLabel('Добавить взрослого').waitFor();
if ((await store()).child_admins.length !== 0) fail('adult removed from child');
await page.keyboard.press('Escape');
step('child: adults added and removed');

await page.getByRole('link', { name: 'Настройки', exact: true }).click();
await page.getByRole('heading', { name: 'Telegram' }).waitFor();
await page.getByRole('button', { name: 'Отключить: Семья' }).click();
await page.getByRole('dialog').getByRole('button', { name: 'Отключить' }).click();
await page.getByText('Подключённых чатов нет.').waitFor();
step('settings: telegram link code and unlink');

// logout
await page.getByRole('button', { name: 'Выйти' }).click();
await page.getByRole('button', { name: 'Войти' }).waitFor();
step('logout returns to login');

// no horizontal scroll at phone width on any tab
await page.setViewportSize({ width: 360, height: 780 });
await page.getByLabel('Пароль').fill('secret');
await page.getByLabel('Email').fill('admin@pc.home');
await page.getByRole('button', { name: 'Войти' }).click();
for (const tab of ['Главная', 'История', 'Расписание', 'Защита']) {
  await page.getByRole('link', { name: new RegExp(`^${tab}`) }).click();
  await page.waitForTimeout(400);
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  if (over > 0) fail(`${tab}: horizontal overflow ${over}px`);
}
step('no horizontal overflow at 360px');

if (errors.length) fail(`browser errors:\n${errors.join('\n')}`);
console.log('ALL ADMIN CHECKS PASSED');
await browser.close();
server.close();
