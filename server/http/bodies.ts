// What the body of a request can be, and its size in bytes. The Obsidian plugin has no HTTP server and checks the same.
import { BOARD_LIMITS } from "../../public/board-limits.js";
import { DOCUMENT_CHARACTERS } from "../../public/document-performance.js";

export interface BodyRule {
  schema: { type: string; [key: string]: unknown };
  bytes: number;
}
const text = (maxLength: number) => ({ type: "string", maxLength });
const object = { type: "object", additionalProperties: true };
const note = (characters: number) => ({
  title: { ...text(300), minLength: 1 },
  body: text(characters),
  revision: { type: "string" },
  folder: { type: ["string", "null"] },
});
export const BODY: BodyRule = { schema: object, bytes: 2_000_000 };
// By the part of the address after the project, as in /api/projects/:project/tasks.
export const BODIES: Record<string, BodyRule> = {
  documents: { schema: { ...object, properties: note(DOCUMENT_CHARACTERS) }, bytes: 8_000_000 },
  tasks: { schema: { ...object, properties: { ...note(200_000), priority: { enum: ["none", "low", "medium", "high", "urgent", null] } } }, bytes: 2_000_000 },
  boards: { schema: object, bytes: BOARD_LIMITS.requestBytes },
  attachments: { schema: object, bytes: 16_000_000 },
  import: { schema: object, bytes: 16_000_000 },
};
