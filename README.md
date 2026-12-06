# Focus — video meetings

Focus is a browser video-meeting app. Start a meeting, share the link, and talk face to face with up to 100 people (12 without the Cloudflare video server).

## What it does

- **New meeting** in one click, with a meeting ID like `123-456-789` and an invite link
- **Join** by typing the meeting ID or pasting the link
- **Camera and mic check** before you join
- **Video and audio** for everyone (peer-to-peer WebRTC)
- **Mute / unmute** and **start / stop video**
- **Share screen**
- **Chat** with everyone in the meeting
- **People list** showing who is muted, on camera, sharing, or has a hand up
- **Gallery view** (everyone in a grid) and **Speaker view** (whoever is talking is big; double-click or pin anyone)
- **Raise hand** and **reactions** (👍 👏 ❤️ 😂 😮 🎉)
- **Host controls:** mute one person or everyone, lower a hand, remove someone, make someone else host, lock the meeting, end the meeting for everyone
- If the host leaves, the next person automatically becomes host
- Keyboard shortcuts: **Alt+A** mic, **Alt+V** camera, **Alt+S** share screen, **Alt+H** chat

## Put it online for free on Cloudflare (up to 100 people, clean link)

On Cloudflare, Focus gets a clean link such as `https://focus-app.pages.dev` and uses the Cloudflare Realtime video server, so meetings can have up to 100 people. Cloudflare's free allowance is 1,000 GB of video a month.

1. **Video server:** in the Cloudflare dashboard open **Realtime → Serverless SFU**, create an application, and copy its **App ID** and **App Token**.
2. **Website:** open **Workers & Pages → Create → Pages → Connect to Git**, pick this repository, and use:
   - Project name: `focus-app` (this becomes the link)
   - Framework preset: *None*, Build command: *(empty)*, Build output directory: `docs`
3. In the new Pages project open **Settings → Variables and Secrets** and add `SFU_APP_ID` (the App ID) and `SFU_APP_SECRET` (the App Token, type *Secret*). Then open **Deployments** and choose **Retry deployment**.

The home page says "up to 100 people" when the video server is working. The secret stays in Cloudflare; `functions/api/sfu/` is a small proxy that browsers talk to.

## Or on GitHub Pages (up to 12 people)

1. On GitHub, open this repository, then **Settings → Pages**.
2. Set **Source** to *Deploy from a branch*, **Branch** to `main`, folder `/docs`, and press **Save**.

Without the video server, video goes directly between browsers, which works for up to 12 people.

## Run it on your computer

1. Install **Node.js** (version 18 or newer) from https://nodejs.org
2. In this folder run `npm install` and then `npm start`.
3. Open **http://localhost:3000**.

## Good to know

- In large meetings each person receives everyone's audio, but only the video of people on their screen (Gallery shows 25 per page; use the arrows for more).
- Some strict office or mobile networks block peer-to-peer connections. To fix that, add a TURN server (for example from Twilio, Metered, or your own coturn) to the `ICE` list at the top of `docs/app.js`.
- Screen sharing works on desktop browsers. Phones can join, talk and chat, but most mobile browsers cannot share their screen.
- Nothing is saved: meetings and chat disappear when everyone leaves. No database tables are used.
- Host controls are enforced by each person's browser, which is fine for friends and family but not for meetings with strangers who might tamper with the page.

## Rename the app

Change `appName` in `docs/config.js`. Every place in the app uses it.

## Files

- `docs/index.html` — the page layout
- `docs/style.css` — the Focus look
- `docs/app.js` — video, audio, screen share, chat, and all the buttons
- `docs/realtime.js` — meeting rooms, people list and host controls over Supabase Realtime
- `docs/config.js` — app name, Supabase project address and public key
- `docs/sfu.js` — large-meeting video through Cloudflare Realtime
- `functions/api/sfu/[[path]].js` — Cloudflare Pages Function that keeps the video server secret safe
- `docs/supabase.js` — Supabase client library (v2.99.3)
- `docs/logo.svg` — the Focus logo
- `server.js` — optional local web server
