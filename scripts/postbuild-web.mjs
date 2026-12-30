// Finishes a web export so it installs like an app and survives a reload on a static host.
// Usage: node scripts/postbuild-web.mjs <dist> [base path, e.g. /showtime-ai]
import { copyFileSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { HOOKS_FREE_TILL_PAYING, PRICES } from '../server/src/prices.mjs';

const dist = process.argv[2] ?? 'dist';
const base = (process.argv[3] ?? '').replace(/\/$/, '');

const manifest = {
  name: 'Showtime AI',
  short_name: 'Showtime',
  description: 'A director in your phone. Bring your song: your AI director hears it, sees your room, calls the take and cuts the video.',
  start_url: `${base}/`,
  scope: `${base}/`,
  display: 'standalone',
  background_color: '#000000',
  theme_color: '#000000',
  icons: [
    { src: `${base}/icons/icon-192.png`, sizes: '192x192', type: 'image/png', purpose: 'any maskable' },
    { src: `${base}/icons/icon-512.png`, sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
  ],
};
writeFileSync(join(dist, 'manifest.webmanifest'), JSON.stringify(manifest, null, 2));

/** A file the export put its hash in, by the name it had: "flash.jpg" is /assets/assets/hero/flash.1a2b.jpg. */
const built = readdirSync(join(dist, 'assets'), { recursive: true }).map((path) => String(path).split('\\').join('/'));
function asset(dir, name) {
  const [, stem, ext] = /^(.+)\.(\w+)$/.exec(name);
  const found = built.find((path) => path.startsWith(`${dir}/${stem}.`) && path.endsWith(`.${ext}`));
  if (!found) throw new Error(`The web export has no ${dir}/${name}`);
  return `${base}/assets/${found}`;
}
// Asked for along with the app instead of after it.
const fonts = readdirSync('assets/fonts').filter((name) => name.endsWith('.woff2')).map((name) => asset('assets/fonts', name));
const still = asset('assets/hero', 'flash.jpg');

const head = `
    ${fonts.map((href) => `<link rel="preload" as="font" type="font/woff2" crossorigin href="${href}" />`).join('\n    ')}
    <meta name="theme-color" content="#000000" />
    <meta name="color-scheme" content="dark" />
    <meta name="mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
    <meta name="apple-mobile-web-app-title" content="Showtime" />
    <meta name="description" content="${manifest.description}" />
    <meta property="og:title" content="Showtime AI: a director in your phone" />
    <meta property="og:description" content="Drop your song, do one take, post a music video. Your first one is free." />
    <meta property="og:image" content="https://www.showtimeai.app/icons/share.jpg" />
    <meta property="og:type" content="website" />
    <meta name="twitter:card" content="summary_large_image" />
    <link rel="manifest" href="${base}/manifest.webmanifest" />
    <link rel="apple-touch-icon" href="${base}/icons/icon-180.png" />
    <style>
      html, body { background: #000; color-scheme: dark; overscroll-behavior: none; -webkit-tap-highlight-color: transparent; }
      #boot { position: fixed; inset: 0; z-index: 1; display: grid; place-items: center; background: #000; }
      #boot .logo { width: min(64vw, 280px); height: auto; animation: boot 1.1s ease-in-out infinite alternate; }
      #boot .door { display: none; }
      @media (max-width: 899px), (orientation: portrait) {
        [data-door] #boot .door { display: block; position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: 10% 20%; }
        [data-door] #boot::after { content: ''; position: absolute; inset: 0; background: linear-gradient(rgba(0,0,0,0.66), rgba(0,0,0,0) 16%, rgba(0,0,0,0) 50%, rgba(0,0,0,0.88) 76%, rgba(0,0,0,0.98)); }
        [data-door] #boot .logo { position: absolute; z-index: 1; top: calc(env(safe-area-inset-top) + 12px); left: 20px; width: 120px; animation: none; }
      }
      @keyframes boot { from { opacity: 0.55; } to { opacity: 1; } }
      @media (prefers-reduced-motion: reduce) { #boot .logo { animation: none; } }
      [data-on] #boot { display: none; }
    </style>`;

const file = join(dist, 'index.html');
let html = readFileSync(file, 'utf8');
html = html.replace('content="width=device-width, initial-scale=1, shrink-to-fit=no"', 'content="width=device-width, initial-scale=1, viewport-fit=cover"');
html = html.replace('</head>', `${head}\n  </head>`);
// Somebody new sees the first screen's picture while the app loads, in the place it's about to be: a link opened from a
// comment has about a second. Everybody else gets the logo. It comes down when the app says so (src/lib/boot.web.ts).
/** Where src/engine/store.ts keeps their videos. */
const KEY = 'showtime:v2';
const rooms = ['account', 'tutorials', 'new', 'examples', 'signin', 'paid', 'paywall', 'privacy', 'terms', 'director'];
const door = `(function () {
        var saved = {};
        try {
          saved = JSON.parse(localStorage.getItem('${KEY}') || 'null') || {};
        } catch (e) {}
        try {
          var page = location.pathname.slice(${base.length}).replace(/^\\/|\\/$/g, '').toLowerCase();
          var theirs = saved.seenWelcome || (saved.projects || []).length;
          if (page ? !/^[a-z0-9-]+$/.test(page) || ${JSON.stringify(rooms)}.indexOf(page) >= 0 : theirs) return;
          var picture = new Image();
          picture.className = 'door';
          picture.alt = '';
          picture.fetchPriority = 'high';
          picture.src = '${still}';
          var boot = document.getElementById('boot');
          boot.insertBefore(picture, boot.firstChild);
          document.documentElement.setAttribute('data-door', '');
        } catch (e) {}
      })();`;
html = html.replace(
  /(<div id="root"><\/div>)/,
  (root) => `${root}\n    <div id="boot" role="status"><img class="logo" src="${base}/icons/logo.png" alt="Showtime AI is loading" width="560" height="168" /></div>\n    <script>${door}</script>`,
);
// What it is and what it costs, for anything that reads a page without running it: a search, an AI, a browser with
// scripts turned off. The prices are the server's own.
const plain = `<noscript>
      <style>#boot { display: none !important; } main { max-width: 34rem; margin: 0 auto; padding: 3rem 1.25rem; color: #fff; font: 1.0625rem/1.5 system-ui, sans-serif; } a { color: inherit; }</style>
      <main>
        <h1>Drop your song. Do one take. Post a music video.</h1>
        <p>Showtime AI makes music videos on your phone, right in the browser. Bring your song and shoot one take. Nova, your AI director, picks the part that hits and tells you how to stand. Then she turns the take into a finished post: stage lights behind you, angles cut to the beat, and the words on it.</p>
        <h2>What it costs</h2>
        <p>${HOOKS_FREE_TILL_PAYING ? 'Hooks are free while we\'re in beta, and so is your first full video. No card needed. After the beta' : 'Your first video, shot where you are, is free. No card needed. After that'} a hook is $${PRICES.hook} and a full video is $${PRICES.video}, and you only pay when you save it. No subscription.</p>
        <h2>Your music and your videos</h2>
        <p>Your songs, takes and finished videos stay on your device. We only send out what a step needs, and nothing gets posted unless you post it.</p>
        <p>Made in Chicago by Avery Osby, rapper and founder.</p>
        <p><a href="${base}/privacy">Privacy</a> &middot; <a href="${base}/terms">Terms</a></p>
        <p>The app needs JavaScript. Turn it on in your browser&apos;s settings, then open this page again.</p>
      </main>
    </noscript>`;
html = html.replace(/<noscript>[\s\S]*?<\/noscript>/g, '').replace('<div id="root"></div>', (root) => `${plain}\n    ${root}`);
writeFileSync(file, html);

// A static host answers unknown paths with 404.html; serving the app there lets deep links and reloads work.
copyFileSync(file, join(dist, '404.html'));
writeFileSync(join(dist, '.nojekyll'), '');
// Only sent to phones that can't write a video's sound themselves (src/media/frameExport.web.ts).
copyFileSync('node_modules/@mediabunny/aac-encoder/dist/bundles/mediabunny-aac-encoder.min.js', join(dist, 'aac.js'));
console.log(`Web build finished for ${base || '/'}`);
