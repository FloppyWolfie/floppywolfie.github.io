const el = (id) => document.getElementById(id);
const chyba = (t) => { el('err').textContent = t; };

// Bez diakritiky, malá písmena, jen a-z0-9 – mezery, pomlčky a velké první písmeno z telefonu nevadí. Stejně tools/ucty.py.
function norm(t) {
  return t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
}
const hex = (b) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, '0')).join('');

async function ucetZHesla(jmeno, heslo, klice) {
  const zaklad = await crypto.subtle.importKey('raw', new TextEncoder().encode(`${norm(jmeno)}:${norm(heslo)}`), 'PBKDF2', false, ['deriveBits']);
  const sul = Uint8Array.from(klice.sul.match(/../g), (x) => parseInt(x, 16));
  const bity = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: sul, iterations: klice.opakovani }, zaklad, 256);
  const id = hex(await crypto.subtle.digest('SHA-256', new Uint8Array([...new TextEncoder().encode('id:'), ...new Uint8Array(bity)]))).slice(0, 32);
  return { id, klic: await crypto.subtle.importKey('raw', bity, 'AES-GCM', false, ['decrypt']) };
}

async function vstup() {
  await navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' });
  const sw = (await navigator.serviceWorker.ready).active;
  await new Promise((ok) => {
    const k = new MessageChannel();
    k.port1.onmessage = ok;
    sw.postMessage('prihlaseni', [k.port2]);
    setTimeout(ok, 3000);
  });
  location.replace(location.pathname + location.search);
}

const umi = window.crypto?.subtle && navigator.serviceWorker && window.indexedDB;
if (!umi) {
  chyba('V tomto okně se přihlásit nejde. Otevřete web v běžném (ne anonymním) okně aktuálního prohlížeče.');
} else {
  // Přihlášený, ale stránka přišla mimo service worker (vynucené obnovení): jen znovu načíst, nejvýš jednou za 10 s.
  (async () => {
    const ucet = await nactiUcet();
    if (!ucet || Date.now() - Number(sessionStorage.getItem('vstup') || 0) < 10000) return;
    if (!(await rodokmenyUctu(ucet, await nactiKlice()))) return smazUcet();
    sessionStorage.setItem('vstup', Date.now());
    await vstup();
  })().catch(() => {});
}

el('ukaz').addEventListener('change', (e) => { el('heslo').type = e.target.checked ? 'text' : 'password'; });
el('f').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!umi) return;
  const tlacitko = e.target.querySelector('button');
  tlacitko.disabled = true;
  chyba('');
  try {
    const klice = await nactiKlice();
    const ucet = await ucetZHesla(el('jmeno').value, el('heslo').value, klice);
    if (!(await rodokmenyUctu(ucet, klice))) {
      chyba('Jméno nebo heslo nesouhlasí. Zkuste to prosím znovu.');
    } else {
      await ulozUcet(ucet);
      await vstup();
      return;
    }
  } catch {
    chyba('Přihlášení se nepovedlo. Zkontrolujte připojení k internetu, případně zkuste běžné (ne anonymní) okno.');
  }
  tlacitko.disabled = false;
});
