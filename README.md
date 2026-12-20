# 🏝️ Isla ni Kuya

A quest game for the Siquijor trip. Kuya is the game; we're the island boys and island girls.
It's one game for the whole group: everyone signs up once with a name and a 4-digit PIN, and when
the trip starts Kuya deals them a hand of quests: island side quests ("Swing from the rope at Cambugahay Falls"), Kuya's tasks in the style of Pinoy Big Brother
("Confession room: rate the trip so far"), and secret tasks. Finish one, tap **Quest done**, attach
a photo or video, and claim the points. Every photo and video is saved to one shared Google Drive
folder, so the group's trip media ends up in one place.

It's a web app that installs to the Home Screen (a PWA). That's free, needs no App Store, and works
on iPhone and Android. Hosting is GitHub Pages, game state is Firebase (anonymous sign-in +
Firestore), and uploads go to Google Drive through a small Apps Script that runs as you.

## Install it on your phone

- **iPhone:** open the link in **Safari** → Share → **Add to Home Screen** → open it from the icon.
- **Android:** open the link in Chrome → **Install app** (or ⋮ → Add to Home screen).

Your name and PIN log you in on any phone. On iPhone the Home Screen app keeps its own login,
separate from Safari, so if you signed up in Safari, just log in again from the icon.

## How the game runs

- **One game, at `games/ISLA`.** People can sign up any time before the trip. Names are unique
  ("Ana" and "ana" are the same person).
- **The first person to sign up is the admin.** Sign up yourself right after deploying. The admin
  opens the island when the trip starts (that's when quests are dealt), ends the game on the last
  day, can void a claim, and can remove a player (a duplicate or a stranger). Nobody else sees an
  admin role; Kuya is the game.
- **Kuya deals his tasks at 10 AM, 3 PM and 8 PM** (Manila time) every day the island is open:
  each islander gets their own random Kuya's task on top of their 4 side quests. The deadline counts
  from the drop time, not from when someone opens the app: 2 hours for easy ones, 4 for medium, 8 for
  hard, day and night. Someone who opens the app late gets every drop they missed, with less time
  left (or already "Time's up"). When time runs out, the card stays in the hand until the player
  clears it with a sorry video. Side quests and secret tasks have no limit. Change the times in
  `KUYA_DROP_HOURS` and the limits in `KUYA_HOURS` (src/quests.ts).
- **Barang (the voodoo doll 🪆):** when the island opens, the admin's app hands the doll to a random
  islander. The holder has 3 hours to put a barang 🪲 on someone, or it backfires on them and Kuya
  passes the doll on. The victim gets 2 hours to break it with a ritual on camera (from `RITUALS`),
  or says sorry to Kuya, and gets the doll next. They can't curse back whoever cursed them. The
  doll sleeps from 12 MN to 8 AM, so those hours don't count. Timings are in `BARANG`
  (src/quests.ts); the rules enforce at least 3 and 2 hours.
- **Inside jokes and Siquijor:** afam quests (always ask before filming anyone), motorbike quests
  (helmets on, the driver never films), music-video and viral-meme Kuya's tasks, and Not Kenneth
  quests. Those only show up when someone whose name starts with "Ken" is playing, and never for
  Kenneth himself (`KENNETH` in src/quests.ts).
- **Secret tasks are harder and worth double:** 2, 4 or 6 points by difficulty (`SECRET_POINTS` in
  src/quests.ts). If anyone catches on before the player is done, it doesn't count. The rules allow
  up to 6 points per claim.
- **Sounds:** short effects made in code (quest done, Kuya's drop, time's up, sorry, new post), with
  a 🔊 switch at the top. On iPhone the silent switch mutes them. There are no push notifications,
  so people only hear a drop while the app is open.
- **Background music** is an original chill tropical-house track (100 BPM, about 2 minutes, loops)
  composed in code by `scripts/make-bgm.py`, so there's nothing to license. Re-run it to regenerate
  (needs numpy, scipy and ffmpeg). There's a 🎵 switch at the top. To use a different track, replace
  `src/assets/bgm-isla.mp3`, but only with one whose license allows hosting it on a public website:
  this repo and the site are public.
- **Skipping is unlimited, but it costs a sorry video.** To skip a quest, a player records a selfie
  video saying sorry to Kuya (the app suggests a line). It goes on the feed and into Drive, the
  scoreboard shows everyone's 🙇 count, and whoever said sorry the most gets *Pinakamahinang
  nilalang* when the game ends.
- **Test runs:** the admin can open the island, play a bit, then tap **Reset the game**. That sets
  everyone back to 0 points and 0 sorries, wipes the feed, and closes the island again. Sign-ups and
  PINs stay. Test photos stay in Drive, so delete them there.
- **Forgot a PIN?** PINs can't be read in the app. In the Firebase console, open Firestore →
  `games/ISLA/pins/<their-name>` and change `pin` to a new 4-digit value.
- Anyone with the link can sign up, so share it only with the group. The admin can remove strays.

## Play modes

- **Online** (Firebase configured): the real thing, shared across phones.
- **Local** (no Firebase config): each browser tab acts as a separate phone and data stays in that
  browser. Good for trying it out and for development.
- **Uploads** turn on when `VITE_UPLOAD_URL` is set. Without it, quests are claimed on the honor system.

## Setup

### 1. Firebase (game state), ~5 minutes

Use a **new** Firebase project, not Sly's: these rules differ, and publishing them there would break Sly.

1. Go to <https://console.firebase.google.com> and **Create a project** (Analytics isn't needed). The free Spark plan is enough.
2. **Build → Authentication → Get started → Sign-in method → Anonymous → Enable.**
3. **Build → Firestore Database → Create database** (production mode; `asia-southeast1` is closest).
4. In Firestore **Rules**, paste the contents of [`firestore.rules`](firestore.rules) and **Publish**.
   Do this again whenever `firestore.rules` changes, or publish from the terminal after a one-time
   `npx firebase-tools@13 login`: `npx firebase-tools@13 deploy --only firestore:rules`.
5. **Project settings → General → Your apps → Web (`</>`)**: register an app and copy the config values.
6. **Authentication → Settings → Authorized domains**: add `<your-github-user>.github.io`.

The Firebase web config is not a secret. Access is controlled by `firestore.rules`.

### 2. Google Drive uploads, ~10 minutes

Uploads are saved in **your** Google Drive, laid out like this:

```
Isla ni Kuya/
  Ana/
    2027-05-14 16.20 Swing from the rope into the water at Cambugahay Falls. – Ana (IMG_0042).MOV
```

1. Go to <https://script.google.com> → **New project**. Name it "Isla ni Kuya uploads".
2. **Project Settings** (gear icon) → tick **Show "appsscript.json" manifest file in editor**.
3. Back in the **Editor**, replace `Code.gs` with [`drive-upload/Code.gs`](drive-upload/Code.gs) and
   `appsscript.json` with [`drive-upload/appsscript.json`](drive-upload/appsscript.json). Save.
4. **Project Settings → Script properties → Add script property**: `FIREBASE_PROJECT_ID` = your
   Firebase project id. With this set, only signed-up players can upload.
5. **Deploy → New deployment →** type **Web app**, *Execute as:* **Me**, *Who has access:* **Anyone** → **Deploy**.
   Authorize it with your Google account. Google warns that the app isn't verified, because it's
   your own script: **Advanced → Go to Isla ni Kuya uploads**.
6. Copy the **Web app URL** (it ends in `/exec`). That's `VITE_UPLOAD_URL`. Opening it in a browser
   should show `{"ok":true,...}`.

To change the script later, use **Deploy → Manage deployments → ✏️ → Version: New version**. That keeps the same URL.

Optional script properties:

| Property | Meaning |
| --- | --- |
| `FOLDER_ID` | Save into an existing Drive folder. If unset, "Isla ni Kuya" is created in My Drive on the first upload. |
| `SHARE_LINKS` | `false` keeps files private. By default, uploads are viewable by anyone with the link, which the in-app thumbnails and the "Open the shared Drive folder" button need. |

Things to know:
- **Storage:** uploads count against your Google storage (15 GB free, shared with Gmail and Photos). A trip's worth of videos can use several GB.
- **Keep the app open while uploading.** iPhones pause web apps in the background. Uploads resume from where they stopped when the app reopens, even after closing it, and they retry on bad signal. Points count as soon as you claim, so a slow upload never delays the score.
- Files up to 1 GB each, and up to 10 per quest.

### 3. Deploy to GitHub Pages

1. Push this repo to GitHub, then **Settings → Pages → Source: GitHub Actions**.
2. **Settings → Secrets and variables → Actions → Variables**: add `VITE_FIREBASE_API_KEY`,
   `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_APP_ID` and `VITE_UPLOAD_URL`.
3. Run the **Deploy to GitHub Pages** workflow (it also runs on every push to `main`).

## Develop

```sh
npm install
npm run dev                  # local mode
cp .env.example .env.local   # fill in to develop against Firebase and Drive
```

- Quests live in [`src/quests.ts`](src/quests.ts). `{target}` is replaced with a random other player's name. Add new quests at the end of a list, or in a new list appended to `QUESTS`, so existing quest ids stay stable.
- Uploads: [`src/uploads.ts`](src/uploads.ts) (queue, chunking, resume) and [`drive-upload/Code.gs`](drive-upload/Code.gs) (the Drive side).
- The service worker ([`public/sw.js`](public/sw.js)) only runs in production builds. Bump `CACHE` in it if you change which files it pre-caches.
