'use strict';
const STATIONEN = ['Entdeckt', 'Angeschrieben', 'Im Gespräch', 'Besichtigung', 'Zusage'];
const FARBEN = ['#47752a', '#b80d30', '#c24e17', '#00806a', '#9b6500', '#0065ae', '#46709b', '#a8447a'];
const SPEICHER = 'netzplan-schluessel';
// Ungefähre Mitte der Stadtteile (Breite, Länge). Genauere Namen stehen vor den allgemeineren.
const ORTE = [['sendling-westpark', 48.118, 11.516], ['obersendling', 48.099, 11.538], ['schwabing-west', 48.166, 11.566], ['freimann', 48.188, 11.608], ['altstadt', 48.139, 11.581], ['lehel', 48.139, 11.588], ['glockenbach', 48.128, 11.569], ['isarvorstadt', 48.129, 11.566], ['ludwigsvorstadt', 48.134, 11.556], ['maxvorstadt', 48.151, 11.569], ['haidhausen', 48.129, 11.6], ['untergiesing', 48.112, 11.569], ['obergiesing', 48.11, 11.595], ['neuhausen', 48.155, 11.532], ['nymphenburg', 48.158, 11.505], ['schwanthalerhöhe', 48.137, 11.54], ['westend', 48.137, 11.54], ['sendling', 48.117, 11.545], ['schwabing', 48.163, 11.588], ['bogenhausen', 48.154, 11.618], ['berg am laim', 48.125, 11.628], ['laim', 48.139, 11.502], ['moosach', 48.181, 11.514], ['pasing', 48.148, 11.461], ['aubing', 48.156, 11.414]];
const FRAGEN = ['Warmmiete, Nebenkosten und letzte Nachzahlung?', 'Unbefristet, Staffel- oder Indexmiete?', 'Ab wann frei, Kaution, Ablöse?', 'Heizung und Warmwasser: Art und Kosten?', 'Schimmel, Feuchtigkeit, Fenster dicht?', 'Wasserdruck, Steckdosen, Handyempfang?', 'Lärm bei offenem Fenster, Licht am Nachmittag?', 'Keller, Fahrradplatz, Waschmaschine?', 'Internet: Welche Geschwindigkeit ist verfügbar?', 'Wer entscheidet, bis wann, und welche Unterlagen?'];
const $ = id => document.getElementById(id);
const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const euro = n => n.toLocaleString('de-DE') + ' €';
let wiederholen = false, schluessel = null, paket = null, D = null, wahl = null, portal = 'Alle', reiter = 'start';

// Fremde Texte nur als Text einsetzen, nie als HTML.
function el(tag, attr = {}, ...kinder) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attr)) {
    if (k === 'klick') e.addEventListener('click', v);
    else if (k === 'farbe') e.style.setProperty('--c', v);
    else if (v !== undefined && v !== null) e.setAttribute(k, v);
  }
  e.append(...kinder.flat(Infinity).filter(k => k !== null && k !== undefined && k !== ''));
  return e;
}
const sicher = u => { try { return new URL(u).protocol === 'https:' ? u : null; } catch { return null; } };
const link = (u, text, cls) => sicher(u) ? el('a', { href: u, target: '_blank', rel: 'noopener noreferrer', class: cls }, text) : null;
const farbe = w => FARBEN[(w.linie - 1) % FARBEN.length];
const preis = w => w.kalt != null ? euro(w.kalt) + ' kalt' : euro(w.warm) + ' warm';
const zeit = iso => new Date(iso).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' });

// Nach einem Neuaufbau Fokus und aufgeklappte Tage wiederherstellen.
function erhalten(bauen) {
  const akt = document.activeElement, f = akt?.dataset?.f, stelleIm = akt?.tagName === 'TEXTAREA' ? [akt.selectionStart, akt.selectionEnd] : null, vorher = wahl, offen = [...document.querySelectorAll('details[open]')].map(d => d.dataset.k);
  bauen();
  for (const k of offen) { const d = document.querySelector(`details[data-k="${k}"]`); if (d && (k !== 'check' || wahl === vorher)) d.open = true; }
  if (f) { const e = document.querySelector(`[data-f="${CSS.escape(f)}"]`); e?.focus({ preventScroll: true }); if (stelleIm && e?.tagName === 'TEXTAREA') e.setSelectionRange(...stelleIm); }
}
async function holen() {
  const r = await fetch('daten.enc.json?t=' + Date.now(), { cache: 'no-store' });
  if (!r.ok) throw new Error('netz');
  return r.json();
}
async function ableiten(pw, p) {
  const roh = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw.trim()), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: b64(p.salt), iterations: p.runden }, roh, 256));
}
async function entschluesseln(bits, p) {
  const k = await crypto.subtle.importKey('raw', bits, 'AES-GCM', false, ['decrypt']);
  return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(p.iv) }, k, b64(p.daten))));
}
const ablage = {
  lesen() { try { return localStorage.getItem(SPEICHER); } catch { return null; } },
  setzen(v) { try { localStorage.setItem(SPEICHER, v); } catch { /* privater Modus */ } },
  weg() { try { localStorage.removeItem(SPEICHER); } catch { /* privater Modus */ } }
};
function sperren(text = '') { $('detail').close(); $('detail').replaceChildren(); $('app').hidden = true; $('app').replaceChildren(); reiter = 'start'; $('sperre').hidden = false; $('fehler').textContent = text; $('pw').focus(); }
function abmelden() { if (post.lesen().some(a => a.auto && !a.gesendet) && !confirm('Etwas ist noch nicht gesendet und geht beim Abmelden verloren. Trotzdem abmelden?')) return; ablage.weg(); post.setzen([]); auswahl = {}; for (const k in entwurf) delete entwurf[k]; schluessel = D = null; $('pw').value = ''; sperren(); }

$('form').addEventListener('submit', async e => {
  e.preventDefault(); $('auf').disabled = true; $('fehler').textContent = 'Wird geöffnet …';
  try {
    paket = await holen();
    const bits = await ableiten($('pw').value, paket);
    D = await entschluesseln(bits, paket); schluessel = bits;
    if ($('merken').checked) ablage.setzen(btoa(String.fromCharCode(...bits))); else ablage.weg();
    $('pw').value = ''; $('fehler').textContent = '';
  } catch (f) {
    $('fehler').textContent = f.name === 'OperationError' ? 'Das Passwort stimmt nicht.' : 'Die Daten konnten nicht geladen werden. Prüfe deine Verbindung und versuche es noch einmal.'; return;
  } finally { $('auf').disabled = false; }
  anzeigen();
});

async function start() {
  const alt = ablage.lesen();
  if (!alt) return sperren();
  try { paket = await holen(); wiederholen = false; } catch { wiederholen = true; return sperren('Gerade keine Verbindung. Die Seite öffnet sich von selbst, sobald sie wieder da ist.'); }
  try { schluessel = b64(alt); D = await entschluesseln(schluessel, paket); } catch { ablage.weg(); return sperren('Bitte melde dich neu an.'); }
  anzeigen();
}
function anzeigen() {
  aufraeumen();
  try { erhalten(zeigen); } catch (f) { console.error(f); $('app').hidden = true; $('sperre').hidden = false; $('fehler').textContent = 'Der aktuelle Stand lässt sich nicht anzeigen. Sag bitte Claude Bescheid.'; }
}
async function auffrischen() {
  if (document.hidden) return;
  if (!schluessel || !D) { if (wiederholen) start(); return; }
  kopf(); postAbarbeiten();
  try {
    const p = await holen();
    if (!schluessel || p.iv === paket.iv) return;
    const neu = await entschluesseln(schluessel, p); paket = p; D = neu; anzeigen();
  } catch { /* alter Stand bleibt sichtbar, sein Alter steht im Kopf */ }
}

function haus(w) {
  const NS = 'http://www.w3.org/2000/svg', c = farbe(w), svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 400 190'); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', 'Kein Foto vorhanden');
  const teil = (n, a) => { const t = document.createElementNS(NS, n); for (const k in a) t.setAttribute(k, a[k]); svg.append(t); };
  teil('rect', { width: 400, height: 190, fill: c, opacity: .16 }); teil('rect', { x: 0, y: 80, width: 60, height: 110, fill: c, opacity: .3 }); teil('rect', { x: 340, y: 66, width: 60, height: 124, fill: c, opacity: .3 });
  teil('path', { d: 'M52 44 84 12h232l32 32z', fill: '#13233f' }); teil('rect', { x: 60, y: 44, width: 280, height: 146, fill: c });
  for (let r = 0; r < 3; r++) for (let i = 0; i < 6; i++) { const an = (r * 6 + i * 5 + w.linie) % 4 === 0; teil('rect', { x: 78 + i * 42, y: 54 + r * 38, width: 20, height: 26, fill: an ? '#ffd45c' : '#fff', opacity: an ? 1 : .72 }); }
  teil('path', { d: 'M186 190v-22a14 14 0 0 1 28 0v22z', fill: '#13233f' });
  return svg;
}
const kaputt = new Set(), stelle = {};
// Große Fotofläche mit Blättern. ort unterscheidet Karte und Detailansicht.
function foto(w, ort) {
  const bilder = (w.bilder || []).filter(b => sicher(b) && !kaputt.has(b)), box = el('div', { class: 'foto' });
  const malen = () => {
    if (!bilder.length) return box.replaceChildren(haus(w));
    const i = stelle[w.id] = ((stelle[w.id] || 0) + bilder.length) % bilder.length, um = d => () => { stelle[w.id] = i + d; erhalten(malen); };
    const img = el('img', { src: bilder[i], alt: `Foto ${i + 1} der Wohnung ${w.lage}`, referrerpolicy: 'no-referrer', loading: ort === 'karte' ? 'lazy' : 'eager' });
    img.addEventListener('error', () => { kaputt.add(bilder[i]); bilder.splice(i, 1); erhalten(malen); });
    box.replaceChildren(img, ...(bilder.length > 1 ? [
      el('button', { class: 'zur', type: 'button', 'data-f': `zur-${ort}-${w.id}`, 'aria-label': 'Vorheriges Foto', klick: um(-1) }, '‹'),
      el('button', { class: 'vor', type: 'button', 'data-f': `vor-${ort}-${w.id}`, 'aria-label': 'Nächstes Foto', klick: um(1) }, '›'),
      el('span', { role: 'status', class: 'zahl' }, `${i + 1} von ${bilder.length}`)] : []));
  };
  malen(); return box;
}
const badge = w => el('span', { class: 'badge' }, 'U' + w.linie);
const SVG = 'http://www.w3.org/2000/svg';
function s(tag, attr, ...kinder) { const e = document.createElementNS(SVG, tag); for (const k in attr) e.setAttribute(k, attr[k]); e.append(...kinder); return e; }
const xy = (b, l) => [(l - 11.395) * 4000, (48.2 - b) * 5990];
function plan() {
  const kopfzeile = sichtbar().filter(w => !w.beendet), belegt = {}, ohne = [];
  const isar = [[48.2, 11.632], [48.175, 11.612], [48.155, 11.602], [48.142, 11.594], [48.132, 11.584], [48.122, 11.572], [48.108, 11.559], [48.095, 11.549]].map(p => xy(...p).join(' ')).join(' L');
  const bild = s('svg', { viewBox: '0 0 1000 629', role: 'group', 'aria-label': 'Schematischer Stadtplan mit euren Wohnungen' },
    s('path', { d: 'M' + isar, class: 'isar' }), s('path', { d: 'M' + [[48.156, 11.414], [48.149, 11.461], [48.143, 11.51], [48.141, 11.558], [48.136, 11.577], [48.128, 11.605]].map(p => xy(...p).join(' ')).join(' L'), class: 'bahn' }));
  const [hx, hy] = xy(48.156, 11.414);
  bild.append(s('circle', { cx: hx, cy: hy, r: 15, class: 'heim' }), s('text', { x: hx, y: hy + 46, class: 'da' }, 'Aubing, ihr'));
  const mitte = xy(48.1374, 11.5755); bild.append(s('circle', { cx: mitte[0], cy: mitte[1], r: 7, class: 'mitte' }));
  for (const w of kopfzeile) {
    const ort = ORTE.find(o => w.lage.toLowerCase().includes(o[0])); if (!ort) { ohne.push(w.lage); continue; }
    const n = belegt[ort[0]] = (belegt[ort[0]] || 0) + 1, [x, y] = xy(ort[1], ort[2]), dx = (n - 1) * 58;
    const g = s('g', { class: 'ort', tabindex: 0, role: 'button', 'aria-label': `Linie U${w.linie}, ${w.lage}`, 'data-f': 'ort-' + w.id }, s('rect', { x: x - 26 + dx, y: y - 18, width: 52, height: 36, rx: 5, fill: farbe(w) }), s('text', { x: x + dx, y: y + 8, class: 'nr' }, 'U' + w.linie));
    if (n === 1) g.append(s('text', { x, y: y + 42, class: 'name' }, w.lage));
    g.addEventListener('click', () => waehlen(w.id)); g.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); waehlen(w.id); } });
    bild.append(g);
  }
  $('plan').replaceChildren(bild, ...(ohne.length ? [el('p', { class: 'meta' }, 'Nicht auf dem Plan: ' + ohne.join(', '))] : []));
}
// Antworten an Claude: Die Seite legt sie verschlüsselt in einen privaten Briefkasten bei GitHub (D.brief), der Mac holt sie beim nächsten Lauf ab. Ersatzweg ist eine fertige Mail an das eigene Postfach.
// Nur mit dem Seitenpasswort lässt sich ein gültiger Code bauen, fremde Nachrichten bewirken also nichts. Jede Antwort hat eine feste id, mehrfaches Senden schadet nicht.
const entwurf = {}, mehr = new Set();
const post = { lesen() { try { return JSON.parse(localStorage.getItem('netzplan-post')) || []; } catch { return post.notfall; } }, setzen(l) { post.notfall = l; try { localStorage.setItem('netzplan-post', JSON.stringify(l)); } catch { /* privater Modus */ } }, notfall: [] };
const frageVon = w => w.braucht && !w.beendet ? w.braucht.kurz + ': ' + w.braucht.text : 'Feedback';
async function code(inhalt) {
  const t = x => new TextEncoder().encode(x), h = await crypto.subtle.importKey('raw', schluessel, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']), k = await crypto.subtle.importKey('raw', await crypto.subtle.sign('HMAC', h, t('netzplan-antwort-schluessel')), 'AES-GCM', false, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12)), c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, t(JSON.stringify(inhalt)))), s64 = b => btoa(String.fromCharCode(...b)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
  return `${s64(iv)}.${s64(c)}`;
}
const inhalt = ({ id, wohnung, frage, text, zeit, grenz, widerruf }) => widerruf ? { id, widerruf, zeit } : grenz ? { id, grenz, zeit } : { id, wohnung, frage: frage.slice(0, 120), text, zeit };
async function mailVon(a) {
  const betreff = a.grenz ? 'Netzplan-Entscheidung' : 'Netzplan-Antwort U' + D.wohnungen.find(w => w.id === a.wohnung).linie;
  return `mailto:${D.postfach}?subject=${encodeURIComponent(betreff)}&body=${encodeURIComponent(`Bitte einfach absenden und nichts ändern. Der Code enthält deine Antwort.\n\n[[${await code(inhalt(a))}]]\n`)}`;
}
// Briefkasten: privates GitHub-Repo. Jede Antwort wird dort ein Eintrag und bleibt liegen, bis der Mac sie abgeholt hat. Der Schlüssel darf nur das.
async function funken(a) {
  if (!D.brief) throw new Error('zu');
  const r = await fetch(`https://api.github.com/repos/${D.brief.repo}/issues`, { method: 'POST', headers: { Authorization: 'Bearer ' + D.brief.schluessel, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' }, body: JSON.stringify({ title: 'Antwort', body: await code(inhalt(a)) }), credentials: 'omit', cache: 'no-store', signal: AbortSignal.timeout(12000) });
  if (r.status !== 201) throw new Error([401, 403, 404, 410].includes(r.status) ? 'zu' : 'netz');
}
const vermerken = (id, neu) => post.setzen(post.lesen().map(a => a.id === id ? { ...a, ...neu } : a));
const laufend = new Set();
async function abschicken(a) {
  laufend.add(a.id);
  try { await funken(a); vermerken(a.id, { gesendet: new Date().toISOString(), auto: true, zu: false }); return true; }
  catch (f) { post.setzen(post.lesen().map(x => x.gesendet ? x : { ...x, zu: f.message === 'zu' })); return false; }
  finally { laufend.delete(a.id); }
}
// Schickt alles Offene der Reihe nach und wiederholt, was der Mac nach einem Tag noch nicht bestätigt hat. Es läuft immer nur ein Durchgang, wer dazukommt, wartet auf den nächsten.
let durchgang = null, nochmal = false;
const faellig = a => a.auto && (!a.gesendet || Date.now() - Date.parse(a.gesendet) > 864e5);
function postAbarbeiten() {
  if (durchgang) { nochmal = true; return durchgang; }
  durchgang = (async () => {
    let neu = false;
    do {
      nochmal = false;
      for (const { id } of post.lesen()) {
        const a = D && post.lesen().find(x => x.id === id); // frisch lesen: inzwischen Zurückgenommenes nicht mehr senden
        if (!a || !faellig(a)) continue;
        if (!await abschicken(a)) { nochmal = false; break; }
        neu = true;
      }
    } while (nochmal);
    return neu;
  })().finally(() => { durchgang = null; });
  return durchgang.then(neu => { if (neu) postMalen(); });
}
function postMalen() { if (!D || $('app').hidden) return; if ($('detail').open) erhalten(detail); erhalten(() => { grenzMalen(); brett(); chats(); }); }
// Zurücknehmen, bevor Claude es abholt. Ob eine Nachricht ohne Rückmeldung doch angekommen ist, weiß die Seite nicht, deshalb gibt es auch dann einen Widerruf. Er geht immer vor dem neuen Text raus.
async function widerrufen(a) {
  const w = { id: crypto.randomUUID(), widerruf: a.id, zeit: new Date().toISOString(), auto: true };
  if (a.gesendet) try { await funken(w); w.gesendet = w.zeit; } catch (f) { if (f.message === 'zu') throw f; }
  post.setzen([...post.lesen().filter(x => x.id !== a.id), w]);
  if (!w.gesendet) postAbarbeiten().then(postMalen);
}
const haengt = () => post.lesen().some(a => a.widerruf && !a.gesendet && !laufend.has(a.id)) ? el('p', { class: 'meta' }, 'Deine vorige Fassung ist noch nicht zurückgenommen, dafür fehlt gerade die Verbindung. Lass die Seite kurz offen.') : null;
const KOPF = a => laufend.has(a.id) ? 'Wird gesendet …' : a.gesendet ? 'Gesendet' : a.auto ? 'Noch nicht gesendet' : 'Noch nicht bestätigt';
const OFFEN = a => laufend.has(a.id) ? 'Einen Moment.' : !a.auto ? 'Falls du die Mail dazu nicht abgeschickt hast, tippe auf Jetzt senden.' : a.zu ? 'Der direkte Weg ist gerade gesperrt. Bitte sende es per Mail und sag Claude Bescheid.' : 'Gerade fehlt die Verbindung. Solange diese Seite offen ist, versucht sie es von selbst noch einmal.';
const WANN = 'beim nächsten Lauf ab, meist innerhalb einer Stunde (täglich 9 bis 22 Uhr)';
const sendeKnopf = (a, f) => el('button', { type: 'button', class: 'klein', 'data-f': f, klick: async e => { const k = e.currentTarget; k.disabled = true; k.textContent = 'Wird gesendet …'; if (await abschicken(a)) postMalen(); else { k.disabled = false; k.textContent = 'Klappt noch nicht, noch einmal senden'; } } }, 'Jetzt senden');
const mailKnopf = (a, f) => el('button', { type: 'button', class: 'klein', 'data-f': f, klick: async () => { location.href = await mailVon(a); } }, 'Per Mail senden');
const aufraeumen = () => { const da = new Set((D.antworten || []).flatMap(a => [a.id, a.paket])); post.setzen(post.lesen().filter(a => !da.has(a.id) && !da.has(a.widerruf) && Date.now() - Date.parse(a.zeit) < 14 * 864e5)); };
// Letzte Antwort auf genau diese Frage, vom eigenen Gerät oder schon auf dem Mac.
const beantwortet = w => [...(D.antworten || []).filter(a => !['zurueck', 'ersetzt'].includes(a.stand)), ...post.lesen()].filter(a => a.wohnung === w.id && a.frage.slice(0, 120) === frageVon(w).slice(0, 120)).sort((a, b) => Date.parse(b.zeit) - Date.parse(a.zeit))[0];
const rufKurz = w => (b => !b ? w.braucht.kurz : b.stand || b.gesendet ? 'Antwort unterwegs' : 'Noch nicht gesendet')(beantwortet(w));
function antwortfeld(w) {
  const key = w.id + frageVon(w), frei = frageVon(w) === 'Feedback', letzte = beantwortet(w), fertig = ['verschickt', 'erledigt'].includes(letzte?.stand), schon = frei && fertig ? null : letzte;
  if (schon && !mehr.has(key)) {
    const fehl = el('p', { role: 'alert', class: 'fehl' }), [kopf, satz] = schon.stand === 'verschickt' ? ['Verschickt', 'Die Nachricht ist raus.']
      : schon.stand ? [frei ? 'Claude hat dein Feedback' : 'Claude hat deine Antwort', frei ? 'Es wird gerade umgesetzt.' : 'Die Nachricht wird gerade vorbereitet.']
        : schon.gesendet ? ['Gesendet', `Claude holt ${frei ? 'dein Feedback' : 'deine Antwort'} ${WANN}. ${frei ? 'Dann wird es umgesetzt.' : 'Daraus wird dann die Nachricht.'}`]
          : [KOPF(schon), OFFEN(schon)];
    return el('div', { class: 'antwort' }, el('p', { role: 'status' }, el('b', {}, kopf), el('br'), satz), fehl, el('p', { class: 'knoepfe' }, schon.stand || schon.gesendet || laufend.has(schon.id) ? null : [sendeKnopf(schon, 'nochmal'), mailKnopf(schon, 'mail')],
      el('button', { type: 'button', class: 'klein', 'data-f': 'mehr', klick: async e => {
        if (!schon.stand) { const k = e.currentTarget; k.disabled = true; try { await widerrufen(schon); } catch { k.disabled = false; fehl.textContent = 'Ändern geht gerade nicht, der direkte Weg ist gesperrt. Sag bitte Claude Bescheid.'; return; } entwurf[key] = schon.text; }
        mehr.add(key); erhalten(detail); brett(); document.querySelector('.antwort textarea')?.focus(); } }, schon.stand ? 'Noch etwas ergänzen' : 'Text ändern')));
  }
  const feld = el('textarea', { id: 'antwort', rows: 3, maxlength: 800, 'data-f': 'antwort-' + w.id, placeholder: frei ? 'Zum Beispiel: Gefällt uns nicht. Oder: Frag nach dem Balkon.' : w.braucht.eingabe || 'Stichworte reichen' }), fehler = el('p', { role: 'alert', class: 'fehl' }), knopf = el('button', { class: 'go' }, 'Senden');
  feld.value = entwurf[key] || ''; feld.addEventListener('input', () => { entwurf[key] = feld.value; });
  const f = el('form', { class: 'antwort' }, el('label', { for: 'antwort' }, frei ? 'Dein Feedback an Claude' : 'Deine Antwort'), feld, el('p', { class: 'meta' }, frei ? 'Das liest nur Claude. Eine Nachricht an den Anbieter geht nur raus, wenn du das hier schreibst.' : 'Claude formuliert daraus die Nachricht und schickt sie ab.'), frei && fertig ? el('p', { class: 'meta' }, `Dein Feedback vom ${zeit(letzte.zeit)} Uhr ist umgesetzt.`) : null, haengt(), fehler, knopf);
  f.addEventListener('submit', async e => {
    e.preventDefault(); const text = feld.value.trim(); if (!text) { fehler.textContent = 'Bitte erst etwas eintippen.'; feld.focus(); return; }
    const a = { id: crypto.randomUUID(), wohnung: w.id, frage: frageVon(w), text, zeit: new Date().toISOString(), auto: true };
    post.setzen([...post.lesen(), a]); delete entwurf[key]; mehr.delete(key); laufend.add(a.id); erhalten(detail);
    await postAbarbeiten(); laufend.delete(a.id); postMalen(); document.querySelector('.antwort [data-f="mehr"]')?.focus({ preventScroll: true });
  });
  return f;
}
const haken = { lesen(k) { try { return localStorage.getItem('netzplan-haken-' + k) === '1'; } catch { return false; } }, setzen(k, an) { try { an ? localStorage.setItem('netzplan-haken-' + k, '1') : localStorage.removeItem('netzplan-haken-' + k); } catch { /* privater Modus */ } } };
function checkliste(w) {
  if (w.beendet || w.status < 2) return null;
  const punkte = [...(w.fragen || []), ...FRAGEN];
  return el('details', { class: 'check', 'data-k': 'check' }, el('summary', {}, 'Checkliste für die Besichtigung'), el('ul', {}, punkte.map(t => { const k = w.id + '|' + t, i = el('input', { type: 'checkbox' }); i.checked = haken.lesen(k); i.addEventListener('change', () => haken.setzen(k, i.checked)); return el('li', {}, el('label', {}, i, el('span', {}, t))); })));
}
function bewertung(w) {
  const p = w.punkte, m = D.mietspiegel, qm = w.kalt && w.groesse ? w.kalt / w.groesse : null, z = n => n.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const max = { Lage: 40, Preis: 25, Größe: 15, Chance: 20 };
  return el('div', { class: 'wert' }, p ? el('p', {}, el('b', {}, `${p.summe} von 100 Punkten`), el('br'), Object.entries(p.teile).map(([k, v]) => `${k} ${v}/${max[k]}`).join(', ')) : null,
    qm && m?.schnitt ? el('p', {}, el('b', {}, `${z(qm)} € je m² kalt`), el('br'), `Münchner Durchschnitt laut Mietspiegel ${m.jahr}: ${z(m.schnitt)} €. `, link(m.link, 'Genau berechnen')) : null);
}
const strecke = w => el('div', { class: 'strecke' + (w.beendet ? ' off' : ''), role: 'img', 'aria-label': 'Stand: ' + (w.beendet ? 'beendet' : STATIONEN[w.status]) },
  STATIONEN.map((_, i) => el('span', { class: 'st' + (i ? '' : ' f') + (i <= w.status ? ' d' : '') + (i === w.status ? (w.beendet ? ' x' : ' n') : '') })));
const blase = n => el('div', { class: 'msg' + (n.von === 'Du' ? ' ich' : '') }, el('small', {}, [n.von === 'Du' ? 'Ihr' : n.von, n.zeit && zeit(n.zeit)].filter(Boolean).join(', ')), el('span', {}, n.text));
const portale = () => [...new Set(D.wohnungen.map(w => w.plattform))].sort();
const sichtbar = () => D.wohnungen.filter(w => portal === 'Alle' || w.plattform === portal);
const kurzstand = w => w.kurzstand ? el('p', { class: 'lage' }, el('b', {}, 'Stand: '), w.kurzstand) : null;
const fakten = w => [w.groesse && `${w.groesse.toLocaleString('de-DE')} m²`, w.zimmer && `${w.zimmer.toLocaleString('de-DE')} Zimmer`, preis(w), w.fahrzeit && `${w.fahrzeit} Min. bis Marienplatz`].filter(Boolean).join(', ');
function karteVon(w) {
  return el('article', { class: 'chat' + (w.beendet ? ' off' : ''), farbe: farbe(w) },
    el('div', { class: 'oben' }, foto(w, 'karte'), el('span', { class: 'platt' }, w.plattform), w.braucht ? el('span', { class: 'ruft' }, rufKurz(w)) : null),
    el('div', { class: 'in' }, el('div', { class: 'kopf' }, badge(w), el('h3', {}, el('button', { type: 'button', class: 'auf', 'data-f': 'chat-' + w.id, klick: () => waehlen(w.id) }, w.lage)), w.punkte ? el('span', { class: 'punkte' }, `${w.punkte.summe} P.`) : null),
      el('p', { class: 'fact' }, fakten(w)), w.art ? el('p', { class: 'meta' }, w.art) : null, kurzstand(w),
      w.nachricht ? blase(w.nachricht) : el('p', { class: 'msg leer' }, 'Noch keine Nachricht'),
      el('div', { class: 'fuss' }, strecke(w), el('span', { class: 'stand' }, w.beendet ? 'Beendet' : STATIONEN[w.status])),
      el('button', { type: 'button', class: 'klein fb', 'data-f': 'fb-' + w.id, 'aria-label': (w.braucht && !w.beendet ? 'Antworten: ' : 'Feedback geben: ') + w.lage, klick: () => { waehlen(w.id); const t = document.querySelector('.antwort textarea'); t?.focus(); t?.scrollIntoView({ block: 'center' }); } }, w.braucht && !w.beendet ? 'Antworten' : 'Feedback geben')));
}
const nachZeit = (a, b) => !!b.braucht - !!a.braucht || b.status - a.status || (b.punkte?.summe || 0) - (a.punkte?.summe || 0) || a.linie - b.linie;
function chats() {
  const liste = sichtbar().sort(nachZeit), alle = portale();
  $('chips').replaceChildren(...['Alle', ...alle].map(p => el('button', { type: 'button', 'aria-pressed': p === portal, 'data-f': 'portal-' + p, klick: () => { portal = p; erhalten(chats); } }, p, el('span', {}, ' ' + D.wohnungen.filter(w => !w.beendet && (p === 'Alle' || w.plattform === p)).length))));
  const laufend = liste.filter(w => !w.beendet);
  const aus = liste.filter(w => w.beendet);
  $('chats').replaceChildren(...[laufend.length ? el('div', { class: 'gitter' }, laufend.map(karteVon)) : el('p', { class: 'nix' }, 'Hier läuft gerade kein Chat.')], ...(aus.length ? [el('details', { class: 'mehr', 'data-k': 'beendet' }, el('summary', {}, `Beendete Chats (${aus.length})`), el('div', { class: 'gitter' }, aus.map(karteVon)))] : []));
  plan();
}
function waehlen(id) { wahl = id; erhalten(detail); if (!$('detail').open) $('detail').showModal(); $('detail').scrollTop = 0; }
function detail() {
  const w = D.wohnungen.find(x => x.id === wahl), box = $('detail'); if (!w) { box.close(); return; }
  box.style.setProperty('--c', farbe(w)); box.setAttribute('aria-label', 'Chat zur Wohnung ' + w.lage);
  const verlauf = w.verlauf?.length ? w.verlauf : w.nachricht ? [w.nachricht] : [];
  box.replaceChildren(el('button', { type: 'button', class: 'zu', 'aria-label': 'Schließen', 'data-f': 'zu', klick: () => box.close() }, '×'), foto(w, 'detail'),
    el('div', { class: 'zwei' },
      el('div', {}, el('div', { class: 'kopf' }, badge(w), el('h2', {}, w.lage)), el('p', { class: 'fact' }, [fakten(w), w.kalt != null && w.warm && `${euro(w.warm)} warm`].filter(Boolean).join(', ')), el('p', { class: 'meta' }, [w.art, 'über ' + w.plattform].filter(Boolean).join(', ')), kurzstand(w),
        w.braucht ? el('p', { class: 'ruf' }, el('b', {}, w.braucht.kurz), el('br'), w.braucht.text) : null, antwortfeld(w),
        el('div', { class: 'verlauf' }, verlauf.length ? verlauf.map(blase) : el('p', { class: 'msg leer' }, 'Noch keine Nachricht')),
        w.naechster ? el('p', { class: 'next' }, el('b', {}, w.beendet ? 'Ergebnis' : 'Nächster Schritt'), el('br'), w.naechster) : null),
      el('div', {}, el('div', { class: 'fuss' }, strecke(w), el('span', { class: 'stand' }, w.beendet ? 'Beendet' : STATIONEN[w.status])), bewertung(w), checkliste(w), link(w.link, w.link?.includes('/messaging/') ? 'Chat im Portal öffnen' : 'Anzeige öffnen', 'go'))));
}
function kopf() {
  const alt = (Date.now() - new Date(D.stand)) / 36e5 > 14;
  $('scan')?.replaceChildren(`Stand: ${zeit(D.stand)} Uhr`, ...(alt ? [el('br'), el('span', { class: 'alt' }, 'Seit über 14 Stunden kein Scan. Ist der Mac an und die Claude-App offen?')] : []));
}
const klappe = (k, titel, ...inhalt) => el('details', { class: 'mehr', 'data-k': k }, el('summary', {}, titel), inhalt);
const REITER = [['start', 'Übersicht'], ['grenz', 'Grenzfälle'], ['log', 'Was bisher geschah'], ['geno', 'Genossenschaften']];
function umschalten(k, fokus) {
  reiter = k;
  for (const [n] of REITER) { const t = $('reiter-' + n), an = n === k; t.setAttribute('aria-selected', an); t.tabIndex = an ? 0 : -1; $('blatt-' + n).hidden = !an; if (an && fokus) t.focus(); if (an) t.parentElement.scrollLeft = t.offsetLeft - 40; }
}
function leiste() {
  const taste = e => { const i = REITER.findIndex(x => x[0] === reiter), n = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: REITER.length - 1 }[e.key]; if (n === undefined) return; e.preventDefault(); umschalten(REITER[(n + REITER.length) % REITER.length][0], true); };
  const l = el('div', { class: 'reiter', role: 'tablist', 'aria-label': 'Bereiche' }, REITER.map(([k, t]) => el('button', { type: 'button', role: 'tab', id: 'reiter-' + k, 'aria-controls': 'blatt-' + k, 'data-f': 'reiter-' + k, klick: () => umschalten(k) }, t, k === 'grenz' && grenzOffen().length ? el('span', { class: 'anz' }, ` ${grenzOffen().length}`) : null)));
  l.addEventListener('keydown', taste); return l;
}
const blatt = (k, ...inhalt) => el('section', { id: 'blatt-' + k, role: 'tabpanel', 'aria-labelledby': 'reiter-' + k }, inhalt);
const tagVon = iso => new Date(iso).toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
// Je Tag erst der Tagesbericht, darunter die einzelnen Ereignisse. Neuestes zuerst.
function geschichte(tag) {
  const log = D.fahrtenbuch || [], berichte = D.berichte || [], wochen = D.wochen || [], heute = tagVon(Date.now()), gestern = tagVon(Date.now() - 864e5);
  const tage = [...new Set([...log.map(f => tagVon(f.zeit)), ...berichte.map(b => b.datum)])].sort().reverse();
  const uhr = z => new Date(z).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' });
  return [el('h2', { class: 'sec' }, 'Was bisher geschah'),
    tage.length ? null : el('p', { class: 'nix' }, 'Noch ist nichts passiert.'),
    tage.map(d => { const b = berichte.find(x => x.datum === d), l = log.filter(f => tagVon(f.zeit) === d), w = wochen.find(x => x.bis === d);
      return el('section', { class: 'tag' }, el('h3', {}, (d === heute ? 'Heute, ' : d === gestern ? 'Gestern, ' : '') + tag(d)),
        el('div', {}, w ? el('p', { class: 'woche' }, el('b', {}, 'Wochenbilanz'), el('br'), w.text) : null, b ? el('p', {}, b.text) : null,
          l.length ? el('ol', {}, l.map(f => el('li', {}, el('time', { datetime: f.zeit }, uhr(f.zeit)), el('span', {}, f.text)))) : null)); }),
    wochen.filter(x => !tage.includes(x.bis)).map(x => el('section', { class: 'tag' }, el('h3', {}, 'Woche bis ' + tag(x.bis)), el('p', {}, x.text)))];
}
function genossen() {
  const alle = D.genossenschaften || [], tipp = alle.filter(g => g.rang).sort((a, b) => a.rang - b.rang), rest = alle.filter(g => !g.rang);
  const zeile = (k, v) => v ? [el('dt', {}, k), el('dd', {}, v)] : [];
  return [el('h2', { class: 'sec' }, tipp.length ? 'Wo sich eine Bewerbung lohnt' : 'Genossenschaften'), D.genoText ? el('p', { class: 'vor-geno' }, D.genoText) : null,
    tipp.length ? el('div', { class: 'tipps' }, tipp.map(g => el('article', { class: 'tipp' }, el('p', { class: 'rang' }, g.empfehlung || g.status), el('h3', {}, g.name), el('p', {}, g.text),
      el('dl', {}, zeile('Lage', g.lage), zeile('Kosten', g.kosten), zeile('Aussicht', g.aussicht), zeile('Haken', g.haken), zeile('Nächster Schritt', g.schritt)), link(g.link, 'Seite öffnen', 'go')))) : null,
    rest.length ? el('h3', { class: 'weitere' }, tipp.length ? 'Weitere im Blick' : 'Im Blick') : null,
    el('ul', { class: 'geno' }, rest.map(g => el('li', {}, el('b', {}, link(g.link, g.name) || g.name), el('span', { class: 'gs' }, g.status), el('p', {}, g.text))))];
}
// Grenzfälle: Wohnungen knapp neben den Vorgaben. Erst für alle auswählen, dann geht alles zusammen raus.
let auswahl = {};
const WAHL = { rein: 'Reinnehmen', raus: 'Rauslassen' };
const grenzPost = g => post.lesen().filter(a => a.grenz?.[g.id]).sort((a, b) => Date.parse(b.zeit) - Date.parse(a.zeit))[0];
const grenzMac = g => (D.antworten || []).filter(a => a.frage === 'Grenzfall' && a.wohnung === g.id && ['angekommen', 'beginnt'].includes(a.stand)).sort((a, b) => Date.parse(b.zeit) - Date.parse(a.zeit))[0];
const grenzOffen = () => (D.grenzfaelle || []).filter(g => !g.entscheidung && !grenzMac(g));
function grenzKarte(g, i) {
  const unterwegs = grenzPost(g), da = !unterwegs && grenzMac(g), w = { ...g, linie: i + 1 }, zeile = (k, v) => v ? [el('dt', {}, k), el('dd', {}, v)] : [];
  const knopf = k => el('button', { type: 'button', 'aria-pressed': auswahl[g.id] === k, 'data-f': k + '-' + g.id, 'aria-label': WAHL[k] + ': ' + g.lage, klick: () => { if (auswahl[g.id] === k) delete auswahl[g.id]; else auswahl[g.id] = k; erhalten(grenzMalen); } }, WAHL[k]);
  return el('article', { class: 'tipp grenz', farbe: farbe(w) }, foto(w, 'grenz'), el('div', { class: 'in' }, el('h3', {}, g.lage), el('p', { class: 'fact' }, [fakten(g), g.kalt != null && g.warm && `${euro(g.warm)} warm`].filter(Boolean).join(', ')), el('p', { class: 'meta' }, [g.art, 'über ' + g.plattform].filter(Boolean).join(', ')),
    el('p', { class: 'ruf' }, el('b', {}, 'Warum Grenzfall? '), g.grund), el('dl', {}, zeile('Dafür', g.dafuer), zeile('Dagegen', g.dagegen), zeile('Wenn ihr sie reinnehmt', g.folge)), link(g.link, 'Anzeige öffnen', 'klein'),
    unterwegs ? el('p', { class: 'gewaehlt', role: 'status' }, el('b', {}, WAHL[unterwegs.grenz[g.id]]), unterwegs.gesendet ? '. Gesendet, Claude setzt es beim nächsten Lauf um.' : laufend.has(unterwegs.id) ? '. Wird gesendet …' : '. Noch nicht gesendet.')
      : da ? el('p', { class: 'gewaehlt', role: 'status' }, el('b', {}, WAHL[da.text] || 'Entschieden'), '. Claude hat eure Entscheidung und setzt sie gerade um.')
        : el('div', { class: 'wahl', role: 'group', 'aria-label': 'Entscheidung zu ' + g.lage }, knopf('rein'), knopf('raus'))));
}
function grenzMalen() {
  const box = $('blatt-grenz'), alle = D.grenzfaelle || [], jetzt = alle.filter(g => !g.entscheidung), alt = alle.filter(g => g.entscheidung), wartend = post.lesen().filter(a => a.grenz);
  for (const id in auswahl) { const g = alle.find(g => g.id === id); if (!g || grenzPost(g) || grenzMac(g) || (g.entscheidung && !(g.entscheidung === 'raus' && auswahl[id] === 'rein'))) delete auswahl[id]; }
  const n = Object.keys(auswahl).length;
  const senden = async () => {
    const a = { id: crypto.randomUUID(), grenz: { ...auswahl }, zeit: new Date().toISOString(), auto: true };
    post.setzen([...post.lesen(), a]); auswahl = {}; laufend.add(a.id); erhalten(grenzMalen); brett(); $('grenz-post')?.focus(); await postAbarbeiten(); laufend.delete(a.id); postMalen(); $('grenz-post')?.focus();
  };
  box.replaceChildren(...[el('h2', { class: 'sec' }, 'Rein oder raus?'), el('p', { class: 'vor-geno' }, 'Diese Wohnungen liegen knapp neben euren Vorgaben. Claude schreibt dort erst, wenn ihr sie reinnehmt. Eure Vorgaben für alle anderen bleiben gleich.'),
    wartend.map((a, i) => el('div', { class: 'ruf', ...(i === wartend.length - 1 ? { id: 'grenz-post', tabindex: '-1' } : {}) }, el('p', { role: 'status' }, el('b', {}, KOPF(a)), el('br'), a.gesendet ? `Claude holt eure Entscheidung ${WANN}.` : OFFEN(a)), el('p', { role: 'alert', class: 'fehl' }),
      el('p', { class: 'knoepfe' }, a.gesendet || laufend.has(a.id) ? null : [sendeKnopf(a, 'gsend-' + a.id), mailKnopf(a, 'gmail-' + a.id)], el('button', { type: 'button', class: 'klein', 'data-f': 'gweg-' + a.id, klick: async e => {
        const k = e.currentTarget; k.disabled = true; try { await widerrufen(a); } catch { k.disabled = false; k.closest('.ruf').querySelector('.fehl').textContent = 'Ändern geht gerade nicht, der direkte Weg ist gesperrt. Sag bitte Claude Bescheid.'; return; }
        auswahl = { ...a.grenz, ...auswahl }; postMalen(); const g = Object.keys(a.grenz)[0]; (document.querySelector(`[data-f="${a.grenz[g]}-${g}"]`) || document.querySelector(`[data-f="gdoch-${g}"]`))?.focus(); } }, 'Auswahl ändern')))),
    haengt(), jetzt.length ? el('div', { class: 'tipps' }, jetzt.map(g => grenzKarte(g, alle.indexOf(g)))) : el('p', { class: 'nix' }, 'Gerade gibt es nichts zu entscheiden.'),
    n ? el('div', { class: 'senden' }, el('span', { role: 'status' }, n === 1 ? '1 Entscheidung ausgewählt' : `${n} Entscheidungen ausgewählt`), el('button', { type: 'button', class: 'go', 'data-f': 'gsenden', klick: senden }, 'Senden')) : null,
    alt.length ? [el('h3', { class: 'weitere' }, 'Schon entschieden'), el('ul', { class: 'geno' }, alt.map(g => { const w = D.wohnungen.find(w => w.id === g.id), p = grenzPost(g), neu = p ? p.grenz[g.id] === 'rein' : grenzMac(g)?.text === 'rein';
      return el('li', {}, el('b', {}, link(g.link, g.lage) || g.lage), el('span', { class: 'gs' }, g.entscheidung === 'rein' ? 'Reingenommen' : 'Rausgelassen'), el('p', {}, g.grund),
        g.entscheidung === 'rein' ? (w ? el('button', { type: 'button', class: 'klein', 'data-f': 'gchat-' + g.id, klick: () => waehlen(g.id) }, 'Zum Chat') : null)
          : neu ? el('p', {}, 'Wird doch reingenommen.') : el('button', { type: 'button', class: 'klein', 'aria-pressed': auswahl[g.id] === 'rein', 'data-f': 'gdoch-' + g.id, klick: () => { if (auswahl[g.id]) delete auswahl[g.id]; else auswahl[g.id] = 'rein'; erhalten(grenzMalen); } }, auswahl[g.id] ? 'Doch nicht' : 'Doch reinnehmen')); }))] : null].flat(Infinity).filter(Boolean));
}
// Merkt sich je Gerät, was ausgeblendet ist. Ändert sich der Text einer Wohnung, erscheint sie wieder.
const kurzform = t => { let h = 5381; for (const z of t) h = (h * 33 ^ z.codePointAt(0)) >>> 0; return h.toString(36); };
const aufgaben = () => [...D.wohnungen.filter(w => !w.beendet && w.braucht).map(w => ({ k: 'weg-' + kurzform(w.id + w.braucht.kurz + w.braucht.text), titel: w.lage, text: w.braucht.text, w })),
  ...(g => g.length ? [{ k: 'weg-' + kurzform('grenz' + g.map(x => x.id).join()), titel: g.length === 1 ? 'Ein Grenzfall wartet auf euch' : `${g.length} Grenzfälle warten auf euch`, text: g.map(x => x.lage).join(', ') + ': rein oder raus?', grenz: !g.every(grenzPost) ? 'Entscheiden' : g.every(x => grenzPost(x).gesendet) ? 'Entscheidung unterwegs' : 'Noch nicht gesendet' }] : [])(grenzOffen()),
  ...(D.hinweise || []).map(h => ({ k: 'weg-' + kurzform(h.titel), titel: h.titel, text: h.text }))];
function brett() {
  const box = $('brett'); if (!box) return;
  const alle = aufgaben(), da = alle.filter(x => !haken.lesen(x.k)), weg = alle.length - da.length, zu = haken.lesen('brett-zu');
  const neu = f => { erhalten(brett); document.querySelector(`[data-f="${f}"]`)?.focus({ preventScroll: true }); };
  const zeile = ({ k, titel, text, w, grenz }) => {
    const innen = [w ? badge(w) : el('span', { class: 'badge' }, 'Info'), el('span', {}, el('b', {}, titel), el('span', { class: 't' }, text)), w || grenz ? el('span', { class: 'w' }, w ? rufKurz(w) : grenz) : null];
    return el('div', { class: 'zeile' }, w ? el('button', { type: 'button', class: 'dep', farbe: farbe(w), 'data-f': 'ruf-' + w.id, klick: () => waehlen(w.id) }, innen) : grenz ? el('button', { type: 'button', class: 'dep', 'data-f': 'ruf-grenz', klick: () => { umschalten('grenz', true); scrollTo(0, 0); } }, innen) : el('div', { class: 'dep' }, innen),
      el('button', { type: 'button', class: 'weg', title: 'Ausblenden', 'aria-label': titel + ' ausblenden', klick: () => { haken.setzen(k, true); neu('brett'); } }, '×'));
  };
  box.replaceChildren(el('h2', {}, el('button', { type: 'button', 'aria-expanded': !zu, 'aria-controls': 'brett-liste', 'data-f': 'brett', klick: () => { haken.setzen('brett-zu', !zu); neu('brett'); } }, el('span', {}, `Braucht euch (${da.length})`), el('span', { class: 'pfeil' }, zu ? 'Ausklappen' : 'Einklappen'))),
    el('div', { id: 'brett-liste', ...(zu ? { hidden: '' } : {}) }, da.map(zeile),
      weg ? el('button', { type: 'button', class: 'wieder', klick: () => { alle.forEach(x => haken.setzen(x.k, false)); neu('brett'); } }, `Ausgeblendete wieder anzeigen (${weg})`) : null));
}
function zeigen() {
  const aktiv = D.wohnungen.filter(w => !w.beendet), berichte = D.berichte || [];
  const tag = d => new Date(d + 'T12:00:00Z').toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Berlin' });
  const offen = aufgaben();
  $('app').replaceChildren(
    el('header', { class: 'sign' }, el('div', { class: 'wrap' }, el('div', {}, el('small', {}, 'Nächster Halt'), el('h1', {}, 'Neues Zuhause')), el('p', { class: 'scan', id: 'scan' })), leiste()),
    el('div', { class: 'wrap' }, blatt('start',
      offen.length ? el('section', { class: 'board', id: 'brett' }) : null,
      el('section', { class: 'today' }, el('div', {}, el('h2', {}, berichte[0] ? tag(berichte[0].datum) : 'Der Tag in Kürze'), el('p', {}, berichte[0]?.text || 'Noch kein Bericht.'), offen.length ? null : el('p', { class: 'ruhe' }, 'Ihr müsst gerade nichts tun.')),
        el('dl', {}, [[aktiv.length, aktiv.length === 1 ? 'Wohnung im Rennen' : 'Wohnungen im Rennen'], ...(D.zahlen || []).map(z => [z.wert, z.text])].flatMap(([w, t]) => [el('dt', {}, String(w)), el('dd', {}, t)]))),
      el('div', { class: 'top' }, el('h2', { class: 'sec' }, 'Eure Chats'), el('div', { class: 'chips', id: 'chips' })),
      el('div', { id: 'chats' }),
      el('div', { class: 'unten' },
        klappe('plan', 'Stadtplan', el('div', { id: 'plan' })),
        klappe('rest', 'Anzeigen, Handy und Abmelden', el('div', { class: 'side' },
          el('section', {}, el('h3', {}, 'Eure Anzeigen'), el('ul', {}, (D.anzeigen || []).map(a => el('li', {}, link(a.link, a.titel) || a.titel, el('small', {}, a.text))))),
          D.ntfy ? el('section', {}, el('h3', {}, 'Nachrichten aufs Handy'), el('p', {}, 'Installiere die App ntfy und abonniere dort diesen Kanal. Gebt den Namen niemandem weiter.'), el('p', {}, el('code', {}, D.ntfy)), el('p', {}, link('https://ntfy.sh/' + D.ntfy, 'Kanal öffnen'))) : null,
          D.test && D.test.A.gesendet + D.test.B.gesendet ? el('section', {}, el('h3', {}, 'Welcher Text wirkt?'), ['A', 'B'].map(f => el('p', {}, `Fassung ${f}: ${D.test[f].gesendet} gesendet, ${D.test[f].antworten} beantwortet`))) : null,
          el('p', {}, el('button', { type: 'button', class: 'klein', klick: abmelden }, 'Auf diesem Gerät abmelden')))))), blatt('grenz'), blatt('log', geschichte(tag)), blatt('geno', genossen())));
  setTimeout(postAbarbeiten, 500); umschalten(reiter); $('sperre').hidden = true; $('app').hidden = false; kopf(); brett(); chats(); grenzMalen(); if ($('detail').open) detail();
}
$('detail').addEventListener('click', e => { if (e.target === $('detail')) $('detail').close(); });
document.addEventListener('visibilitychange', auffrischen); addEventListener('online', auffrischen); setInterval(auffrischen, 5 * 60e3);
start();
