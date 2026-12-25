// Reports to run during the demo:
//   mongosh loot_ledger_simple --quiet db/demos/reports.mongodb.js

print('One battle: its turns are embedded, so no join is needed');
printjson(db.combat_logs.findOne({ status: 'won' }, { turns: { $slice: 2 } }));

print('\nItems in one collection can have different fields');
printjson(db.item_templates.find({ _id: { $in: ['dragon_blade', 'chainmail', 'health_potion'] } }).toArray());

print('\nWin rate by monster (aggregation pipeline)');
printjson(db.combat_logs.aggregate([
  { $match: { status: { $in: ['won', 'lost'] } } },
  { $group: {
    _id: '$monsterId',
    battles: { $sum: 1 },
    wins: { $sum: { $cond: [{ $eq: ['$status', 'won'] }, 1, 0] } },
  } },
  { $project: { battles: 1, winRate: { $round: [{ $multiply: [100, { $divide: ['$wins', '$battles'] }] }, 0] } } },
  { $sort: { winRate: 1 } },
]).toArray());

print('\nThe validation rules refuse a weapon without damage');
try {
  db.item_templates.insertOne({ _id: 'broken', name: 'Broken', type: 'weapon', rarity: 'common' });
} catch (error) {
  print('Refused:', error.message);
}
