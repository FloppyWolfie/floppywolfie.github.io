// Společné pro přihlašovací stránku a sw.js: uložené přihlášení (IndexedDB) a otevření klíče webu.
// V zařízení neleží heslo, jen klíč z něj odvozený, který z prohlížeče nejde vyexportovat.
const zBase64 = (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));

function sklad(rezim, prace) {
  return new Promise((ok, chyba) => {
    const o = indexedDB.open('rodinny-web', 1);
    o.onupgradeneeded = () => o.result.createObjectStore('ucet');
    o.onerror = () => chyba(o.error);
    o.onsuccess = () => {
      const t = o.result.transaction('ucet', rezim);
      const p = prace(t.objectStore('ucet'));
      t.oncomplete = () => { o.result.close(); ok(p.result); };
      t.onerror = t.onabort = () => { o.result.close(); chyba(t.error); };
    };
  });
}
const nactiUcet = () => sklad('readonly', (s) => s.get('ja'));
const ulozUcet = (u) => sklad('readwrite', (s) => s.put(u, 'ja'));
const smazUcet = () => sklad('readwrite', (s) => s.delete('ja'));

async function nactiKlice() {
  const r = await fetch('/klice.json', { cache: 'no-cache' });
  if (!r.ok) throw new Error('klice.json ' + r.status);
  return r.json();
}

// [12 B iv][šifra]; `co` je místo, kam obsah patří, aby soubory nešly na serveru prohodit
async function desifruj(klic, data, co) {
  const b = new Uint8Array(data);
  return crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.subarray(0, 12), additionalData: new TextEncoder().encode(co) },
    klic, b.subarray(12));
}

// Rodokmeny, které smí účet otevřít: [{ cesta, nazev, seznam, klic }]; null = účet v seznamu není (zrušený nebo změněné heslo).
async function rodokmenyUctu(ucet, klice) {
  const zabaleny = klice.pristupy[ucet.id];
  if (!zabaleny) return null;
  try {
    const r = JSON.parse(new TextDecoder().decode(await desifruj(ucet.klic, zBase64(zabaleny), 'pristup')));
    return await Promise.all(r.map(async (x) => ({ ...x, klic: await crypto.subtle.importKey('raw', zBase64(x.klic), 'AES-GCM', false, ['decrypt']) })));
  } catch {
    return null;
  }
}
