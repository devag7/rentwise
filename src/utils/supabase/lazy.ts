/**
 * The Supabase browser client, fetched when it is first needed. It is about
 * 60 KB of JavaScript, and most visits only read pages the server already made.
 */
export const getClient = () => import('./client').then((m) => m.createClient());

/** True when this browser holds a sign-in, or has just come from a link in an email that makes one. */
export const mayHaveSession = () =>
    /(?:^|;\s*)sb-[^=]+-auth-token(?:\.\d+)?=/.test(document.cookie) || /[?&]code=/.test(location.search) || /access_token=/.test(location.hash);
