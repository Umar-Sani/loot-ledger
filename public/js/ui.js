// Small helpers for building the page.
import { itemIcon } from './icons.js';

// el('p', { class: 'faded' }, 'Hello') creates <p class="faded">Hello</p>.
// Text is always added as text, never HTML, so a player's name cannot inject code.
export function el(tag, attributes = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attributes)) {
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (value === true) node.setAttribute(key, '');
    else if (value !== false && value != null) node.setAttribute(key, value);
  }
  node.append(...children.flat().filter((child) => child != null && child !== false));
  return node;
}

let timer;
export function showMessage(text, isError = false) {
  const box = document.getElementById('message');
  box.textContent = text;
  box.className = isError ? 'error' : '';
  clearTimeout(timer);
  timer = setTimeout(() => { box.textContent = ''; }, 4000);
}

// A button that is disabled while its action runs, and shows any error.
export function actionButton(label, action, attributes = {}) {
  const button = el('button', { type: 'button', ...attributes }, label);
  button.addEventListener('click', async () => {
    button.disabled = true;
    button.classList.add('busy');
    try {
      await action();
    } catch (error) {
      showMessage(error.message, true);
    } finally {
      button.disabled = false;
      button.classList.remove('busy');
    }
  });
  return button;
}

export const gold = (amount) => `${Number(amount).toLocaleString()} gold`;

export const bar = (value, max, label, kind = '') => el('div', {},
  el('div', { class: 'small' }, `${label}: ${value} / ${max}`),
  el('div', { class: `bar ${kind}` },
    el('div', { style: `width:${Math.min(100, (100 * value) / max)}%` })));

export function describe(item) {
  if (item.type === 'weapon') {
    const bonus = item.bonusVs ? `, +${item.bonusVs.damage} against ${item.bonusVs.monsterId}s` : '';
    const kind = { melee: 'Melee', ranged: 'Ranged', magic: 'Magic' }[item.range];
    return `${kind}. +${item.damage} attack, ${Math.round(item.critChance * 100)}% critical${bonus}`;
  }
  if (item.type === 'armor') return `+${item.defense} defense`;
  if (item.type === 'potion') return `Restores ${item.heals} health`;
  if (item.type === 'skill') return `${Math.round(item.power * 100)}% damage, ready every ${item.cooldown + 1} turns. ${item.description}`;
  return '';
}

export const itemHeading = (item) => el('div', {},
  el('div', { class: 'heading' }, itemIcon(item), el('div', {},
    el('h3', {}, item.name),
    el('div', { class: `small rarity-${item.rarity}` }, `${item.rarity} ${item.type}`))),
  el('div', { class: 'small' }, describe(item)));

// columns: [{ label, value: (row) => ..., number: true }]
export const table = (columns, rows, rowClass = () => '') => el('div', { class: 'scroll' }, el('table', {},
  el('thead', {}, el('tr', {}, columns.map((c) => el('th', { class: c.number ? 'number' : '', scope: 'col' }, c.label)))),
  el('tbody', {}, rows.map((row) => el('tr', { class: rowClass(row) },
    columns.map((c) => el('td', { class: c.number ? 'number' : '' }, c.value(row))))))));
