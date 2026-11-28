# ☁ Haus & Hold

A cozy Pokémon card wishlist. Anyone can sign up with a username and password, search every English card, save the ones they want (with today's TCGplayer price), group them with their own tags, and share a read-only link to their list.

- **Card data and prices:** [TCGdex](https://tcgdex.dev). It's free and needs no key.
- **Accounts and saved lists:** [Supabase](https://supabase.com), on the free plan.
- **Hosting:** GitHub Pages, also free.

---

## What's in this folder

| File | What it does |
|---|---|
| `index.html` | The page skeleton. You rarely need to touch it. |
| `styles.css` | All the colors and layout. Change the values at the top to re-theme the site. |
| `config.js` | **The file you edit.** It holds your Supabase keys, the site title, and the quick-search buttons. |
| `app.js` | Everything the site does. It's split into numbered sections with comments. |
| `tcgdex.js` | Talks to the card database and works out the prices. |
| `supabase-setup.sql` | Creates the database tables and security rules. You run it once in Supabase. |

---

## Setup (about 20–30 minutes, one time)

### 1. Create a Supabase project
1. Go to [supabase.com](https://supabase.com) and sign up. Signing in with GitHub is easiest.
2. Click **New project**. Give it a name (like `haus-and-hold`), make up a database password and save it somewhere, pick the region closest to you, and click **Create**.
3. Wait a minute or two while it sets up.

### 2. Create the tables
1. In the left sidebar, open **SQL Editor** and click **New query**.
2. Open `supabase-setup.sql`, copy **everything**, and paste it in.
3. Click **Run**. It should say "Success. No rows returned."

### 3. Turn on username logins (important!)
1. In the sidebar, go to **Authentication** and open **Sign In / Providers**. On older dashboards this is called **Providers**.
2. Open **Email**. Leave it **enabled**, but switch **"Confirm email" OFF**. Click **Save**.

> Why: Supabase logins use an email behind the scenes. The site quietly turns the username `maus` into `maus@ed5e.github.io`. Since that address isn't a real inbox, email confirmation has to be off or nobody could finish signing up.

### 4. Connect the site to Supabase
1. Click the **Connect** button at the top of the dashboard, or go to **Project Settings** and open **API Keys** / **Data API**.
2. Copy the **Project URL** (it looks like `https://abcdefgh.supabase.co`).
3. Copy the **publishable key** (it starts with `sb_publishable_`). If you only see legacy keys, copy the **anon / public** one instead.
4. Open `config.js` and paste both values in.

> ✅ The publishable/anon key is meant to be public. The security rules from step 2 stop anyone from editing a list that isn't theirs.
> ❌ **Never** put the `secret` or `service_role` key in this site.

While you're in `config.js`, you can also change `SITE_TITLE`, `TAGLINE`, and `FEATURED_SEARCHES`.

### 5. Put it on GitHub Pages
1. On GitHub, click **New repository**. Name it `wishlist` and make it **Public** (free Pages needs that).
2. On the new repo page, click **Add file**, then **Upload files**. Drag in **all the files from this folder**, then click **Commit changes**.
3. In the repo, go to **Settings**, then **Pages**. Under "Build and deployment", set **Source** to **Deploy from a branch**, choose `main` and `/ (root)`, and click **Save**.
4. After a minute or two, the site is live at **https://ed5e.github.io/wishlist/**.

To update the site later, upload the changed files again the same way. It redeploys automatically.

### 6. Try it
Sign up with a test account, search "Maushold", add a card, and open **Share**. Then delete the test account (see below) before you give her the link.

---

## Everyday admin

**Someone forgot their password.** In Supabase, open **SQL Editor** and run this, changing the two quoted parts:

```sql
update auth.users
set encrypted_password = extensions.crypt('their-new-password', extensions.gen_salt('bf'))
where email = 'theirusername@ed5e.github.io';
```

Then tell them their new password. They can log in with it right away.

**Delete an account.** Go to **Authentication**, then **Users**, find `username@ed5e.github.io`, and choose **Delete user** from the "…" menu. Their wishlist is deleted with it.

**See everyone's data.** **Table Editor** shows the `profiles` and `wishlist_items` tables.

**The site says it can't reach the server.** Free Supabase projects can pause after about a week with no visits. Open the Supabase dashboard and click **Restore / Resume project**.

---

## Good to know

- **Lists are public by design.** Anyone who knows a username can view that list, including tags and notes, but only the owner can change it. Don't put anything private in notes.
- **Prices** are TCGplayer market prices in USD, via TCGdex. They update daily, and the site fetches fresh ones each time a list is opened. If a card has several printings (normal, reverse holo…), she picks which one she wants, and that's the price shown.
- **Missing cards?** Use **+ Add a card by hand** with an image link. This is good for promos or anything the search doesn't find.
- **Testing on your own computer:** double-clicking `index.html` won't work, because browsers block this kind of script from plain files. In this folder, run `python -m http.server` and visit `http://localhost:8000`, or use VS Code's "Live Server" extension.

## Ideas for later
- A "Got it! 🎉" button that moves cards into a separate *Collection* tab
- Price-drop highlights, by comparing today's price with the saved one
- Uploading her own photos (Supabase Storage)
- Choosing an accent color per account
