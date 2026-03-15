# ShareMeWeb — P2P File Sharing via WebRTC + QR Code

A production-ready, privacy-first file sharing platform. Files transfer **directly between browsers** — nothing is stored on any server.

---

## 📁 Project Structure

```
shareme/
├── public/                   ← Frontend (deploy to Netlify)
│   ├── index.html            ← Home + transfer interface
│   ├── how-it-works.html     ← Technical explanation page
│   ├── about.html            ← About Us page
│   ├── privacy.html          ← Privacy Policy (GDPR)
│   ├── terms.html            ← Terms & Conditions
│   ├── contact.html          ← Contact form
│   ├── 404.html              ← Custom 404 page
│   ├── styles.css            ← All styles (minimal, fast)
│   ├── app.js                ← Main UI + orchestration logic
│   ├── webrtc.js             ← WebRTC DataChannel engine
│   ├── qr.js                 ← QR generation + camera scanning
│   ├── sitemap.xml           ← SEO sitemap
│   └── robots.txt            ← SEO robots file
│
├── server/                   ← Signaling server (deploy separately)
│   ├── server.js             ← Node.js + Socket.io signaling
│   └── package.json          ← Server dependencies
│
├── netlify.toml              ← Netlify config (headers, redirects)
└── README.md                 ← This file
```

---

## 🚀 Quick Start (Local Development)

### Step 1 — Run the signaling server

```bash
cd server
npm install
npm start
# Server running on http://localhost:3001
```

For auto-reload during development:
```bash
npm run dev     # uses nodemon
```

### Step 2 — Open the frontend

Open `public/index.html` directly in your browser, **or** use a local server:

```bash
# Option A: Python (built-in)
cd public
python3 -m http.server 8080
# Open http://localhost:8080

# Option B: Node.js http-server
npx http-server public -p 8080
# Open http://localhost:8080

# Option C: VS Code Live Server extension
# Right-click index.html → Open with Live Server
```

### Step 3 — Test a transfer

1. Open `http://localhost:8080` in **two browser tabs**
2. In Tab 1: Select **Send File** → choose any file → click **Generate QR Code**
3. In Tab 2: Select **Receive File** → paste the session link → click **Connect**
4. Watch the file transfer progress in real time!

---

## 🌐 Deployment Guide

### Frontend → Netlify (Free)

**Option A: Drag & Drop**
1. Go to [netlify.com](https://netlify.com) → New site from template
2. Drag the entire `/public` folder onto the Netlify upload area
3. Done! You'll get a free `*.netlify.app` URL

**Option B: Git Integration (Recommended)**
1. Push your code to GitHub
2. In Netlify: "Import from Git" → select your repo
3. Set **Publish directory** to `public`
4. Leave **Build command** empty (no build needed)
5. Deploy!

### Signaling Server → Choose One

**Option A: Railway (Easiest)**
```bash
# Install Railway CLI
npm install -g @railway/cli

cd server
railway login
railway init
railway up
# Get your URL from the Railway dashboard
```

**Option B: Render (Free tier available)**
1. Go to [render.com](https://render.com) → New Web Service
2. Connect your GitHub repo
3. Set Root Directory to `server`
4. Build command: `npm install`
5. Start command: `node server.js`
6. Get your `https://xxx.onrender.com` URL

**Option C: Fly.io**
```bash
cd server
flyctl launch
flyctl deploy
```

**Option D: VPS (DigitalOcean, Linode, etc.)**
```bash
# On your server:
git clone <your-repo>
cd shareme/server
npm install
npm install -g pm2
pm2 start server.js --name sharemeweb
pm2 save
pm2 startup
```

### Connect Frontend to Server

After deploying the signaling server, update the meta tag in **each HTML file**:

```html
<!-- Change this in all HTML files: -->
<meta name="signaling-url" content="https://your-server-url.com" />
```

Or update the fallback in `app.js`:
```js
const SIGNALING_URL = (() => {
  const meta = document.querySelector('meta[name="signaling-url"]');
  return meta ? meta.content : 'https://your-server-url.com';  // ← change this
})();
```

---

## 🔧 Environment Variables (Server)

| Variable      | Default     | Description                                    |
|---------------|-------------|------------------------------------------------|
| `PORT`        | `3001`      | Port the signaling server listens on           |
| `FRONTEND_URL`| `*`         | CORS origin (set to your Netlify URL in prod)  |

Example `.env` file for the server:
```env
PORT=3001
FRONTEND_URL=https://yourdomain.netlify.app
```

Load with:
```bash
node -e "require('dotenv').config(); require('./server.js')"
# or use a dotenv package
```

---

## 💰 Adding Google AdSense

The HTML files contain placeholder comments where you add AdSense code:

```html
<!-- ADSENSE_TOP -->
<!-- ADSENSE_MIDDLE -->
<!-- ADSENSE_FOOTER -->
<!-- ADSENSE_SIDEBAR (in prose pages) -->
```

### Step 1 — Apply for AdSense
1. Go to [adsense.google.com](https://adsense.google.com)
2. Apply with your Netlify (or custom) domain
3. Wait for approval (typically 1–3 weeks)

### Step 2 — Add the auto-ads snippet
Add to the `<head>` of every HTML file:
```html
<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-XXXXXXXXXXXXXXXX" crossorigin="anonymous"></script>
```

### Step 3 — Replace ad slot placeholders
Replace each `<div class="ad-slot ...">` with an AdSense unit:
```html
<!-- Replace this: -->
<div class="ad-slot ad-top" aria-label="Advertisement"></div>

<!-- With this: -->
<ins class="adsbygoogle"
     style="display:block"
     data-ad-client="ca-pub-XXXXXXXXXXXXXXXX"
     data-ad-slot="YYYYYYYYYY"
     data-ad-format="auto"
     data-full-width-responsive="true"></ins>
<script>(adsbygoogle = window.adsbygoogle || []).push({});</script>
```

### AdSense Approval Tips
- ✅ The site has 6+ pages of real, original content
- ✅ Privacy Policy page explains data practices clearly  
- ✅ No broken pages or placeholder content
- ✅ Fast loading (no heavy frameworks)
- ✅ Mobile-responsive design
- ✅ Legal pages (Terms + Privacy) are present
- ✅ Contact page is present and functional

---

## 🔒 Security Notes

- **File data never touches the server** — WebRTC DTLS ensures end-to-end encryption
- **Session IDs are random** — 128-bit entropy, expire after 30 minutes
- **No file name logging** — the signaling server never logs file metadata
- **CORS is configured** — set `FRONTEND_URL` in production to your exact domain

---

## 🌍 Browser Support

| Browser          | Version | Status |
|-----------------|---------|--------|
| Chrome / Chromium | 56+   | ✅ Full support |
| Firefox          | 44+     | ✅ Full support |
| Safari           | 15+     | ✅ Full support |
| Edge             | 79+     | ✅ Full support |
| Samsung Internet | 6+      | ✅ Full support |
| iOS Safari       | 15+     | ✅ Full support |
| Internet Explorer | Any    | ❌ Not supported |

---

## 🛠 Customization

### Rename to your brand
1. Find & replace "ShareMeWeb" in all HTML files
2. Update logo SVG or replace with your own
3. Update footer copyright text
4. Update meta tags and canonical URLs

### Custom domain
1. In Netlify: Domain settings → Add custom domain
2. Update `sitemap.xml` and `robots.txt` with your domain
3. Update all `<link rel="canonical">` tags
4. Update `FRONTEND_URL` env var on the signaling server

### TURN server (for strict NAT environments)
If users behind corporate firewalls can't connect, add a TURN server to `webrtc.js`:
```js
const ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  {
    urls:       'turn:your-turn-server.com:3478',
    username:   'your-username',
    credential: 'your-password',
  },
];
```
Free TURN options: Metered.ca, Twilio (free tier), self-hosted coturn.

---

## 📞 Support

- Open an issue on GitHub
- Contact via the website's contact form
- See the How It Works FAQ for common questions

---

## 📄 License

MIT — free to use, modify, and deploy commercially.
