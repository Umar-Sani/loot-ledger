import { api } from '../api.js';
import { el, showMessage } from '../ui.js';

const field = (label, attributes) => el('label', {}, label, el('input', { required: true, ...attributes }));

export function loginView(onSuccess) {
  const container = el('div', { class: 'intro' });

  function draw(registering) {
    const form = el('form', { class: 'sheet' },
      field('Username', { name: 'username', autocomplete: 'username', minlength: 3, maxlength: 20 }),
      field('Password', { name: 'password', type: 'password', minlength: registering ? 8 : 1, maxlength: 72,
        autocomplete: registering ? 'new-password' : 'current-password' }),
      registering && field('Character name', { name: 'characterName', minlength: 3, maxlength: 20, autocomplete: 'off' }),
      el('div', { class: 'actions' },
        el('button', { type: 'submit' }, registering ? 'Create character' : 'Log in'),
        el('button', { type: 'button', class: 'quiet', onclick: () => draw(!registering) },
          registering ? 'I have an account' : 'Create an account')));

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const button = form.querySelector('[type=submit]');
      button.disabled = true;
      try {
        await api('POST', registering ? '/register' : '/login', Object.fromEntries(new FormData(form)));
        await onSuccess();
      } catch (error) {
        showMessage(error.message, true);
      } finally {
        button.disabled = false;
      }
    });
    container.replaceChildren(el('h1', {}, 'LootLedger'),
      el('p', { class: 'faded' }, 'Fight monsters, win loot, and trade it with other players.'), form);
  }

  draw(false);
  return container;
}
