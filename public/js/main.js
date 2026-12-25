// Starts the page and switches between screens.
import { api } from './api.js';
import { actionButton, el, gold, showMessage } from './ui.js';
import { loginView } from './views/login.js';
import { analyticsView } from './views/analytics.js';
import { battleView } from './views/battle.js';
import { characterView } from './views/character.js';
import { inventoryView } from './views/inventory.js';
import { marketView } from './views/market.js';

const screens = {
  Character: characterView,
  Battle: battleView,
  Inventory: inventoryView,
  Marketplace: marketView,
  Rankings: analyticsView,
};

const screen = document.getElementById('screen');
const header = document.getElementById('header');
const tabs = document.getElementById('tabs');
let latest = 0;

const showGold = (amount) => { document.getElementById('gold').textContent = gold(amount); };

function showLogin() {
  latest += 1;
  header.hidden = true;
  screen.replaceChildren(loginView(() => open('Character')));
}

// Each view receives the player and a function that redraws the screen.
async function open(name) {
  const request = ++latest;
  try {
    const player = await api('GET', '/me');
    const content = await screens[name]({ player, refresh: () => open(name), open, showGold });
    if (request !== latest) return; // the player has already opened another screen
    header.hidden = false;
    showGold(player.gold);
    for (const tab of tabs.children) {
      if (tab.textContent === name) tab.setAttribute('aria-current', 'page');
      else tab.removeAttribute('aria-current');
    }
    screen.replaceChildren(el('h1', {}, name), content);
  } catch (error) {
    if (error.status === 401) showLogin();
    else showMessage(error.message, true);
  }
}

tabs.append(...Object.keys(screens).map((name) => actionButton(name, () => open(name))));
document.getElementById('logout').addEventListener('click', async () => {
  await api('POST', '/logout').catch(() => {});
  showLogin();
});
open('Character');
