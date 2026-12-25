// Connects everything: title screen, exploring, battles and panels.
import { api } from './api.js';
import { actionButton, bar, el, gold, showMessage } from './ui.js';
import { createHero, preload } from './world/assets.js';
import { Battle } from './world/battle.js';
import { Effects } from './world/effects.js';
import { Engine } from './world/engine.js';
import { Explore } from './world/explore.js';
import { AREAS, START, areaAt } from './world/map.js';
import { buildWorld } from './world/scenery.js';
import { Sound } from './world/sound.js';
import { characterView, ledgerView } from './views/character.js';
import { inventoryView } from './views/inventory.js';
import { loginView } from './views/login.js';
import { marketTabs } from './views/market.js';
import { analyticsView, leaderboardView } from './views/analytics.js';
import { settingsView } from './views/settings.js';

const $ = (id) => document.getElementById(id);
const engine = new Engine($('world'));
const effects = new Effects(engine);
const sound = new Sound();
const battles = new Battle({ engine, effects, sound });
let explore;
let player;
let settings;
let mode = 'title'; // title, world, panel or battle

for (const event of ['pointerdown', 'keydown']) window.addEventListener(event, () => sound.unlock());
document.addEventListener('click', (event) => { if (event.target.closest('button')) sound.play('click'); });

const fade = async (dark) => {
  $('fade').classList.toggle('dark', dark);
  await new Promise((resolve) => { setTimeout(resolve, 320); });
};

function applySettings(next) {
  const qualityChanged = next.quality !== settings?.quality;
  settings = next;
  if (qualityChanged) engine.setQuality(settings.quality);
  engine.shakeAllowed = settings.cameraShake;
  sound.setVolumes({ effects: settings.effectsVolume, music: settings.musicVolume });
}

// ---------- Heads-up display ----------

function drawStatus() {
  $('status').replaceChildren(
    el('div', { class: 'status-name' }, el('strong', {}, player.name), el('span', {}, `Level ${player.level}`)),
    bar(player.xp, player.xpNeeded, 'XP', 'xp'),
    el('div', { class: 'gold' }, gold(player.gold)));
}

function showArea(area) {
  const { name, hint } = AREAS[area];
  const banner = $('area');
  banner.replaceChildren(el('strong', {}, name), el('span', {}, hint));
  banner.classList.remove('show');
  void banner.offsetWidth; // restarts the animation
  banner.classList.add('show');
}

function showPrompt(place) {
  $('prompt').replaceChildren(...(place ? [actionButton(`${place.label} (E)`, () => openPlace(place.id))] : []));
}

async function refreshPlayer() {
  const old = player;
  player = await api('GET', '/me');
  drawStatus();
  const gear = (who) => `${who?.weapon?._id}/${who?.armor?._id}`;
  if (!explore.hero || gear(old) !== gear(player) || explore.heroName !== settings.hero) {
    explore.heroName = settings.hero;
    explore.setHero(await createHero(settings.hero, player));
  }
}

// ---------- Panels ----------

const panelTabs = {
  menu: { Stats: characterView, Inventory: inventoryView, Ledger: ledgerView, Rankings: leaderboardView, Settings: settingsView },
  market: marketTabs,
  board: { Leaderboard: leaderboardView, Statistics: analyticsView },
  settings: { Settings: settingsView },
};
const panelTitles = { menu: 'Menu', market: 'Marketplace', board: 'Leaderboard', settings: 'Settings' };
let panelRequest = 0;

async function openPanel(id, tab = Object.keys(panelTabs[id])[0]) {
  const tabs = panelTabs[id];
  const request = ++panelRequest;
  if (mode === 'world') {
    mode = 'panel';
    explore.setActive(false);
  }
  const context = {
    player, settings, refresh: () => openPanel(id, tab), open: (name) => openPanel(id, name),
    playerChanged: refreshPlayer,
    async changeSettings(changes) {
      await api('PUT', '/settings', changes);
      applySettings({ ...settings, ...changes });
      if (changes.hero && player) await refreshPlayer();
    },
  };
  let content;
  try {
    content = await tabs[tab](context);
  } catch (error) {
    if (error.status === 401) return location.reload();
    content = el('p', { class: 'debit' }, error.message);
  }
  if (request !== panelRequest) return undefined; // closed, or another tab was opened

  const names = Object.keys(tabs);
  const body = el('div', { class: 'panel-body' }, content);
  const oldScroll = $('panel').dataset.tab === `${id}/${tab}` ? $('panel').querySelector('.panel-body')?.scrollTop : 0;
  $('panel').dataset.tab = `${id}/${tab}`;
  $('panel').replaceChildren(el('div', { class: 'book', role: 'dialog', 'aria-label': panelTitles[id] },
    el('header', {},
      el('h1', {}, panelTitles[id]),
      names.length > 1 && el('nav', {}, names.map((name) =>
        el('button', { type: 'button', 'aria-current': name === tab && 'page', onclick: () => openPanel(id, name) }, name))),
      player && mode !== 'title' && el('span', { class: 'gold' }, gold(player.gold)),
      el('button', { type: 'button', class: 'quiet close', onclick: closePanel }, 'Close')),
    body,
    id === 'menu' && el('footer', { class: 'actions' },
      actionButton('Return to title screen', leaveWorld, { class: 'quiet' }))));
  $('panel').hidden = false;
  body.scrollTop = oldScroll ?? 0;
  return undefined;
}

function closePanel() {
  panelRequest += 1;
  $('panel').hidden = true;
  $('panel').replaceChildren();
  if (mode === 'panel') {
    mode = 'world';
    explore.setActive(true);
  }
}

const openPlace = (id) => { if (mode === 'world') openPanel(id); };

window.addEventListener('keydown', (event) => {
  if (event.repeat) return;
  if (event.key === 'Escape') {
    if (!$('panel').hidden) closePanel();
    else if (mode === 'world') openPanel('menu');
  } else if (event.key.toLowerCase() === 'i' && mode === 'world') openPanel('menu', 'Inventory');
});

// ---------- Saving the position ----------

let unsaved = false;
function savePosition(leaving = false) {
  if (!unsaved || !explore) return;
  unsaved = false;
  const { x, z } = explore.position;
  // keepalive lets the request finish even while the page is closing.
  fetch('/api/position', { method: 'PUT', keepalive: leaving, headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ x: Number(x.toFixed(2)), z: Number(z.toFixed(2)) }) }).catch(() => { unsaved = true; });
}
setInterval(savePosition, 4000);
window.addEventListener('pagehide', () => savePosition(true));

// ---------- Battles ----------

async function encounter(monster) {
  if (mode !== 'world') return;
  mode = 'battle';
  explore.setActive(false);
  sound.play('encounter');
  effects.burst(explore.position.clone().setY(1.2), { count: 40, colors: ['#ff6a5a', '#ffd36b'], speed: 6 });
  engine.shake(0.4);
  try {
    await fight(await api('POST', '/battles', { spawnId: monster.spawn._id }));
  } catch (error) {
    // Already fighting, or already defeated in another window: use the server's version.
    const active = await api('GET', '/battles/active').catch(() => null);
    if (active) await fight(active);
    else {
      showMessage(error.message, true);
      await returnToWorld();
    }
  }
}

async function fight(battle) {
  mode = 'battle';
  await fade(true);
  $('hud').hidden = true;
  explore.followHero = false;
  explore.setVisible(false);
  const { monsters } = await api('GET', '/world');
  const running = battles.run({ battle, player, settings, area: areaAt(explore.position.x, explore.position.z),
    info: monsters.find((monster) => monster._id === battle.monsterId) });
  fade(false);
  const result = await running;
  if (result.status === 'lost') {
    explore.position.set(START.x, 0, START.z);
    unsaved = true;
    savePosition();
  }
  await fade(true);
  await returnToWorld();
  fade(false);
}

async function returnToWorld() {
  const [world, board] = await Promise.all([api('GET', '/world'), api('GET', '/leaderboard')]);
  explore.setSpawns(world);
  explore.scenery.board.write(board);
  await refreshPlayer();
  explore.setVisible(true);
  explore.moveTo(explore.position);
  explore.safe = 2.5; // seconds before the next monster may attack
  explore.followHero = true;
  explore.setActive(true);
  engine.view = 9;
  engine.wantedView = 9;
  $('hud').hidden = false;
  mode = 'world';
}

// ---------- Title screen ----------

async function enterWorld() {
  await fade(true);
  const [world, active] = await Promise.all([api('GET', '/world'), api('GET', '/battles/active')]);
  applySettings(world.settings);
  explore.position.set((world.position ?? START).x, 0, (world.position ?? START).z);
  $('title').hidden = true;
  await returnToWorld();
  if (active) {
    await fight(active);
    return;
  }
  explore.area = areaAt(explore.position.x, explore.position.z);
  showArea(explore.area);
  fade(false);
  if (!world.position) showMessage('Move with WASD or by clicking. Follow the road east to find your first Goblin.');
}

async function leaveWorld() {
  savePosition();
  closePanel();
  explore.setActive(false);
  await fade(true);
  $('hud').hidden = true;
  await showTitle();
  fade(false);
}

async function showTitle() {
  mode = 'title';
  explore.followHero = false;
  $('labels').hidden = true;
  engine.wantedView = 11;
  engine.focus.set(-4, 0, 1); // keeps the town square to the right of the menu
  $('title').hidden = false;
  try {
    player = await api('GET', '/me');
  } catch (error) {
    if (error.status !== 401) throw error;
    player = null;
    $('title-content').replaceChildren(loginView(showTitle));
    return;
  }
  const world = await api('GET', '/world');
  applySettings(world.settings);
  explore.setSpawns(world);
  $('title-content').replaceChildren(el('div', { class: 'title-menu' },
    el('p', {}, `Welcome back, ${player.name}`),
    actionButton('Play', enterWorld),
    actionButton('Settings', () => openPanel('settings'), { class: 'quiet' }),
    actionButton('Log out', async () => {
      await api('POST', '/logout');
      location.reload();
    }, { class: 'quiet' })));
}

async function start() {
  const progress = $('title-content').querySelector('.loading > div');
  engine.start();
  const { spawns } = await fetch('/api/map').then((response) => response.json());
  const [scenery] = await Promise.all([buildWorld(spawns), preload((part) => { progress.style.width = `${part * 100}%`; })]);
  engine.scene.add(scenery.group);
  explore = new Explore({ engine, effects, sound, scenery, events: {
    encounter, use: openPlace, area: showArea, prompt: showPrompt, moved: () => { unsaved = true; } } });
  $('hud-buttons').append(
    actionButton('Menu', () => { if (mode === 'world') openPanel('menu'); }),
    actionButton('Inventory', () => { if (mode === 'world') openPanel('menu', 'Inventory'); }));
  window.lootledger = { engine, explore, battles, effects }; // for trying things in the browser console
  await showTitle();
}

start().catch((error) => {
  console.error(error);
  $('title-content').replaceChildren(el('div', { class: 'sheet' },
    el('p', {}, 'The game could not start. Your browser needs WebGL, and the server must be running.'),
    el('p', { class: 'small faded' }, error.message), actionButton('Try again', () => location.reload())));
});
