// Service worker webu na GitHub Pages: stránky, obrázky i hledání stahuje zašifrované a rozšifruje je až v zařízení.
// Bez přihlášení nechá projít požadavek na server, který má jen přihlašovací stránku (index.html, 404.html).
importScripts('/klice.js');

let stav = null;   // { verze, rodokmeny } pro naposledy načtenou verzi webu

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('message', (e) => {   // přihlašovací stránka: „jsem přihlášený, načti znovu“
  stav = null;
  e.ports[0]?.postMessage('ok');
});

async function otevri(znovu) {
  const ucet = await nactiUcet();
  if (!ucet) return (stav = null);
  if (stav && !znovu) return stav;
  let klice;
  try {
    klice = await nactiKlice();
  } catch (e) {
    if (stav) return stav;   // výpadek sítě: zůstat u verze, kterou už máme
    throw e;
  }
  if (stav?.verze === klice.verze) return stav;
  const rodokmeny = await rodokmenyUctu(ucet, klice);
  if (!rodokmeny) {
    await smazUcet();
    return (stav = null);
  }
  for (const r of rodokmeny) {
    const o = await fetch(`/d/${r.seznam}`);
    if (!o.ok) throw new Error('seznam ' + o.status);
    r.soubory = JSON.parse(new TextDecoder().decode(await desifruj(r.klic, await o.arrayBuffer(), 'seznam')));
  }
  return (stav = { verze: klice.verze, rodokmeny });
}

const HTML = { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' };
const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

async function soubor(s, rod, cesta, status = 200) {
  const [nazev, typ] = rod.soubory[cesta];
  const r = await fetch(`/d/${nazev}`);
  if (!r.ok) return null;
  let obsah = await desifruj(rod.klic, await r.arrayBuffer(), cesta);
  if (s.rodokmeny.length > 1 && typ.startsWith('text/html')) {   // značku dává do patičky zasifrovat.mjs
    obsah = new TextDecoder().decode(obsah).replace('<!--rodokmeny-->', '<a href="/">Jiný rodokmen</a> · ');
  }
  return new Response(obsah, { status, headers: { 'content-type': typ, 'cache-control': 'no-store' } });
}

// Úvod pro účet s více rodokmeny.
function rozcestnik(s) {
  const odkazy = s.rodokmeny.map((r) => `<a class="r" href="/${r.cesta}/">${esc(r.nazev)}</a>`).join('');
  return new Response(`<!doctype html><html lang="cs"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Rodokmeny</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#fbf8f2;color:#2b2620;font:16px/1.55 system-ui,sans-serif}
main{width:min(440px,calc(100% - 32px))}h1{font:400 1.9rem Georgia,serif;color:#3b2e22}
.r{display:block;margin:12px 0;padding:18px 20px;background:#fff;border:1px solid #e4ddd1;border-radius:12px;color:#3b2e22;font-size:1.15rem;text-decoration:none}
.r:hover,.r:focus{border-color:#8a5a2b}.o{color:#8a5a2b}</style></head>
<body><main><h1>Který rodokmen chcete otevřít?</h1>${odkazy}<p><a class="o" href="/odhlaseni">Odhlásit</a></p></main></body></html>`, { headers: HTML });
}

async function odpovez(request, url) {
  const stranka = request.mode === 'navigate';
  if (url.pathname === '/odhlaseni') {
    await smazUcet();
    stav = null;
    return Response.redirect('/', 302);
  }
  for (const pokus of [0, 1]) {   // podruhé, když mezitím vyšla nová verze webu a staré soubory zmizely
    const s = await otevri(stranka || pokus > 0);
    if (!s) return fetch(request);
    if (url.pathname === '/') return s.rodokmeny.length > 1 ? rozcestnik(s) : Response.redirect(`/${s.rodokmeny[0].cesta}/`, 302);
    const cela = decodeURIComponent(url.pathname);
    const rod = s.rodokmeny.find((r) => cela === `/${r.cesta}` || cela.startsWith(`/${r.cesta}/`));
    if (!rod) {   // adresa z doby, kdy byl web jen jeden, nebo rodokmen, ke kterému účet nemá přístup
      const stary = s.rodokmeny.find((r) => [cela, `${cela}index.html`, `${cela}/index.html`].some((c) => Object.hasOwn(r.soubory, c)));
      return Response.redirect(stary ? `/${stary.cesta}${url.pathname}${url.search}` : '/', 302);
    }
    let cesta = cela.slice(rod.cesta.length + 1);
    if (!cesta) return Response.redirect(`${url.pathname}/${url.search}`, 302);
    if (cesta.endsWith('/')) cesta += 'index.html';
    const je = (c) => Object.hasOwn(rod.soubory, c);
    if (!je(cesta) && je(`${cesta}/index.html`)) return Response.redirect(`${url.pathname}/${url.search}`, 302);
    const r = je(cesta) ? await soubor(s, rod, cesta) : je('/404.html') ? await soubor(s, rod, '/404.html', 404) : null;
    if (r) return r;
  }
  return new Response('Stránku se nepodařilo načíst, zkuste to prosím znovu.', { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8' } });
}

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin || e.request.method !== 'GET') return;
  if (/^\/(sw|klice|prihlaseni)\.js$|^\/klice\.json$|^\/d\//.test(url.pathname)) return;
  e.respondWith(odpovez(e.request, url).catch(() => new Response(
    'Web se teď nepodařilo načíst. Zkontrolujte připojení k internetu a zkuste to znovu.',
    { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8' } })));
});
