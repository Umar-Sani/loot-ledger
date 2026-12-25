import { HEROES } from '../world/assets.js';
import { el, showMessage } from '../ui.js';

export function settingsView({ settings, changeSettings }) {
  const save = (key, value) => changeSettings({ [key]: value }).catch((error) => showMessage(error.message, true));
  const slider = (label, key) => el('label', {}, label, el('input', {
    type: 'range', min: 0, max: 1, step: 0.05, value: settings[key],
    onchange: (event) => save(key, Number(event.target.value)) }));
  const choice = (label, key, options) => el('label', {}, label, el('select', {
    onchange: (event) => save(key, event.target.value) },
  options.map(([value, text]) => el('option', { value, selected: settings[key] === value }, text))));

  return el('div', { class: 'columns' },
    el('section', { class: 'sheet' }, el('h2', {}, 'Game'),
      choice('Hero', 'hero', HEROES.map((hero) => [hero, hero])),
      choice('Graphics quality', 'quality', [['low', 'Low (fastest)'], ['medium', 'Medium'], ['high', 'High']]),
      slider('Effects volume', 'effectsVolume'),
      slider('Music volume', 'musicVolume'),
      el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: settings.cameraShake,
        onchange: (event) => save('cameraShake', event.target.checked) }), 'Camera shake')),
    el('section', { class: 'sheet' }, el('h2', {}, 'Controls'),
      el('table', {}, el('tbody', {}, [['Move', 'WASD, arrow keys, or click and hold'], ['Use a place', 'E, or click it'],
        ['Start a battle', 'Walk up to a monster'], ['Inventory', 'I'], ['Open or close the menu', 'Esc']]
        .map(([what, how]) => el('tr', {}, el('th', { scope: 'row' }, what), el('td', {}, how)))))));
}
