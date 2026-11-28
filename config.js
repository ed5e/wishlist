// ─────────────────────────────────────────────────────────────
//  config.js — the ONLY file you need to edit to get running.
//  (See README.md, step 4, for where to find these values.)
// ─────────────────────────────────────────────────────────────

export const CONFIG = {
  // What shows at the top of the site and on the login page.
  SITE_TITLE: 'Haus & Hold',
  TAGLINE: 'A cozy little sky for the Pokémon cards you’re dreaming of.',

  // From Supabase → Project Settings → API (or "Connect").
  // The URL looks like https://abcdefghijkl.supabase.co
  SUPABASE_URL: 'https://orvhxbcbhutiozoyhfzz.supabase.co',

  // The *publishable* key (starts with sb_publishable_) or the legacy
  // "anon public" key. Both are safe to put in public code.
  // NEVER paste the "secret" or "service_role" key here.
  SUPABASE_KEY: 'sb_publishable_bL-e2Ulb0jrk0RbR40U7lw_x9ee5yTJ',

  // Supabase logins need an email behind the scenes, so a username like
  // "maus" quietly becomes "maus@ed5e.github.io". No email is ever sent.
  // Don't change this after people have signed up, or they can't log in.
  FAKE_EMAIL_DOMAIN: 'ed5e.github.io',

  // Quick-search buttons shown under the search bar.
  FEATURED_SEARCHES: ['Maushold', 'Tandemaus'],
};