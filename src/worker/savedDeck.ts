// Legacy decks and decks without a sideboard store a bare array.
// Consumers must take only cards when building a match snapshot.
export function readSavedDeck(json: string) {
  const value = JSON.parse(json);
  return Array.isArray(value) ? { cards: value } : { cards: value.cards, sideboard: value.sideboard };
}
