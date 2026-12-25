// Joins PostgreSQL rows to their MongoDB item descriptions.
// No single query can span both databases, so the app does the join.
import { itemTemplates } from '../db/mongo.js';
import { enhanced } from '../game/enhance.js';

export async function withTemplates(rows) {
  const ids = [...new Set(rows.map((row) => row.template_id))];
  const templates = await itemTemplates.find({ _id: { $in: ids } }).toArray();
  const byId = new Map(templates.map((template) => [template._id, template]));
  return rows.map(({ template_id, ...row }) => ({
    ...row,
    // An enhanced item gets its better stats here, so every page and battle agrees.
    template: byId.has(template_id) ? enhanced(byId.get(template_id), row.enhancement)
      : { _id: template_id, name: `Unknown item (${template_id})`, type: 'unknown', rarity: 'common' },
  }));
}
