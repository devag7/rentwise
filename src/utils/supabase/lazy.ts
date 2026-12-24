/**
 * The Supabase browser client, fetched when it is first needed. It is about
 * 60 KB of JavaScript, and most visits only read pages the server already made.
 */
export const getClient = () => import('./client').then((m) => m.createClient());

/** True when this browser holds a sign-in, so there is a session worth reading. */
export const mayHaveSession = () => /(?:^|;\s*)sb-[^=]+-auth-token/.test(document.cookie);
