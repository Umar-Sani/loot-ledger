// Connects everything: title screen, exploring, battles and panels.
import { api } from './api.js';
import { actionButton, bar, el, gold, showMessage } from './ui.js';
import { createHero, preload, warmUp } from './world/assets.js';
import { ARENA_SCENERY } from './world/arena.js';
import { Battle } from './world/battle.js';
import { Duel } from './world/duel.js';
import { Effects } from './world/effects.js';
import { Engine } from './world/engine.js';
import { Explore } from './world/explore.js';
import { AREAS, START } from './world/map.js';
import { buildWorld } from './world/scenery.js';
import { Sound } from './world/sound.js';
import { generateWorld } from './world/worldgen.js';
import { characterView, ledgerView } from './views/character.js';
import { duelView } from './views/duel.js';
import { forgeView } from './views/forge.js';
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
const duels = new Duel({ engine, effects, sound });
const world = generateWorld();
let explore;
let player;
let settings;
let mode = 'title'; // title, world, panel or battle

for (const event of ['pointerdown', 'keydown']) window.addEventListener(event, () => sound.unlock());
document.addEventListener('click', (event) => { if (event.target.closest('button')) sound.play('click'); });

const fade = async (dark) => {
  $('fade').classList.toggle('dark', dark);
  await new Promise((resolve) => { setTimeout(resolve, 190); });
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
  const gear = (who) => `${who?.weapon?._id}/${Boolean(who?.armor)}`;
  if (!explore.hero || gear(old) !== gear(player) || explore.heroName !== settings.hero) {
    explore.heroName = settings.hero;
    explore.setHero(await createHero(settings.hero, player));
  }
  return player;
}

// ---------- Panels ----------

const panelTabs = {
  menu: { Stats: characterView, Inventory: inventoryView, Ledger: ledgerView, Duels: duelView, Rankings: leaderboardView, Settings: settingsView },
  market: marketTabs,
  forge: { Enhance: forgeView },
  board: { Leaderboard: leaderboardView, Duels: duelView, Statistics: analyticsView },
  settings: { Settings: settingsView },
};
const panelTitles = { menu: 'Menu', market: 'Marketplace', forge: 'Blacksmith', board: 'Leaderboard', settings: 'Settings' };
let panelRequest = 0;

async function openPanel(id, tab = Object.keys(panelTabs[id])[0]) {
  const tabs = panelTabs[id];
  const request = ++panelRequest;
  if (mode === 'world') {
    mode = 'panel';
    explore.setActive(false);
  }
  engine.paused = mode === 'panel'; // nothing moves behind a panel, so do not draw it
  const context = {
    player, settings, sound, duelsChanged: checkDuels, refresh: () => openPanel(id, tab), open: (name) => openPanel(id, name),
    async playerChanged() {
      await refreshPlayer();
      const purse = $('panel').querySelector('header .gold');
      if (purse) purse.textContent = gold(player.gold);
      return player;
    },
    async changeSettings(changes) {
      await api('PUT', '/settings', changes);
      applySettings({ ...settings, ...changes });
      if (changes.hero && player) await refreshPlayer();
    },
  };
  // Show the frame and the chosen tab at once, and fill it in when the data arrives.
  const names = Object.keys(tabs);
  const place = `${id}/${tab}`;
  const same = $('panel').dataset.tab === place;
  if (!same || $('panel').hidden) {
    $('panel').dataset.tab = place;
    $('panel').replaceChildren(el('div', { class: 'book', role: 'dialog', 'aria-label': panelTitles[id] },
      el('header', {},
        el('h1', {}, panelTitles[id]),
        names.length > 1 && el('nav', {}, names.map((name) =>
          el('button', { type: 'button', 'aria-current': name === tab && 'page', onclick: () => openPanel(id, name) }, name))),
        player && mode !== 'title' && el('span', { class: 'gold' }, gold(player.gold)),
        el('button', { type: 'button', class: 'quiet close', onclick: closePanel }, 'Close')),
      el('div', { class: 'panel-body' }, el('p', { class: 'loading-text faded' }, 'Loading')),
      id === 'menu' && el('footer', { class: 'actions' },
        actionButton('Return to title screen', leaveWorld, { class: 'quiet' }))));
    $('panel').hidden = false;
  }
  let content;
  try {
    content = await tabs[tab](context);
  } catch (error) {
    if (error.status === 401) return location.reload();
    content = el('p', { class: 'debit' }, error.message);
  }
  if (request !== panelRequest) return undefined; // closed, or another tab was opened

  const body = $('panel').querySelector('.panel-body');
  const { scrollTop } = body;
  body.replaceChildren(content);
  body.scrollTop = same ? scrollTop : 0;
  return undefined;
}

function closePanel() {
  panelRequest += 1;
  $('panel').hidden = true;
  $('panel').replaceChildren();
  delete $('panel').dataset.tab;
  engine.paused = false;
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
  showInvitation(null);
  explore.setActive(false);
  sound.play('encounter');
  effects.burst(explore.position.clone().setY(1.2), { count: 40, colors: ['#ff6a5a', '#ffd36b'], speed: 6 });
  engine.shake(0.4);
  let battle;
  try {
    // The screen darkens while the server prepares the battle.
    [battle] = await Promise.all([api('POST', '/battles', { spawnId: monster.spawn._id }), fade(true)]);
  } catch (error) {
    // Already fighting, or already defeated in another window: use the server's version.
    const active = await api('GET', '/battles/active').catch(() => null);
    if (active) await fight(active);
    else {
      showMessage(error.message, true);
      await returnToWorld();
      fade(false);
    }
    return;
  }
  await fight(battle);
}

async function fight(battle) {
  mode = 'battle';
  await fade(true);
  $('hud').hidden = true;
  explore.followHero = false;
  explore.setVisible(false);
  // Where the monster lives decides how the arena looks, also when a battle is resumed.
  const home = explore.monsters.find(({ spawn }) => spawn._id === battle.spawnId)?.spawn ?? explore.position;
  const running = battles.run({ battle, player, settings, area: world.areaAt(home.x, home.z),
    infos: battle.enemies.map((enemy) => explore.infos.get(enemy.monsterId)) });
  setTimeout(() => fade(false), 60);
  const result = await running;
  if (result.status === 'lost') {
    explore.position.set(START.x, 0, START.z);
    unsaved = true;
    savePosition();
  }
  await Promise.all([fade(true), returnToWorld()]);
  fade(false);
}

async function returnToWorld() {
  const [state, board] = await Promise.all([api('GET', '/world'), api('GET', '/leaderboard'), refreshPlayer()]);
  explore.setSpawns(state);
  explore.scenery.board.write(board);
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

// ---------- Duels ----------

// Asks every few seconds whether someone challenges this player. This also tells
// the server that the player is here and can be challenged.
async function checkDuels() {
  if (mode !== 'world' && mode !== 'panel') return;
  const { duel } = await api('GET', '/duels');
  if (mode !== 'world' && mode !== 'panel') return; // it changed while waiting for the answer
  if (duel?.status === 'active') {
    showInvitation(null);
    closePanel();
    await startDuel(duel);
  } else showInvitation(duel);
}
setInterval(() => checkDuels().catch(() => {}), 3000);

let shownInvitation;
function showInvitation(duel) {
  const box = $('invitation');
  if (duel?._id === shownInvitation) return; // drawing it again would interrupt a click
  shownInvitation = duel?._id;
  box.hidden = !duel;
  if (!duel) return;
  const answer = (method, path) => async () => {
    try {
      await api(method, `/duels/${duel._id}${path}`);
    } finally {
      await checkDuels();
    }
  };
  box.replaceChildren(...(duel.me === 1
    ? [el('strong', {}, `${duel.names[0]} challenges you to a duel`), actionButton('Accept', answer('POST', '/accept')),
      actionButton('Decline', answer('DELETE', ''), { class: 'quiet' })]
    : [el('strong', {}, `Waiting for ${duel.names[1]} to accept`), actionButton('Cancel', answer('DELETE', ''), { class: 'quiet' })]));
}

async function startDuel(duel) {
  mode = 'battle';
  explore.setActive(false);
  sound.play('encounter');
  await fade(true);
  $('hud').hidden = true;
  explore.followHero = false;
  explore.setVisible(false);
  const running = duels.run({ duel });
  setTimeout(() => fade(false), 60);
  await running;
  await Promise.all([fade(true), returnToWorld()]);
  fade(false);
}

// ---------- Title screen ----------

async function enterWorld() {
  await fade(true);
  const [state, active] = await Promise.all([api('GET', '/world'), api('GET', '/battles/active')]);
  applySettings(state.settings);
  explore.position.set((state.position ?? START).x, 0, (state.position ?? START).z);
  $('title').hidden = true;
  await returnToWorld();
  if (active) {
    await fight(active);
    return;
  }
  explore.area = world.areaAt(explore.position.x, explore.position.z);
  showArea(explore.area);
  fade(false);
  if (!state.position) showMessage('Move with WASD or by clicking. Leave town in any direction to find your first Goblin.');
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
  showInvitation(null);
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
  const state = await api('GET', '/world');
  applySettings(state.settings);
  explore.setSpawns(state);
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
  const [scenery] = await Promise.all([buildWorld(world), preload((part) => { progress.style.width = `${part * 100}%`; })]);
  engine.scene.add(scenery.group);
  explore = new Explore({ engine, effects, sound, world, scenery, events: {
    encounter, use: openPlace, area: showArea, prompt: showPrompt, moved: () => { unsaved = true; } } });
  $('hud-buttons').append(
    actionButton('Menu', () => { if (mode === 'world') openPanel('menu'); }),
    actionButton('Inventory', () => { if (mode === 'world') openPanel('menu', 'Inventory'); }));
  window.lootledger = { engine, explore, battles, duels, effects }; // for trying things in the browser console
  await showTitle();
  // The first drawing of each model is slow, so do it now instead of in a battle.
  warmUp(engine, ARENA_SCENERY).catch((error) => console.warn('Could not prepare the battles:', error));
}

start().catch((error) => {
  console.error(error);
  $('title-content').replaceChildren(el('div', { class: 'sheet' },
    el('p', {}, 'The game could not start. Your browser needs WebGL, and the server must be running.'),
    el('p', { class: 'small faded' }, error.message), actionButton('Try again', () => location.reload())));
});
