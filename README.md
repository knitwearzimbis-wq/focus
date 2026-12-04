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

## Run it on your computer

1. Install **Node.js** (version 18 or newer) from https://nodejs.org
2. Open a terminal in this `focus` folder and run:
   ```
   npm install
   npm start
   ```
3. Open **http://localhost:3000** in Chrome, Edge, Firefox, or Safari.
4. Type your name, press **New meeting**, and allow camera and microphone.
5. To try it alone, copy the invite link (click the meeting ID at the top) and open it in a second browser tab.

## Meet with other people

Browsers only allow camera and microphone on `https://` sites (or `localhost`), so for other people to join you must put Focus online. Any Node.js host works. For example, on **Render** (free tier):

1. Put this folder in a GitHub repository.
2. On render.com, choose **New → Web Service**, pick the repository.
3. Build command: `npm install`. Start command: `npm start`.
4. Render gives you an `https://….onrender.com` address. Share meeting links from there.

Quick alternative for testing: run `npx localtunnel --port 3000` (or ngrok / Cloudflare Tunnel) while Focus is running, and share the `https://` address it prints.

## Good to know

- Video goes directly between participants (peer-to-peer), which works best for small meetings (up to about 6–8 people with video on).
- Some strict office or mobile networks block peer-to-peer connections. To fix that, add a TURN server (for example from Twilio, Metered, or your own coturn) to the `ICE` list at the top of `public/app.js`.
- Screen sharing works on desktop browsers. Phones can join, talk and chat, but most mobile browsers cannot share their screen.
- Nothing is saved: meetings and chat disappear when everyone leaves.

## Files

- `server.js` — web server, meeting rooms, host controls, and connection setup (Socket.IO)
- `public/index.html` — the page layout
- `public/style.css` — the Focus look
- `public/app.js` — video, audio, screen share, chat, and all the buttons
- `public/logo.svg` — the Focus logo
