// Small drawings for every item, as SVG. The rarity gives the frame its color.
// The text here is fixed, so using innerHTML is safe: nothing comes from a player.
const DIAGONAL = 'transform="rotate(45 24 24)"';
const HILT = '<rect x="22" y="34" width="4" height="9" fill="#6b4426"/><circle cx="24" cy="44.5" r="2.6" fill="#d9a93c"/>';

const sword = (blade, guard = '#d9a93c', width = 3) => `<g ${DIAGONAL}>
  <path d="M24 2 L${24 + width} 8 V32 H${24 - width} V8 Z" fill="${blade}"/><path d="M24 2 L${24 + width} 8 V32 H24 Z" fill="#0002"/>
  <rect x="15" y="31" width="18" height="3.6" rx="1.6" fill="${guard}"/>${HILT}</g>`;
const bow = (wood) => `<g ${DIAGONAL}><path d="M17 4 Q38 24 17 44" fill="none" stroke="${wood}" stroke-width="4" stroke-linecap="round"/>
  <path d="M17 4 V44" stroke="#8a8578" stroke-width="1.3"/><path d="M8 24 H38" stroke="#7a5230" stroke-width="2.2"/>
  <path d="M44 24 L36 19.5 V28.5 Z" fill="#8f9aa5"/><path d="M8 24 L4 20 M11 24 L7 20 M8 24 L4 28 M11 24 L7 28" stroke="#c0392b" stroke-width="1.8"/></g>`;
const staff = (orb, light) => `<g ${DIAGONAL}><rect x="22" y="13" width="4" height="33" rx="2" fill="#7a5230"/>
  <path d="M17 15 Q15 6 24 3 M31 15 Q33 6 24 3" fill="none" stroke="#5b3a1e" stroke-width="3"/>
  <circle cx="24" cy="11" r="6" fill="${orb}"/><circle cx="22" cy="9" r="2.2" fill="${light}"/></g>`;
const knife = (x, turn) => `<g transform="translate(${x} 0) rotate(${turn} 24 24)"><path d="M24 7 L27 14 V27 H21 V14 Z" fill="#aab5bd"/>
  <rect x="19" y="26" width="10" height="2.6" fill="#555"/><rect x="22.4" y="28" width="3.2" height="10" fill="#7a5230"/></g>`;

const BODY = 'M15 7 L20 5 Q24 10 28 5 L33 7 L43 15 L38 23 L34 20 V42 H14 V20 L10 23 L5 15 Z';
const torso = (color, details = '') => `<path d="${BODY}" fill="${color}"/><path d="M24 9 V42 H34 V20 L38 23 L43 15 L33 7 L28 5 Q26 8 24 9 Z" fill="#0000001f"/>${details}`;
const flask = (liquid, light) => `<path d="M19 5 H29 V15 L39 34 Q41 43 32 43 H16 Q7 43 9 34 L19 15 Z" fill="#dfeef0" stroke="#7b959b" stroke-width="1.6"/>
  <path d="M15.5 24 H32.5 L37 34 Q38.5 41 32 41 H16 Q9.5 41 11 34 Z" fill="${liquid}"/>
  <circle cx="19" cy="33" r="2.6" fill="${light}"/><circle cx="26" cy="29" r="1.7" fill="${light}"/><rect x="18" y="3" width="12" height="4.5" rx="1.5" fill="#8a5a33"/>`;
const badge = (color, picture) => `<rect x="3" y="3" width="42" height="42" rx="11" fill="${color}"/>${picture}`;

const DRAWINGS = {
  wooden_sword: sword('#c28b53', '#8a5a33'), iron_sword: sword('#a9b4bd'), dragon_blade: sword('#e8663a', '#7c2219', 4.4),
  rusty_dagger: `<g ${DIAGONAL}><path d="M24 10 L27.4 16 V32 H20.6 V16 Z" fill="#b07a5c"/><rect x="17" y="31" width="14" height="3.4" fill="#6d5a4a"/>${HILT}</g>`,
  silver_rapier: `<g ${DIAGONAL}><path d="M24 1 L25.6 6 V32 H22.4 V6 Z" fill="#c9d8e8"/><path d="M15 33 A9 7 0 0 1 33 33 Z" fill="#7d93ab"/>${HILT}</g>`,
  steel_axe: `<g ${DIAGONAL}><rect x="22" y="5" width="4" height="40" rx="1.5" fill="#7a5230"/><path d="M26 7 Q40 5 41 17 Q36 25 26 21 Z" fill="#9aa8b3"/><path d="M41 17 Q36 25 26 21 L26 18 Q35 20 41 17 Z" fill="#6e7d88"/></g>`,
  orcish_cleaver: `<g ${DIAGONAL}><rect x="22" y="4" width="4" height="42" rx="1.5" fill="#5b3a1e"/><path d="M26 5 Q42 3 43 17 Q37 27 26 22 Z M22 5 Q6 3 5 17 Q11 27 22 22 Z" fill="#7f8f6a"/><path d="M43 17 Q37 27 26 22 V19 Q36 22 43 17 Z M5 17 Q11 27 22 22 V19 Q12 22 5 17 Z" fill="#58664a"/></g>`,
  primary_key: `<g ${DIAGONAL}><circle cx="24" cy="38" r="7" fill="none" stroke="#d9a93c" stroke-width="4"/><path d="M24 2 L27 7 V31 H21 V7 Z" fill="#8f7bff"/><path d="M27 8 H34 V12 H30 V15 H34 V19 H27 Z" fill="#8f7bff"/></g>`,
  throwing_knives: knife(-9, -18) + knife(9, 18) + knife(0, 0),
  hunting_bow: bow('#8a5a33'), elven_longbow: bow('#2f8f5b'),
  apprentice_staff: staff('#3fa7a0', '#c9fff6'), storm_staff: `${staff('#3f7fe0', '#d5e8ff')}<path d="M9 5 L4 14 H9 L6 22" fill="none" stroke="#e2b84c" stroke-width="2.4"/>`,

  cloth_tunic: torso('#b79b72', '<path d="M14 31 H34" stroke="#7a5230" stroke-width="3"/>'),
  leather_vest: torso('#8a5a33', '<path d="M24 11 V42 M20 16 L28 20 M20 23 L28 27 M20 30 L28 34" stroke="#4d2f17" stroke-width="1.8"/>'),
  wolf_pelt: torso('#7c858c', '<path d="M8 14 L13 22 L17 15 L21 24 L25 16 L29 24 L32 15 L36 22 L40 14 L33 6 L28 5 Q24 10 20 5 L15 6 Z" fill="#b9c2c8"/>'),
  chainmail: torso('#8f9ba5', [17, 23, 29, 35].map((y) => `<path d="M14 ${y} q2.5 4 5 0 q2.5 4 5 0 q2.5 4 5 0 q2.5 4 5 0" fill="none" stroke="#5b6872" stroke-width="1.6"/>`).join('')),
  bone_plate: torso('#4a4640', '<path d="M24 12 V38 M16 18 Q24 23 32 18 M16 25 Q24 30 32 25 M17 32 Q24 37 31 32" fill="none" stroke="#efe6cf" stroke-width="3" stroke-linecap="round"/>'),
  knight_armor: torso('#b4c0ca', '<path d="M24 14 V34 M17 21 H31" stroke="#2454a0" stroke-width="4"/><path d="M14 38 H34" stroke="#6e7d88" stroke-width="3"/>'),
  dragonscale: torso('#a63a22', [17, 24, 31, 38].map((y, i) => `<path d="M${i % 2 ? 14 : 16.5} ${y} l3.5 4 l3.5 -4 l3.5 4 l3.5 -4 ${i % 2 ? 'l3 3.4 l2.6 -3.4' : ''}" fill="none" stroke="#ffb35c" stroke-width="1.8"/>`).join('')),
  normal_form: `<path d="M17 6 Q24 11 31 6 L41 16 L36 23 L33 21 L38 44 H10 L15 21 L12 23 L7 16 Z" fill="#54479c"/><path d="M24 9 V44" stroke="#8ff5e6" stroke-width="2"/><path d="M13 36 H35" stroke="#8ff5e6" stroke-width="2"/>`,

  stale_bread: '<path d="M5 27 Q5 13 24 13 Q43 13 43 27 Q43 36 36 36 H12 Q5 36 5 27 Z" fill="#c98f4a"/><path d="M14 17 L18 26 M22 15 L26 25 M31 16 L34 25" stroke="#8a5a2b" stroke-width="2.6" stroke-linecap="round"/>',
  health_potion: flask('#d63c4b', '#ffb3ba'), herbal_tonic: flask('#4a9d4e', '#c5f0b8'),
  greater_potion: `${flask('#b3205a', '#ffc0da')}<path d="M24 29 V39 M19 34 H29" stroke="#fff" stroke-width="3"/>`,
  phoenix_tear: '<path d="M24 3 Q40 24 37 33 Q34 45 24 45 Q14 45 11 33 Q8 24 24 3 Z" fill="#f08a24"/><path d="M24 17 Q32 29 30 35 Q28 41 24 41 Q20 41 18 35 Q16 29 24 17 Z" fill="#ffe08a"/>',

  power_strike: badge('#8a4a1c', '<path d="M24 6 L28 18 L41 15 L32 24 L41 34 L28 30 L24 42 L20 30 L7 34 L16 24 L7 15 L20 18 Z" fill="#ffc94a"/>'),
  soul_drain: badge('#3b2a5e', '<path d="M24 40 Q8 28 9 18 Q12 9 20 13 L24 17 L28 13 Q36 9 39 18 Q40 28 24 40 Z" fill="#8dffb0"/><path d="M24 34 V20 M19 25 L24 20 L29 25" fill="none" stroke="#1d4430" stroke-width="3"/>'),
  whirlwind: badge('#1f5a63', '<path d="M8 14 H33 Q41 14 40 20 Q38 25 32 22 M11 23 H27 M13 31 H32 Q38 31 37 36 Q35 40 30 38" fill="none" stroke="#d3fbff" stroke-width="3.6" stroke-linecap="round"/>'),
  dragon_breath: badge('#7c2219', '<path d="M25 6 Q38 18 36 30 Q34 42 24 42 Q12 42 12 30 Q12 23 18 18 Q18 24 22 25 Q26 16 25 6 Z" fill="#ff8a2a"/><path d="M24 26 Q31 32 28 37 Q26 40 23 39 Q18 38 19 33 Q20 30 24 26 Z" fill="#ffe08a"/>'),
  rollback: badge('#2a2360', '<path d="M13 17 A14 14 0 1 1 10 27" fill="none" stroke="#8ff5e6" stroke-width="4" stroke-linecap="round"/><path d="M7 9 L12 21 L22 14 Z" fill="#8ff5e6"/><path d="M24 17 V25 L30 28" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round"/>'),
};
const GENERAL = {
  all: '<path d="M8 8 H21 V21 H8 Z M27 8 H40 V21 H27 Z M8 27 H21 V40 H8 Z M27 27 H40 V40 H27 Z" fill="currentColor"/>',
  melee: DRAWINGS.iron_sword, ranged: DRAWINGS.hunting_bow, magic: DRAWINGS.apprentice_staff, weapon: DRAWINGS.iron_sword,
  armor: DRAWINGS.knight_armor, potion: DRAWINGS.health_potion, skill: DRAWINGS.power_strike,
  shield: '<path d="M24 4 L41 10 V23 Q41 37 24 45 Q7 37 7 23 V10 Z" fill="#2f6fb0"/><path d="M24 4 L41 10 V23 Q41 37 24 45 Z" fill="#24588d"/><path d="M24 13 V34 M15 21 H33" stroke="#ffe08a" stroke-width="4"/>',
  unknown: '<text x="24" y="34" text-anchor="middle" font-size="28" fill="currentColor">?</text>',
};

function draw(picture) {
  const holder = document.createElement('template');
  holder.innerHTML = `<svg viewBox="0 0 48 48" aria-hidden="true">${picture}</svg>`;
  return holder.content.firstChild;
}

export function itemIcon(item, size = '') {
  const frame = document.createElement('div');
  frame.className = `icon frame-${item.rarity} ${size}`;
  frame.append(draw(DRAWINGS[item._id] ?? GENERAL[item.type] ?? GENERAL.unknown));
  return frame;
}

export const symbol = (name) => draw(GENERAL[name] ?? GENERAL.unknown);
