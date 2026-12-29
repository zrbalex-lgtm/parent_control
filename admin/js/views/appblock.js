// Blocking app groups for a child for a while: one group (YouTube for 2 hours)
// or a whole profile ("Учёба": YouTube + Minecraft + Roblox until tonight).
import { h, modal, busy, toast, fmtTime } from '../ui.js';

const OPTIONS = [
  { label: '30 мин', minutes: 30 },
  { label: '1 час', minutes: 60 },
  { label: '2 часа', minutes: 120 },
  { label: 'До конца дня', minutes: null },
  { label: 'Пока не выключу', forever: true },
];

// "Until switched off" is stored as a far-away end, so PCs and the server need nothing new.
const FOREVER = new Date('2100-01-01T00:00:00Z');
export const isForever = (until) => new Date(until).getFullYear() >= 2099;
const untilText = (until) => (isForever(until) ? 'постоянно' : `до ${fmtTime(until)}`);

function untilFor(minutes, forever) {
  if (forever) return new Date(FOREVER);
  if (minutes != null) return new Date(Date.now() + minutes * 60e3);
  const d = new Date();
  d.setHours(24, 0, 0, 0);
  return d;
}

const durationButtons = (onPick) => h('div', { class: 'choice-grid', role: 'group', 'aria-label': 'На сколько' },
  OPTIONS.map((o) => h('button', {
    class: `btn ghost${o.forever ? ' wide' : ''}`,
    onclick: (e) => busy(e.currentTarget, () => onPick(untilFor(o.minutes, o.forever))),
  }, o.label)));

/** Asks for how long and blocks the group; resolves true when a block was created. */
export function blockAppDialog(api, child, groupName) {
  return modal(`Заблокировать «${groupName}»`, (close) => [
    h('p', { class: 'muted' },
      `${child.name} не сможет открыть «${groupName}» на компьютере: сайт закроется во вкладке (браузер останется), `
      + 'программа закроется. Остальное время работает как обычно.'),
    durationButtons(async (until) => {
      await api.blockApp(child.id, groupName, until);
      toast(`«${groupName}» заблокировано ${untilText(until)}`, 'ok');
      close(true);
    }),
    h('p', { class: 'muted small' }, 'Что входит в «' + groupName + '», задают правила группы (История → Группы приложений).'),
  ]);
}

/** Picks a profile and a duration and starts it; resolves true when started. */
export function profileDialog(api, child, profiles) {
  return modal(`Режим для «${child.name}»`, (close) => {
    const usable = profiles.filter((p) => p.groups.length);
    if (!usable.length) {
      return [
        h('p', { class: 'muted' }, 'Режимов пока нет. Режим — это набор групп, которые блокируются вместе одним нажатием, например «Учёба»: YouTube, Minecraft, Roblox.'),
        h('a', { class: 'btn primary block', href: '#/groups', onclick: () => close(false) }, 'Создать режим'),
      ];
    }
    let picked = usable[0];
    const list = h('div', { class: 'choices', role: 'radiogroup', 'aria-label': 'Режим' });
    const renderList = () => list.replaceChildren(...usable.map((p) => h('label', { class: `choice${p === picked ? ' selected' : ''}` },
      h('input', { type: 'radio', name: 'profile', checked: p === picked, onchange: () => { picked = p; renderList(); } }),
      h('span', {}, h('span', { class: 'strong' }, p.name), h('span', { class: 'muted small block' }, `Закрыто: ${p.groups.join(', ')}`)))));
    renderList();
    return [
      list,
      h('p', { class: 'muted small' }, 'На сколько включить:'),
      durationButtons(async (until) => {
        await api.startProfile(child.id, picked, until);
        toast(`${child.name}: режим «${picked.name}» ${isForever(until) ? 'включён, пока не выключишь' : untilText(until)}`, 'ok');
        close(true);
      }),
      h('a', { class: 'muted small', href: '#/groups', onclick: () => close(false) }, 'Настроить режимы'),
    ];
  });
}

/**
 * Red chips for a child's active blocks: one per running profile ("Учёба до 12:00 ✕"),
 * one per single group ("«YouTube» до 19:05 ✕"); tap lifts it.
 */
export function blockChips(api, blocks, onChange) {
  const chips = new Map();
  for (const b of blocks) {
    const key = b.profile_name ? `p:${b.profile_id ?? b.profile_name}:${b.until}` : `g:${b.id}`;
    if (!chips.has(key)) chips.set(key, { label: b.profile_name ? b.profile_name : `«${b.group_name}»`, profile: !!b.profile_name, until: b.until, ids: [] });
    chips.get(key).ids.push(b.id);
  }
  return [...chips.values()].map((c) => h('button', {
    type: 'button', class: 'flag danger flag-btn', 'aria-label': `Снять блокировку ${c.label}`, title: 'Снять блокировку',
    onclick: (e) => busy(e.currentTarget, async () => {
      await api.cancelAppBlocks(c.ids);
      toast(c.profile ? `Режим «${c.label}» выключен` : `${c.label} снова доступно`, 'ok');
      await onChange();
    }),
  }, `${c.profile ? '⏸ ' : ''}${c.label} ${untilText(c.until)} ✕`));
}
