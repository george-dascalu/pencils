// Work that lives only in this tab's memory: a draft kept after its panel closes, an upload in
// steps. A reload for a new release waits for it (F0.23-74; `unsent` in app.js). A module that
// keeps such work adds a check here.
const checks = new Set();
export const keepsWork = (check) => void checks.add(check);
// A check that fails holds the reload back.
export const hasUnsentWork = () => [...checks].some((check) => {
  try {
    return !!check();
  } catch {
    return true;
  }
});
