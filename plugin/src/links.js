// The links obsidian://pencils. They only open a place: a link from another person changes nothing.
//   ?card=GARD-12           a card, by its key or by its ID
//   ?project=GARD&view=list a view, or a board with &board=…; a project has its key, its ID or its title
//   ?view=today             the list "Today" of the panel, which has the cards of all projects
//   ?new=card&project=GARD  the form of a new card
//   ?new=document&project=GARD&title=… the form of a new document: only the press of a person makes one
const PAGE = /^(?:null\/|about:srcdoc)#project\/([\w-]+)\/board\/([\w-]+)/; // what the page copies as the link of a board, or of a frame on it
const same = (a, b) => String(a ?? "").toLowerCase() === String(b ?? "").toLowerCase();

export function shared(text, vault) {
  const [, project, board] = PAGE.exec(text) || [];
  if (!project) return text;
  // Encoded by hand, because Obsidian does not read "+" as a space.
  return `obsidian://pencils?${Object.entries({ vault, project, view: "board", board }).map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join("&")}`;
}

// What a link asks for: { card }, { form: the project }, { document: its project and title }, { place }, { today } or { error }. `cards` gives the cards of a project.
export function follow({ card, project, view, board, new: form, title = "" }, projects, cards) {
  if (card) {
    for (const one of projects) for (const { id, key } of cards(one.id)) if (same(id, card) || same(key, card)) return { card: { project: one.id, id } };
    return { error: `There is no card "${card}" here.` };
  }
  const one = project && (projects.find(({ id, key }) => same(id, project) || same(key, project)) || projects.find(({ title }) => same(title, project)));
  if (project && !one) return { error: `There is no project "${project}" here.` };
  if (form === "document") {
    if (!one) return { error: "This link has no project for the new document." };
    const text = title.trim();
    return text.length > 300 ? { error: "The title in this link is too long. A title has 300 characters or fewer." } : { document: { project: one, title: text } };
  }
  if (form) return form === "card" ? { form: one?.id } : { error: `Pencils cannot make "${form}" from a link.` };
  if (!one) return same(view, "today") ? { today: true } : { error: "This link has no project and no card." };
  const place = one.places.find((place) => !place.document && (board ? place.view === "board" && same(place.board, board) : same(place.view, view || "list"))) || (!view && !board && one.places[0]);
  return place ? { place } : { error: `"${one.title}" does not have this view or board.` };
}
