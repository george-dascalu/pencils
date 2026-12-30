// Who may open a project that holds private source data. On its own, so that a module that only asks this loads no
// ciphers and no source readers (the plugin for Obsidian has neither).
export function sourceAccess(user, project) {
  return (
    !!user &&
    (!project.source_owner ||
      user.admin ||
      project.source_owner === user.username)
  );
}
