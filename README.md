# Focus — video meetings

Focus is a browser video-meeting app. Start a meeting, share the link, and talk face to face with up to 12 people.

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

## Put it online for free (GitHub Pages, no card needed)

Focus is a static website. People find each other through Supabase Realtime (set in `docs/config.js`), and video goes directly between browsers.

1. On GitHub, open this repository, then **Settings → Pages**.
2. Under **Build and deployment**, set **Source** to *Deploy from a branch*, **Branch** to `main`, folder `/docs`, and press **Save**.
3. After 1–2 minutes the page shows your link, like `https://<your-username>.github.io/focus/`. Share meeting links from there.

## Run it on your computer

1. Install **Node.js** (version 18 or newer) from https://nodejs.org
2. In this folder run `npm install` and then `npm start`.
3. Open **http://localhost:3000**.

## Good to know

- Video goes directly between participants (peer-to-peer), which works best for small meetings (up to about 6–8 people with video on).
- Some strict office or mobile networks block peer-to-peer connections. To fix that, add a TURN server (for example from Twilio, Metered, or your own coturn) to the `ICE` list at the top of `docs/app.js`.
- Screen sharing works on desktop browsers. Phones can join, talk and chat, but most mobile browsers cannot share their screen.
- Nothing is saved: meetings and chat disappear when everyone leaves. No database tables are used.
- Host controls are enforced by each person's browser, which is fine for friends and family but not for meetings with strangers who might tamper with the page.

## Files

- `docs/index.html` — the page layout
- `docs/style.css` — the Focus look
- `docs/app.js` — video, audio, screen share, chat, and all the buttons
- `docs/realtime.js` — meeting rooms, people list and host controls over Supabase Realtime
- `docs/config.js` — Supabase project address and public key
- `docs/supabase.js` — Supabase client library (v2.99.3)
- `docs/logo.svg` — the Focus logo
- `server.js` — optional local web server
