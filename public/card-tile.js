// The root of a card tile, in every view that shows one (F0.24-2). It carries what each tile owes:
// `card-done` when the card's status is a done status (styles.css greys and strikes its
// title through) and data-card (card-root.js: the card menu and the fields on a tile read it). The
// view gives the tag, its own classes and attributes, and the content.
import { esc } from "./escape.js";
import { configOf } from "./source-join.js";
import { isDone } from "./workflow-model.js";

export const cardTile = (config, t, tag, className, attributes, content) =>
  `<${tag} class="${className}${isDone(configOf(config, t), t) ? " card-done" : ""}" data-card="${esc(t.id)}" ${attributes}>${content}</${tag}>`;
