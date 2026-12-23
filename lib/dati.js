// Catalogo del gioco: oggetti, icone, collection e prezzi. Si aggiorna da solo da due siti fan (tre pagine in tutto),
// scarica solo le icone che mancano e ogni 7 giorni ricontrolla quelle che ha. Se un sito cambia o non risponde
// resta valido il catalogo di prima: non si salva mai un elenco a metà.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const SITO = 'https://robrun.info';
const PREZZI = 'https://robrun-wiki.com/en/wiki/valuables/';
const UA = { 'User-Agent': 'Mozilla/5.0 (RobRunLoot)' };
const SETTIMANA = 7 * 24 * 3600 * 1000;
const LISTE = [['basic', 'Base'], ['additional', 'Aggiuntive'], ['special', 'Speciali'], ['unique', 'Uniche']];

const testo = (s) => s.replace(/<[^>]+>/g, '').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').trim();
const idOk = (s) => /^[a-z0-9_-]{1,80}$/i.test(s);

async function pagina(url) {
  const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(25000) });
  if (!r.ok) throw new Error(`${new URL(url).host} risponde ${r.status}`);
  return r.text();
}

function leggiOggetti(html) {
  const out = [], re = /<a class="tile" href="[^"]*\/items\/([^/"]+)\/" style="--rare:(#[0-9a-f]{3,8})" data-g="([^"]*)" data-r="(\d)"[^>]*>(.*?)<\/a>/gs;
  for (const [, id, colore, gruppo, rarita, dentro] of html.matchAll(re)) {
    const img = dentro.match(/<img src="([^"]+)"/), nome = dentro.match(/<strong>(.*?)<\/strong>/s), tipo = dentro.match(/<small>(.*?)<\/small>/s);
    if (!idOk(id) || !img || !nome || !/^\/shared\/items\/[\w.-]+\.webp(\?.*)?$/.test(img[1])) continue; // i carichi (/assets/cargo) non stanno nella borsa
    out.push({ id, nome: testo(nome[1]), tipo: tipo ? testo(tipo[1]) : '', gruppo, rarita: +rarita, colore, img: img[1] });
  }
  return out;
}

function leggiCollection(html) {
  const out = []; let lista = -1;
  for (const pezzo of html.split('<section class="cset"').slice(1)) {
    const num = pezzo.match(/cset-num[^>]*>[^<]*?(\d+)\s*\/\s*(\d+)/), premio = pezzo.match(/cset-price[^>]*>[^<]*?\$\s?([\d,.\s]+)/);
    const colore = pezzo.match(/^ style="--rare:(#[0-9a-f]{3,8})"/);
    const pezzi = [...pezzo.matchAll(/cset-name" href="[^"]*\/items\/([^/"]+)\/"[^>]*>([^<]+)<\/a><span class="cset-count"[^>]*>\D*(\d+)/g)].map((m) => ({ id: m[1], nome: testo(m[2]), q: +m[3] }));
    if (!num || !pezzi.length) continue;
    if (+num[1] === 1) lista++;
    const [k, nome] = LISTE[lista] || [`lista${lista}`, `Lista ${lista + 1}`];
    out.push({ id: `${k}-${num[1]}`, lista: k, nomeLista: nome, n: +num[1], premio: premio ? +premio[1].replace(/\D/g, '') : 0, colore: colore?.[1] || '#9a9894', pezzi });
  }
  return out;
}

function leggiPrezzi(html) {
  const out = {};
  for (const [, , , riga] of html.matchAll(/<tr id="([^"]+)" class="list-row[^>]*data-name="([^"]+)">(.*?)<\/tr>/gs)) {
    const id = riga.match(/\/_astro\/([a-z0-9_]+)\.[\w-]+\.webp/i), v = riga.match(/data-v="(\d+)"/);
    if (id && v) out[id[1]] = +v[1];
  }
  return out;
}

function crea(cartella) {
  const FILE = path.join(cartella, 'catalogo.json'), ICONE = path.join(cartella, 'icone');
  fs.mkdirSync(ICONE, { recursive: true });
  let corso = null;
  const leggi = () => { try { return JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { return null; } };

  async function icona(o, tag, forza) {
    const f = path.join(ICONE, `${o.id}.webp`), c = fs.existsSync(f);
    if (c && !forza) return tag;
    const r = await fetch(SITO + o.img, { headers: { ...UA, ...(c && tag ? { 'If-None-Match': tag } : {}) }, signal: AbortSignal.timeout(20000) });
    if (r.status === 304) return tag;
    if (!r.ok) throw new Error(`icona ${o.id}: ${r.status}`);
    const b = Buffer.from(await r.arrayBuffer());
    if (b.toString('latin1', 0, 4) !== 'RIFF' || b.toString('latin1', 8, 12) !== 'WEBP') throw new Error(`icona ${o.id}: non è un'immagine`);
    fs.writeFileSync(`${f}.tmp`, b); fs.renameSync(`${f}.tmp`, f);
    return r.headers.get('etag') || null;
  }

  async function lavora(avanza) {
    const prima = leggi();
    avanza(0, 'Leggo oggetti e collection…');
    const [h1, h2, h3] = await Promise.all([pagina(`${SITO}/en/items/`), pagina(`${SITO}/en/guides/collections/`), pagina(PREZZI).catch(() => null)]);
    const oggetti = leggiOggetti(h1), collection = leggiCollection(h2), prezzi = h3 ? leggiPrezzi(h3) : {};
    if (oggetti.length < Math.max(200, (prima?.oggetti.length || 0) * .7)) throw new Error(`il sito degli oggetti è cambiato (letti ${oggetti.length})`);
    if (collection.length < Math.max(10, (prima?.collection.length || 0) * .7)) throw new Error(`la pagina delle collection è cambiata (lette ${collection.length})`);
    const vecchi = new Map((prima?.oggetti || []).map((o) => [o.id, o]));
    for (const o of oggetti) o.prezzo = prezzi[o.id] ?? vecchi.get(o.id)?.prezzo ?? null;
    // Icone: subito quelle nuove, tutte una volta a settimana (con ETag: se non sono cambiate non si riscaricano).
    const ricontrolla = !prima || Date.now() - (prima.iconeControllate || 0) > SETTIMANA;
    const coda = [...oggetti], totale = coda.length; let fatte = 0, nuove = 0, fallite = 0;
    await Promise.all(Array.from({ length: 8 }, async () => {
      for (let o; (o = coda.shift());) {
        const c = fs.existsSync(path.join(ICONE, `${o.id}.webp`)), tag = vecchi.get(o.id)?.tag || null;
        try { o.tag = await icona(o, tag, ricontrolla); if (!c || o.tag !== tag) nuove++; } catch { fallite++; o.tag = tag; }
        if (++fatte % 8 === 0 || fatte === totale) avanza(fatte / totale, `Icone ${fatte} di ${totale}`);
      }
    }));
    const conIcona = oggetti.filter((o) => fs.existsSync(path.join(ICONE, `${o.id}.webp`)));
    if (conIcona.length < oggetti.length * .7) throw new Error('troppe icone non scaricate');
    // Oggetti diversi con la stessa identica icona (li ha così il gioco): dall'immagine non si distinguono, l'app li tratta insieme.
    const gemelli = new Map();
    for (const o of conIcona) { const h = crypto.createHash('sha1').update(fs.readFileSync(path.join(ICONE, `${o.id}.webp`))).digest('hex'); gemelli.set(h, [...(gemelli.get(h) || []), o.id]); }
    for (const g of gemelli.values()) if (g.length > 1) for (const id of g) conIcona.find((o) => o.id === id).gemelli = g;
    const firma = (c) => c && JSON.stringify([c.oggetti.map((o) => [o.id, o.nome, o.tipo, o.prezzo]), c.collection]);
    const cat = { aggiornato: Date.now(), iconeControllate: ricontrolla && !fallite ? Date.now() : prima?.iconeControllate || 0, prezziOk: !!h3, oggetti: conIcona, collection };
    const cambiato = nuove > 0 || firma(cat) !== firma(prima);
    fs.writeFileSync(`${FILE}.tmp`, JSON.stringify(cat)); fs.renameSync(`${FILE}.tmp`, FILE);
    const conosciuti = new Set(vecchi.keys());
    return { cat, cambiato, nuovi: prima ? conIcona.filter((o) => !conosciuti.has(o.id)).map((o) => o.nome) : [], fallite };
  }
  return { ICONE, leggi, aggiorna: (avanza = () => {}) => (corso ||= lavora(avanza).finally(() => { corso = null; })) };
}
module.exports = { crea, leggiOggetti, leggiCollection, leggiPrezzi };
