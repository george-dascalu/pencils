// One attribute names the card that an element shows, in every view (F0.23-99): the card's root
// carries data-card="<id>". The card menu and the row editor read it. A view keeps an attribute of
// its own for its drag (data-task-order-row, data-drag-task, data-calendar-card, data-timeline-row),
// and a copy of a card that drops that attribute drops data-card too. test/card-root.test.js checks
// the roots, the copies and that no module looks a card up from the views' attributes.
export const CARD = "[data-card]";
export const cardRoot = (el) => el?.closest?.(CARD) ?? null;
