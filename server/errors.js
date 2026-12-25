// An error whose message is safe to show to the player.
export class GameError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Reads a positive whole number from user input, such as an id in a URL.
export function toId(value) {
  const id = Number(value);
  if (!Number.isInteger(id) || id < 1 || id > 2147483647) throw new GameError(400, 'Invalid id');
  return id;
}
