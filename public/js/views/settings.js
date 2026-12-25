import { HEROES } from '../world/assets.js';
import { el, showMessage } from '../ui.js';
import { heroPreview } from '../world/preview.js';

export function settingsView({ settings, changeSettings, player }) {
  const save = (key, value) => changeSettings({ [key]: value }).catch((error) => showMessage(error.message, true));
  const slider = (label, key) => el('label', {}, label, el('input', {
    type: 'range', min: 0, max: 1, step: 0.05, value: settings[key],
    onchange: (event) => save(key, Number(event.target.value)) }));
  const choice = (label, key, options) => el('label', {}, label, el('select', {
    onchange: (event) => save(key, event.target.value) },
  options.map(([value, text]) => el('option', { value, selected: settings[key] === value }, text))));

  // The preview changes at once; saving happens in the background.
  const heroes = el('div', { class: 'chips heroes' });
  const preview = el('div', { class: 'hero-choice' });
  function chooseHero(hero, first = false) {
    preview.replaceChildren(heroPreview(hero, player), el('h3', {}, hero));
    heroes.replaceChildren(...HEROES.map((name) => el('button', { type: 'button', 'aria-pressed': String(name === hero),
      onclick: () => chooseHero(name) }, name)));
    if (!first) save('hero', hero);
  }
  chooseHero(settings.hero, true);

  return el('div', { class: 'columns' },
    el('section', { class: 'sheet' }, el('h2', {}, 'Your hero'), preview, heroes,
      el('p', { class: 'small faded' }, 'All heroes are equally strong. Drag to turn.')),
    el('section', { class: 'sheet' }, el('h2', {}, 'Game'),
      choice('Graphics quality', 'quality', [['low', 'Low (fastest, no shadows)'], ['medium', 'Medium'], ['high', 'High']]),
      slider('Effects volume', 'effectsVolume'),
      slider('Music volume', 'musicVolume'),
      el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: settings.cameraShake,
        onchange: (event) => save('cameraShake', event.target.checked) }), 'Camera shake')),
    el('section', { class: 'sheet' }, el('h2', {}, 'Controls'),
      el('table', {}, el('tbody', {}, [['Move', 'WASD, arrow keys, or click and hold'], ['Use a place', 'E, or click it'],
        ['Start a battle', 'Walk up to a monster'], ['Battle buttons', 'Click, or keys 1 to 9'], ['Inventory', 'I'], ['Open or close the menu', 'Esc']]
        .map(([what, how]) => el('tr', {}, el('th', { scope: 'row' }, what), el('td', {}, how)))))));
}
