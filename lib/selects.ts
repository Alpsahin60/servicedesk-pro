// Zentrale Auswahl für Benutzerfelder, die angezeigt werden dürfen.
// Benutzer-Relationen immer mit `select` laden, nie komplett: sonst käme der Passwort-Hash mit.
export const publicUserSelect = { id: true, name: true, email: true, role: true } as const
