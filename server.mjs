// ═════════════════════════════════════════════════════════════════════════════════════════════
//  GIOCA INSIEME · il server della «Piazza della Gentilezza»  (versione 3: la piazza è APERTA, con nome e bambino o bambina)
//
//  Due file, nessun pacchetto da installare: server.mjs + moderazione.mjs (devono stare nella stessa cartella). Serve soltanto Node (18 o più nuovo).
//  Si avvia con:   node server.mjs      (oppure doppio clic su avvia-server.bat, se sei su Windows)
//
//  Come funziona, in breve
//  • La piazza è aperta: il bambino tocca «Gioca insieme», scrive il suo nome (solo il nome) e sceglie se è un bambino o una bambina, ed entra: senza codici, permessi o account.
//    Il server lo mette in una «Piazza 1», «Piazza 2»… (fino a 16 bambini ciascuna; quando una è piena se ne apre un'altra).
//  • Dalla piazza si va nei 15 livelli, INSIEME: ci si vede, e le tappe completate da uno valgono per tutti. Nei «Giochi della Scuola» ci sono la caccia al tesoro
//    e la partita del fair play: nella partita il server divide i bambini in due squadre (Girasoli e Arcobaleno, sempre pari o quasi) e conta i gesti gentili di ognuna.
//    Nessuno perde: la coppa del fair play è per tutti.
//  • Si può scrivere liberamente (80 caratteri al massimo), ma ogni messaggio passa dal controllo delle parole (moderazione.mjs): parolacce, insulti, minacce,
//    numeri di telefono, indirizzi, altre app… vengono fermati e NON arrivano agli altri. Chi insiste viene zittito in automatico (1, 3, poi 10 minuti) e,
//    se continua ancora, mandato fuori dalla piazza per un po'. NON ci sono adulti «Guardiani» né parole segrete: il controllo è tutto automatico.
//  • Il nome passa dallo stesso controllo e dev'essere solo un nome (una parola, da 2 a 14 lettere: niente cognomi, numeri o simboli). Se due bambini della piazza
//    hanno lo stesso nome, al secondo si aggiunge un numero («Mario 2»). Chi non vuole usare il suo nome riceve un nome a sorpresa (animale + colore, per esempio «Giraffa Rossa»).
//  • Il server non salva NIENTE su disco e non scrive mai nomi o messaggi nei registri: piazze, posizioni e chat esistono solo nella memoria.
//
//  Il gioco e il server si parlano con messaggi JSON dentro una connessione WebSocket (protocollo scritto a mano qui sotto, RFC 6455).
// ═════════════════════════════════════════════════════════════════════════════════════════════
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { pulisci, valuta, PESO_COLPO } from './moderazione.mjs';


export const VERSIONE = 3;                 // (la 3 non ha più i Guardiani: un gioco della versione 2 riceve «versione» e chiede di ricaricare la pagina)
const GUID_WS = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

// ───────────────────────── cose condivise con il gioco (il gioco ha la sua copia, e una prova controlla che siano uguali) ─────────────────────────
// Frasi pronte: [id, emoji, testo]. Le «emozioni» (testo vuoto) sono solo un'emoji sopra la testa.
export const FRASI = [
  ['ciao', '👋', 'Ciao!'],
  ['giochiamo', '🎈', 'Giochiamo insieme?'],
  ['vieni', '🤗', 'Vieni con noi!'],
  ['bello', '😊', 'Che bello giocare con voi!'],
  ['grazie', '🙏', 'Grazie!'],
  ['prego', '💜', 'Prego!'],
  ['bravo', '👏', 'Bravo, bravissimo!'],
  ['aiutami', '🆘', 'Mi aiuti, per favore?'],
  ['aiuto', '🤝', 'Ti do una mano!'],
  ['scusa', '🙇', 'Scusa!'],
  ['nientef', '😌', 'Non fa niente!'],
  ['cuori', '💜', 'Raccogliamo i cuori insieme!'],
  ['aspetta', '✋', 'Aspettami, per favore!'],
  ['qui', '📍', 'Sono qui!'],
  ['ridere', '😄', 'Che ridere!'],
  ['amici', '💞', 'Siamo amici!'],
  ['riposo', '😴', 'Mi riposo un attimo.'],
  ['e_cuore', '💜', ''], ['e_sorriso', '😀', ''], ['e_applauso', '👏', ''], ['e_festa', '🎉', ''], ['e_stella', '🌟', ''], ['e_saluto', '👋', '']
];
const FRASE_PER_ID = new Map(FRASI.map(([id, emoji, testo]) => [id, { id, emoji, testo }]));

// colori e animali: il server manda solo i numeri, i nomi li compone il gioco con le sue tabelle: [maschile, femminile, colore]
export const COLORI = [['Rosso', 'Rossa', '#e8212b'], ['Blu', 'Blu', '#1f5bd8'], ['Verde', 'Verde', '#2f9e44'], ['Giallo', 'Gialla', '#f2b705'],
  ['Arancione', 'Arancione', '#f76707'], ['Viola', 'Viola', '#8e44ad'], ['Rosa', 'Rosa', '#f06595'], ['Turchese', 'Turchese', '#12b5b0']];
export const ANIMALI = [['Leone', 'm'], ['Tigre', 'f'], ['Panda', 'm'], ['Koala', 'm'], ['Delfino', 'm'], ['Farfalla', 'f'], ['Coniglio', 'm'], ['Giraffa', 'f'], ['Tartaruga', 'f'], ['Pinguino', 'm'],
  ['Elefante', 'm'], ['Rondine', 'f'], ['Volpe', 'f'], ['Orso', 'm'], ['Gufo', 'm'], ['Scoiattolo', 'm'], ['Cavallo', 'm'], ['Pulcino', 'm'], ['Balena', 'f'], ['Coccinella', 'f']];

// ───────────────────────── il nome del bambino ─────────────────────────
// Solo il nome di battesimo: UNA parola, da 2 a 14 caratteri, fatta di lettere (con al massimo un apostrofo o un trattino in mezzo, come in «D'Angelo» o «Anna-Maria»).
// Niente numeri, spazi o simboli: così non ci stanno cognomi, telefoni, indirizzi o «codici». Passa anche dal controllo delle parole della chat (parolacce, insulti…).
// Il sesso («m» bambino, «f» bambina) serve solo a disegnare l'avatar giusto.
export const NOME_MIN = 2, NOME_MAX = 14;
const LETTERE = 'A-Za-zÀ-ÖØ-öø-ſ\u0218-\u021B\u1E00-\u1EFF';       // l'alfabeto latino con gli accenti europei (anche ș/ț del rumeno e le lettere del vietnamita): niente cirillico, greco, arabo, cinese…
const RE_NOME = new RegExp('^[' + LETTERE + ']+(?:[\'-][' + LETTERE + ']+)?$');
const NOMI_LECITI = new Set(['pippa', 'huy', 'hui']);       // nomi veri (italiano, vietnamita, cinese) che il controllo delle parole scambierebbe per altro
const NOMI_NO = new Set(['hitler', 'mussolini', 'duce']);       // parole che nella chat si possono dire (a lezione di storia) ma non sono nomi da dare a un bambino
export function controllaNome(nm) {
  if (typeof nm !== 'string' || nm.length > 60) return { ok: false, c: 'formato' };
  let s = nm.normalize('NFC').replace(/\p{Cf}/gu, '').trim().replace(/[’‘`´ʼ]/g, "'").replace(/[‐‑–—]/g, '-');
  if (s.length < NOME_MIN || s.length > NOME_MAX || !RE_NOME.test(s)) return { ok: false, c: 'formato' };
  s = s.toLowerCase().replace(/(^|['-])(.)/g, (m, a, b) => a + (b.toUpperCase().length === 1 ? b.toUpperCase() : b));       // «MARIO» e «mario» diventano «Mario»
  const k = s.toLowerCase();
  if (NOMI_NO.has(k) || (!NOMI_LECITI.has(k) && !valuta(s).ok)) return { ok: false, c: 'parola' };
  return { ok: true, nome: s };
}
const chiaveNome = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/['-]/g, '');

// la piazza (coordinate della stanza: x a destra, z verso il fondo, si entra da z≈0)
export const PIAZZA = { xMax: 6.8, zMin: -34.8, zMax: 0.6, inizio: [0, -1.6] };
// i posti dove possono comparire i cuori da raccogliere insieme (liberi da fontana, alberi, panchine)
export const SPOT_CUORI = [[-4.6, -3.4], [-1.6, -4.2], [1.8, -3.2], [4.7, -4.6], [-5.2, -6.2], [-2.4, -7.0], [2.6, -6.8], [5.0, -8.2], [-4.4, -10.2], [-3.2, -13.4], [3.5, -10.0], [4.2, -12.8],
  [-5.4, -12.4], [5.8, -11.0], [-2.4, -15.6], [2.2, -15.4], [-5.0, -16.6], [5.2, -17.0], [-3.4, -18.6], [3.2, -19.0], [-1.8, -21.2], [1.9, -21.4], [-4.6, -21.0], [4.8, -21.0]];
export const N_CUORI = 12;

// ── la raccolta differenziata: i cestini della piazza e i rifiuti da portarci (stesso elenco del gioco: una prova controlla che siano uguali) ──
// Cestini: [x, z, colore]. Colori: 0 giallo (plastica e lattine), 1 blu (carta e cartone), 2 verde (vetro), 3 marrone (umido: bucce e avanzi). Due per colore, uno a destra e uno a sinistra.
export const BIDONI = [[-5.4, -1.4, 2], [-5.5, -12.0, 0], [-4.4, -14.8, 3], [-5.2, -26.3, 1], [5.4, -1.4, 0], [5.5, -10.6, 1], [4.6, -14.8, 2], [5.3, -26.3, 3]];
// Rifiuti: [nome, colore del cestino giusto]
export const RIFIUTI = [['lattina', 0], ['bottiglia', 0], ['vetro', 2], ['banana', 3], ['giornale', 1], ['cartone', 1], ['mela', 3]];
// I posti dove possono comparire i rifiuti (liberi da fontana, alberi, panchine, cestini, giochi, campo da calcio, palco del quiz)
export const SPOT_RIFIUTI = [[-4.2, -0.4], [1.7, -0.4], [-1.3, -0.5], [4.2, -0.5], [6.2, -4.3], [-2.7, -8], [2.7, -8], [6.2, -8.2], [4.1, -9.9], [6.2, -12], [-4.2, -12.9], [4.1, -13.2], [-6.2, -14.8], [-1, -15.8], [1, -15.8],
  [5.1, -16.3], [-3.5, -16.5], [-0.7, -17.8], [2.4, -17.8], [-6.2, -18], [-4.8, -19.9], [3.1, -20.8], [-1.9, -21.1], [0.7, -21.8], [-6, -22], [6, -22], [1.3, -24.4], [-1.4, -24.6], [-4.6, -24.9], [3.8, -25.6],
  [-3.7, -26.9], [-6.2, -27.7], [6.2, -27.7], [-3.7, -30.1], [-2.2, -32.5], [-5, -32.8], [0, -34.2]];
export const N_RIFIUTI = 10;          // rifiuti sparsi per ogni «ondata»

// ── il quiz della gentilezza: la stessa domanda a tutta la piazza ──
// La risposta giusta è sempre la prima di questo elenco: il server mescola le risposte ogni volta e non la manda mai prima che la domanda sia chiusa.
export const QUIZ = [
  { q: 'Un compagno è solo in un angolo del cortile. Che cosa fai?', o: ['Lo invito a giocare con noi', 'Faccio finta di non vederlo', 'Rido di lui'], g: 0, sp: 'Invitare chi è solo è un gesto bellissimo: così nessuno resta indietro.' },
  { q: 'Hai rotto per sbaglio il giocattolo di un amico. Che cosa fai?', o: ['Gli dico la verità e chiedo scusa', 'Lo nascondo e non dico niente', 'Do la colpa a un altro'], g: 0, sp: 'Dire la verità richiede coraggio e fa nascere la fiducia.' },
  { q: 'È arrivato un bambino nuovo che parla un’altra lingua. Come lo accogli?', o: ['Con un sorriso, e giochiamo insieme', 'Lo evito', 'Lo prendo in giro'], g: 0, sp: 'Le differenze sono una ricchezza: insieme si impara di più.' },
  { q: 'Che cosa vuol dire rispettare gli altri?', o: ['Ascoltare e trattare bene tutti', 'Fare sempre come dico io', 'Parlare sopra gli altri'], g: 0, sp: 'Rispettare vuol dire trattare gli altri come vorremmo essere trattati noi.' },
  { q: 'Un amico è triste. Che cosa puoi fare?', o: ['Stargli vicino e ascoltarlo', 'Dirgli di smettere subito', 'Andare via'], g: 0, sp: 'A volte basta esserci: un ascolto o un abbraccio fanno stare meglio.' },
  { q: 'Che cosa si dice quando qualcuno ti fa un regalo?', o: ['Grazie', 'Ancora', 'Non mi piace'], g: 0, sp: '«Grazie» è una parola piccola con un grande potere.' },
  { q: 'Qualcuno ti fa sentire a disagio o ti spaventa. Che cosa fai?', o: ['Lo dico subito a un adulto di cui mi fido', 'Lo tengo segreto', 'Faccio finta di niente'], g: 0, sp: 'Nessun bambino deve avere paura: parlarne con un adulto di fiducia è una scelta coraggiosa e giusta.' },
  { q: 'Un bambino viene preso in giro per come è fatto. Che cosa fai?', o: ['Sto dalla sua parte e chiamo un adulto', 'Rido insieme agli altri', 'Guardo e basta'], g: 0, sp: 'Aiutare chi viene preso in giro è coraggio: insieme siamo più forti.' },
  { q: 'Hai promesso di aiutare un amico. Che cosa fai?', o: ['Mantengo la promessa', 'Me ne dimentico', 'Dico che non ho mai promesso'], g: 0, sp: 'Chi mantiene le promesse si fa voler bene.' },
  { q: 'Come si può aiutare chi ha meno di noi?', o: ['Condividendo con gentilezza', 'Ridendo di lui', 'Facendo finta di non vedere'], g: 0, sp: 'Condividere rende felici sia chi dà sia chi riceve.' },
  { q: 'Un compagno ha bisogno di aiuto con i compiti. Che cosa fai?', o: ['Lo aiuto a capire, con pazienza', 'Gli dico che è lento', 'Mi arrabbio con lui'], g: 0, sp: 'Aiutare con pazienza fa crescere tutti e due.' },
  { q: 'Che cosa fa un vero amico?', o: ['Ti vuole bene anche quando sbagli', 'Ti lascia solo se perdi', 'Ti prende in giro davanti a tutti'], g: 0, sp: 'Un vero amico c’è nei momenti belli e in quelli difficili.' },
  { q: 'In quale raccolta si butta una bottiglia di vetro?', o: ['Nel vetro', 'Nell’umido', 'Nella carta'], g: 0, sp: 'Il vetro si può riciclare tantissime volte.' },
  { q: 'Dove si butta una scatola di cartone pulita?', o: ['Nella carta', 'Nel vetro', 'Nell’umido'], g: 0, sp: 'Carta e cartone vanno insieme nella raccolta della carta.' },
  { q: 'Dove si buttano le bucce della frutta?', o: ['Nell’umido', 'Nel vetro', 'Nella plastica'], g: 0, sp: 'Le bucce vanno nell’umido e diventano compost, un cibo per la terra.' },
  { q: 'Come si può risparmiare l’acqua?', o: ['Chiudendo il rubinetto mentre ci si lava i denti', 'Lasciando il rubinetto aperto', 'Facendo scorrere l’acqua per gioco'], g: 0, sp: 'Ogni goccia conta: l’acqua pulita è preziosa.' },
  { q: 'Che cosa serve alle piante per crescere?', o: ['Acqua, luce e terra', 'Solo buio', 'Plastica'], g: 0, sp: 'Le piante usano la luce del sole per fare il loro cibo.' },
  { q: 'Che cosa fa male al mare?', o: ['La plastica abbandonata', 'Una spiaggia pulita', 'I pesciolini che nuotano'], g: 0, sp: 'La plastica finita in mare fa male a pesci e tartarughe: va sempre riciclata.' },
  { q: 'Quale gesto aiuta il nostro pianeta?', o: ['Spegnere la luce quando esco dalla stanza', 'Lasciare tutte le luci accese', 'Sprecare il cibo'], g: 0, sp: 'Risparmiare energia aiuta l’ambiente, e anche le bollette di casa!' },
  { q: 'Hai finito il succo in un parco e il cestino è lontano. Che cosa fai?', o: ['Porto il rifiuto fino al cestino', 'Lo lascio sul prato', 'Lo nascondo dietro un albero'], g: 0, sp: 'Un parco pulito è bello per tutti: i rifiuti si portano fino al cestino.' },
  { q: 'Qual è il pianeta più vicino al Sole?', o: ['Mercurio', 'Marte', 'Nettuno'], g: 0, sp: 'Mercurio è il pianeta più vicino al Sole.' },
  { q: 'Quale animale produce il miele?', o: ['L’ape', 'La formica', 'La coccinella'], g: 0, sp: 'Le api trasformano il nettare dei fiori in miele, e aiutano anche i fiori a diventare frutti.' },
  { q: 'Quante zampe ha un ragno?', o: ['Otto', 'Sei', 'Quattro'], g: 0, sp: 'I ragni hanno otto zampe, gli insetti ne hanno sei.' },
  { q: 'Che colore si ottiene mescolando il giallo e il blu?', o: ['Verde', 'Rosso', 'Viola'], g: 0, sp: 'Giallo e blu insieme fanno il verde.' },
  { q: 'In quale stagione molti alberi perdono le foglie?', o: ['In autunno', 'In primavera', 'In estate'], g: 0, sp: 'In autunno molti alberi si preparano all’inverno e lasciano cadere le foglie.' },
  { q: 'Quale di questi animali è un mammifero?', o: ['Il delfino', 'Il pesce rosso', 'La tartaruga'], g: 0, sp: 'Il delfino respira aria e allatta i suoi cuccioli: è un mammifero.' },
  { q: 'Che cosa ci dà luce e calore durante il giorno?', o: ['Il Sole', 'La Luna', 'Un lampione'], g: 0, sp: 'Il Sole è la stella più vicina a noi: ci dà luce e calore.' },
  { q: 'Quanti sono i giorni della settimana?', o: ['Sette', 'Cinque', 'Dieci'], g: 0, sp: 'Lunedì, martedì, mercoledì, giovedì, venerdì, sabato e domenica: sono sette.' },
  { q: 'Che cosa si usa per guardare le stelle da lontano?', o: ['Il telescopio', 'Il martello', 'Il cucchiaio'], g: 0, sp: 'Il telescopio fa vedere da vicino ciò che è lontanissimo, come i pianeti.' },
  { q: 'Di quale paese è la capitale Roma?', o: ['Italia', 'Francia', 'Spagna'], g: 0, sp: 'Roma è la capitale d’Italia.' }
];
export const QUIZ_N = 5;              // domande per partita
export const QUIZ_SOGLIA = 3;         // punti di squadra per vincere il premio (3 su 5)

const FRASE_OGNI_MS = 1200;      // una frase ogni 1,2 secondi al massimo
const RAGGIO_RIF = 3.0;          // quanto vicino (per il server) deve essere chi raccoglie un rifiuto: più largo del gioco, per il ritardo della rete
const RAGGIO_BID = 3.0;          // e quanto vicino a un cestino chi ci butta dentro il rifiuto
const RAGGIO_CUORE = 3.0;        // quanto vicino (per il server) deve essere chi raccoglie un cuore: più largo del gioco, per il ritardo della rete

const ora = () => Date.now();
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const arrot = (v, n = 2) => { const k = 10 ** n; return Math.round(v * k) / k; };
const limita = (v, a, b) => Math.max(a, Math.min(b, v));

// Le tappe di ogni livello (stesso elenco del gioco: una prova controlla che siano uguali). Il server accetta solo questi id.
export const LIVELLI = {
  g1: ['g1_f0.0', 'g1_f1.0', 'g1_f2.0', 'g1_f3.0', 'g1_f4.0', 'g1_v0.0', 'g1_v1.0'],
  g2: ['g2_co.0', 'g2_ga.0', 'g2_gt.0', 'g2_ca.0', 'g2_pe.0'],
  g3: ['g3_pul.0', 'g3_nid.0'],
  o1: ['o1_gino.0', 'o1_teresa.0', 'o1_carlo.0', 'o1_lina.0', 'o1_piero.0'],
  o2: ['o2_gino.0', 'o2_teresa.0', 'o2_carlo.0', 'o2_lina.0', 'o2_piero.0'],
  o3: ['o3_gino.0', 'o3_teresa.0', 'o3_carlo.0', 'o3_lina.0', 'o3_piero.0', 'o3_ada.0'],
  v1: ['v1_ca.0', 'v1_ca.1', 'v1_ca.2', 'v1_gt.0', 'v1_gt.1', 'v1_gt.2'],
  v2: ['v2_r0.0', 'v2_r1.0', 'v2_r2.0', 'v2_r3.0', 'v2_r4.0', 'v2_r5.0'],
  v3: ['v3_pina.0'],
  s1: ['s1_a0.0', 's1_a1.0', 's1_a2.0', 's1_a3.0', 's1_a4.0'],
  s2: ['s2_teo.0', 's2_teo.1'],
  s3: ['s3_leo.0', 's3_mia.0'],
  s4: ['s4_m0.0', 's4_m1.0', 's4_m2.0', 's4_m3.0', 's4_m4.0', 's4_m5.0', 's4_m6.0', 's4_m7.0', 's4_m8.0', 's4_m9.0', 's4_m10.0', 's4_m11.0'],
  // i Giochi della Scuola (si aprono dopo l'attestato)
  s5: ['s5_i0.0', 's5_i1.0', 's5_i2.0', 's5_i3.0', 's5_i4.0', 's5_sc.0'],
  s6: ['s6_sara.0', 's6_luca.0', 's6_anna.0', 's6_pietro.0', 's6_omar.0', 's6_giulia.0', 's6_tommy.0', 's6_lia.0', 's6_arbitro.0', 's6_terzo.0', 's6_gol.0']
};
// i livelli a squadre (qui il server assegna a ogni bambino una squadra, 0 = Girasoli 🌻, 1 = Arcobaleno 🌈)
export const SQUADRE_LIVELLI = ['s6'];

// ───────────────────────── il protocollo WebSocket, scritto a mano ─────────────────────────
function creaFrame(op, payload) {
  const len = payload.length; let testa;
  if (len < 126) testa = Buffer.from([0x80 | op, len]);
  else if (len < 65536) { testa = Buffer.alloc(4); testa[0] = 0x80 | op; testa[1] = 126; testa.writeUInt16BE(len, 2); }
  else { testa = Buffer.alloc(10); testa[0] = 0x80 | op; testa[1] = 127; testa.writeBigUInt64BE(BigInt(len), 2); }
  return Buffer.concat([testa, payload]);
}
const frameTesto = (str) => creaFrame(0x1, Buffer.from(str, 'utf8'));
const decodifica = new TextDecoder('utf-8', { fatal: true });

class Conn {
  constructor(socket, ip, srv) {
    this.socket = socket; this.ip = ip; this.srv = srv; this.aperto = true; this.buf = Buffer.alloc(0);
    this.frammenti = null; this.lungFr = 0; this.vivo = true;
    this.nata = ora();    // da quando è collegata
    this.g = null;        // il giocatore (se è dentro una piazza)
    this.nomiNo = 0;      // quanti nomi non accettati ha provato questa connessione (oltre un limite viene salutata)
    this.gettoni = srv.O.rateMsgAlSec * 2; this.tGettoni = ora(); this.eccessi = 0;
    socket.setNoDelay(true); socket.setTimeout(0);
    socket.on('data', (d) => this.ricevi(d));
    socket.on('error', () => { /* connessione caduta: la gestisce 'close' */ });
    socket.on('close', () => this.chiusa());
  }
  scrivi(buf, facoltativo) {
    if (!this.aperto || this.socket.destroyed) return;
    const arretrati = this.socket.writableLength;
    if (arretrati > 4 * 1024 * 1024) { this.socket.destroy(); return; }          // non riesce a stare dietro: si butta giù
    if (facoltativo && arretrati > 256 * 1024) return;                           // le posizioni si possono perdere, le frasi no
    try { this.socket.write(buf); } catch (e) { /* già chiusa */ }
  }
  invia(obj, facoltativo) { this.scrivi(frameTesto(JSON.stringify(obj)), facoltativo); }
  chiudi(codice = 1000, motivo = '') {
    if (!this.aperto) return; this.aperto = false;
    try {
      const m = Buffer.from(String(motivo).slice(0, 100), 'utf8'), p = Buffer.alloc(2 + m.length); p.writeUInt16BE(codice, 0); m.copy(p, 2);
      this.socket.write(creaFrame(0x8, p)); this.socket.end();
    } catch (e) { /* già chiusa */ }
    const t = setTimeout(() => { try { this.socket.destroy(); } catch (e) { /* niente */ } }, 1500); t.unref();
  }
  ping() { if (this.aperto) { try { this.socket.write(creaFrame(0x9, Buffer.alloc(0))); } catch (e) { /* niente */ } } }
  ricevi(dati) {
    if (!this.aperto) return;
    this.vivo = true;
    this.buf = this.buf.length ? Buffer.concat([this.buf, dati]) : dati;
    while (this.aperto && this.buf.length >= 2) {
      const b0 = this.buf[0], b1 = this.buf[1], fin = !!(b0 & 0x80), op = b0 & 0x0f, mascherato = !!(b1 & 0x80);
      if (b0 & 0x70) { this.chiudi(1002, 'rsv'); return; }
      if (!mascherato) { this.chiudi(1002, 'maschera'); return; }                       // i browser mascherano sempre: se non lo fa, non è un browser
      let len = b1 & 0x7f, off = 2;
      if (len === 126) { if (this.buf.length < 4) return; len = this.buf.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (this.buf.length < 10) return; const alto = this.buf.readUInt32BE(2); if (alto !== 0) { this.chiudi(1009, 'troppo grande'); return; } len = this.buf.readUInt32BE(6); off = 10; }
      if (op >= 8 && (len > 125 || !fin)) { this.chiudi(1002, 'controllo non valido'); return; }
      if (len > this.srv.O.maxMsg) { this.chiudi(1009, 'troppo grande'); return; }
      if (this.buf.length < off + 4 + len) return;
      const chiave = this.buf.subarray(off, off + 4), dati2 = Buffer.allocUnsafe(len);
      for (let i = 0; i < len; i++) dati2[i] = this.buf[off + 4 + i] ^ chiave[i & 3];
      this.buf = this.buf.subarray(off + 4 + len);
      this.frame(fin, op, dati2);
    }
  }
  prendiGettone() {          // «gettoni»: ogni connessione può mandare un certo numero di messaggi al secondo, il resto si ignora
    const t = ora(); this.gettoni = Math.min(this.srv.O.rateMsgAlSec * 2, this.gettoni + (t - this.tGettoni) / 1000 * this.srv.O.rateMsgAlSec); this.tGettoni = t;
    if (this.gettoni < 1) { if (++this.eccessi > 300) this.chiudi(1008, 'troppi messaggi'); return false; }
    this.gettoni -= 1; return true;
  }
  frame(fin, op, dati) {
    if (op === 0x8) { this.chiudi(1000, ''); return; }
    if (op === 0x9) { if (this.prendiGettone()) this.scrivi(creaFrame(0xA, dati)); return; }
    if (op === 0xA) { this.vivo = true; return; }
    if (op === 0x2) { this.chiudi(1003, 'solo testo'); return; }
    if (op !== 0x0 && op !== 0x1) { this.chiudi(1002, 'opcode'); return; }
    if (op === 0x1) { if (this.frammenti) { this.chiudi(1002, 'frammento'); return; } this.frammenti = []; this.lungFr = 0; }
    else if (!this.frammenti) { this.chiudi(1002, 'frammento'); return; }
    this.lungFr += dati.length; if (this.lungFr > this.srv.O.maxMsg) { this.chiudi(1009, 'troppo grande'); return; }
    this.frammenti.push(dati);
    if (!fin) return;
    const tutto = Buffer.concat(this.frammenti); this.frammenti = null; this.lungFr = 0;
    let testo; try { testo = decodifica.decode(tutto); } catch (e) { this.chiudi(1007, 'testo non valido'); return; }
    this.messaggio(testo);
  }
  messaggio(testo) {
    if (!this.prendiGettone()) return;
    let m; try { m = JSON.parse(testo); } catch (e) { this.invia({ t: 'errore', c: 'formato' }); return; }
    if (!m || typeof m !== 'object' || Array.isArray(m) || typeof m.t !== 'string' || m.t.length > 16) { this.invia({ t: 'errore', c: 'formato' }); return; }
    try { this.srv.gestisci(this, m); } catch (e) { this.srv.log('errore interno: ' + (e && e.stack || e)); this.invia({ t: 'errore', c: 'interno' }); }
  }
  chiusa() { this.aperto = false; this.srv.connChiusa(this); }
}

// ───────────────────────── regole della chat libera e dei livelli insieme ─────────────────────────
const SOGLIA_COLPI = 3;                            // a 3 «colpi» (messaggi fermati, ognuno pesa un po') scatta il silenzio automatico
const EV_AMMESSI = new Set(['bottone']);           // gli «eventi» che si possono mandare agli altri dentro un livello
const LIM_LIVELLO = { x: 60, zMin: -90, zMax: 60 };
const NOMI_LUOGHI = new Set(['piazza', ...Object.keys(LIVELLI)]);
const ID_TAPPA = /^[a-z0-9_.]{1,40}$/;

// ───────────────────────── il server ─────────────────────────
export function creaServer(opz = {}) {
  const O = Object.assign({
    maxPiazze: 60, maxConn: 1500, maxPerIp: 120, maxBambini: 16,
    graceBambino: 60_000, claimMs: 90_000, esclusioneMs: 10 * 60_000, vaiOgniMs: 400,
    // dopo 3 silenzi automatici, se il bambino continua (4° giro di parole fermate) viene mandato fuori dalla piazza e per «bandoMs» non può rientrare in nessuna piazza (0 = solo quella piazza)
    espelliDopoMuti: 3, bandoMs: 15 * 60_000,
    tickMs: 100, hbMs: 15_000, pingMs: 25_000, pausaRoundMs: 12_000, spazzaMs: 2_000, attesaSenzaStanza: 60_000,
    maxMsg: 2048, rateMsgAlSec: 40,
    // la chat libera: un messaggio ogni 1,5 s, al massimo 6 ogni 20 s, lo stesso messaggio non due volte in 15 s; i colpi contano per 3 minuti; silenzio di 1, poi 3, poi 10 minuti
    msgOgniMs: 1500, ripetiMs: 15_000, rafficaMax: 6, rafficaMs: 20_000, finestraColpi: 180_000, durateMuto: [60_000, 180_000, 600_000], fraseOgniMs: FRASE_OGNI_MS,
    finestraErrati: 10 * 60_000, maxRiprese: 300, maxEntrate: 200, finestraEntrate: 10 * 60_000, maxNomiNo: 30,
    quizSecMs: 20_000, quizPausaMs: 7_000, quizRiposoMs: 6_000,
    // il quiz a sorpresa: se in piazza ci sono almeno «quizSorpresaMin» bambini, ogni tanto (in media ogni «quizSorpresaMs»; 0 = mai) parte da solo, con un avviso «quizAvvisoMs» prima
    quizSorpresaMs: 5 * 60_000, quizSorpresaMin: 2, quizAvvisoMs: 5_000,
    // i rifiuti: dopo che la piazza è pulita ne compare una nuova ondata (in media dopo «rifPausaMs»; 0 = mai); chi tiene un rifiuto in mano più di «rifTenutoMs» lo vede tornare a terra; un'azione ogni «rifOgniMs» al massimo
    rifPausaMs: 2 * 60_000, rifTenutoMs: 90_000, rifOgniMs: 150,
    scritturaLibera: true, origini: [], fidatiProxy: false, log: false, paginaGioco: null
  }, opz);
  const piazze = new Map();            // id → piazza
  let prossimaPiazza = 1;
  const conns = new Set();
  const perIp = new Map();             // ip → quante connessioni
  const errRiprese = new Map(), entrate = new Map();    // ip → { n, t0 }
  const banditi = new Map();           // ip → fino a quando (ms) non può entrare in nessuna piazza: solo in memoria, scade da sola, mai scritta su disco
  const timers = [];
  const log = (s) => { if (O.log) console.log(new Date().toISOString().slice(11, 19) + ' ' + s); };       // MAI il testo dei messaggi

  const entro = (mappa, ip, max, durata) => {          // finestra di tempo: true se si può ancora
    const t = ora(), e = mappa.get(ip);
    if (!e || t - e.t0 > durata) { mappa.set(ip, { n: 1, t0: t }); return true; }
    e.n++; return e.n <= max;
  };
  const sporco = (mappa, ip, max, durata) => { const e = mappa.get(ip); return !!e && ora() - e.t0 <= durata && e.n >= max; };
  const nuovoToken = () => crypto.randomBytes(16).toString('hex');
  const mescolaN = (n) => { const a = Array.from({ length: n }, (_, i) => i); for (let i = n - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const erroreA = (conn, c) => conn && conn.invia({ t: 'errore', c });
  const aperta = (g) => !!(g.conn && g.conn.aperto);
  const mutoEff = (g) => g.muto.auto > ora();
  // quello che gli altri vedono di un bambino: il numero, il nome (se l'ha scritto), se è bambino o bambina, il nome a sorpresa (animale + colore: il colore è anche quello della maglia) e dov'è
  const pubblico = (g) => { const o = { id: g.id, sx: g.sx, an: g.an, col: g.col, x: g.x, z: g.z, r: g.r }; if (g.nm) o.nm = g.nm; const sq = g.luogo && g.luogo.sq ? g.luogo.sq.get(g.id) : undefined; if (sq === 0 || sq === 1) o.sq = sq; return o; };

  // ── le piazze, i luoghi, le istanze dei livelli ──
  // Un «luogo» è la piazza oppure una copia di un livello (istanza). Chi sta nello stesso luogo si vede, si sente e condivide le tappe.
  const nuovoLuogo = (pz, dove, gen) => ({ pz, dove, gen, membri: new Set(), inst: false });
  function creaPiazza() {
    let n = 1; const usati = new Set([...piazze.values()].map((p) => p.n)); while (usati.has(n)) n++;
    const pz = { id: prossimaPiazza++, n, giocatori: new Map(), prossimoId: 1, genN: 0, istanze: new Map(), esclusi: new Map(), presSporca: false, creata: ora(),
      cuori: { round: 0, lista: [], presi: new Set(), vinto: false, timer: null }, bigl: [], foglie: 0, biglN: 0,
      quiz: { n: 0, attivo: false, aperta: false, k: -1, dom: [], usate: new Set(), giusta: -1, sp: '', risp: new Map(), msgQi: null, fine: 0, punti: 0, vuote: 0, timer: null, ultimo: 0, prossimo: 0, avvisando: false, timerAvviso: null },
      rif: { onda: 0, prossimoId: 1, lista: new Map(), presi: new Map(), tot: 0, fatti: 0, pulita: false, timer: null } };
    pz.piazza = nuovoLuogo(pz, 'piazza', 0);
    piazze.set(pz.id, pz); nuovoRound(pz); rifiutiNuovi(pz, false);
    log('piazza ' + pz.n + ' aperta');
    return pz;
  }
  function chiudiPiazza(pz) {
    if (!piazze.delete(pz.id)) return;
    clearTimeout(pz.cuori.timer); clearTimeout(pz.quiz.timer); clearTimeout(pz.quiz.timerAvviso); clearTimeout(pz.rif.timer);
    for (const g of pz.giocatori.values()) { clearTimeout(g.timerOffline); clearTimeout(g.timerMuto); if (g.conn) g.conn.g = null; }
    pz.giocatori.clear(); pz.istanze.clear();
    log('piazza ' + pz.n + ' chiusa');
  }
  function nuovaIstanza(pz, dove) {
    const l = nuovoLuogo(pz, dove, ++pz.genN); l.inst = true;
    l.tutte = new Set(LIVELLI[dove]); l.fatti = new Set(); l.claims = new Map(); l.finito = false; l.sgSporchi = new Set();
    if (SQUADRE_LIVELLI.includes(dove)) { l.sq = new Map(); l.punti = [0, 0]; }          // livello a squadre: chi sta in quale squadra, e i gesti gentili di ognuna
    pz.istanze.set(dove + '#' + l.gen, l); return l;
  }
  function istanzaPer(pz, dove) {                      // l'ultima copia non ancora finita, altrimenti una nuova
    let migliore = null;
    for (const l of pz.istanze.values()) if (l.dove === dove && !l.finito && (!migliore || l.gen > migliore.gen)) migliore = l;
    return migliore || nuovaIstanza(pz, dove);
  }
  const inviaA = (gs, obj, facoltativo, tranne) => { const f = frameTesto(JSON.stringify(obj)); for (const g of gs) if (g !== tranne && g.conn && g.conn.aperto) g.conn.scrivi(f, facoltativo); };
  const aLuogo = (l, obj, facoltativo, tranne) => inviaA(l.membri, obj, facoltativo, tranne);
  const aTutti = (pz, obj, facoltativo, tranne) => inviaA(pz.giocatori.values(), obj, facoltativo, tranne);
  const bambini = (pz) => pz.giocatori.size;
  const conteggi = (pz) => { const n = {}; for (const g of pz.giocatori.values()) if (g.luogo) n[g.luogo.dove] = (n[g.luogo.dove] || 0) + 1; return n; };

  function descriviLuogo(pz, g) {
    const l = g.luogo, o = { dove: l.dove, gen: l.gen, giocatori: [...l.membri].filter(aperta).map(pubblico) };
    if (l.inst) { o.fatti = [...l.fatti]; o.claims = [...l.claims].map(([id, c]) => ({ id, da: c.da })); o.finito = l.finito; if (l.sq) o.punti = l.punti.slice(); }
    else { o.cuori = { round: pz.cuori.round, lista: pz.cuori.lista, presi: [...pz.cuori.presi] }; o.bacheca = { lista: pz.bigl.map((b) => [b.k, b.id, b.da]), foglie: pz.foglie }; o.rif = rifSnap(pz); }
    return o;
  }
  function istantanea(pz, g) {
    return { pz: pz.id, n: pz.n, max: O.maxBambini, scrittura: !!O.scritturaLibera, pres: conteggi(pz), luogo: descriviLuogo(pz, g) };
  }

  // ── i cuori della piazza (attività insieme) ──
  function nuovoRound(pz) {
    clearTimeout(pz.cuori.timer);
    const scelti = mescolaN(SPOT_CUORI.length).slice(0, N_CUORI);
    pz.cuori = { round: (pz.cuori.round || 0) + 1, lista: scelti.map((k, i) => [i, SPOT_CUORI[k][0], SPOT_CUORI[k][1]]), presi: new Set(), vinto: false, timer: null };
    aLuogo(pz.piazza, { t: 'cuori', round: pz.cuori.round, lista: pz.cuori.lista, presi: [] });
  }
  // ── la bacheca dei bigliettini e le foglie dell'Albero della Gentilezza (attività insieme) ──
  const N_BIGL = 10, MAX_BIGL = 24, MAX_FOGLIE = 60;
  function biglietto(g, m) {          // un bigliettino gentile = una frase pronta scelta da un elenco (mai testo libero); ogni bigliettino fa spuntare una foglia
    const pz = g.pz; if (g.luogo !== pz.piazza) return;
    if (!Number.isInteger(m.id) || m.id < 0 || m.id >= N_BIGL) return;
    const t = ora(); if (t - (g.ultimoBigl || 0) < 4000) return; g.ultimoBigl = t;
    const b = { k: ++pz.biglN, id: m.id, da: g.id };
    pz.bigl.push(b); if (pz.bigl.length > MAX_BIGL) pz.bigl.shift();
    pz.foglie = Math.min(MAX_FOGLIE, pz.foglie + 1);
    aLuogo(pz.piazza, { t: 'b', k: b.k, id: b.id, da: b.da, foglie: pz.foglie });
  }
  // ── il quiz della gentilezza: la stessa domanda a tutti i bambini della piazza (la risposta giusta resta qui finché la domanda non si chiude) ──
  function quizAvvia(g) {
    const pz = g.pz, z = pz.quiz; if (g.luogo !== pz.piazza) return;
    const t = ora(); if (t - (g.ultimoQuiz || 0) < 400) return; g.ultimoQuiz = t;          // (un doppio tocco non conta due volte)
    if (z.avvisando) return;          // sta per partire un quiz a sorpresa: chi lo chiede riceve la prima domanda insieme agli altri
    if (z.attivo) { if (z.aperta && z.msgQi && aperta(g)) g.conn.invia(Object.assign({}, z.msgQi, { sec: Math.max(1, Math.ceil((z.fine - t) / 1000)) })); return; }      // un quiz è già in corso: chi lo chiede si unisce alla domanda aperta
    if (t - z.ultimo < O.quizRiposoMs) { if (aperta(g)) g.conn.invia({ t: 'qn', sec: Math.max(1, Math.ceil((O.quizRiposoMs - (t - z.ultimo)) / 1000)) }); return; }       // è appena finito un quiz: si aspetta un momento
    quizNuova(pz);
  }
  function quizNuova(pz) {          // prepara 5 domande nuove e manda la prima (chiamata da chi tocca il palco, oppure dal quiz a sorpresa)
    const z = pz.quiz; clearTimeout(z.timerAvviso); z.timerAvviso = null; z.avvisando = false;
    if (z.attivo || piazze.get(pz.id) !== pz) return;
    let sc = mescolaN(QUIZ.length).filter((i) => !z.usate.has(i));
    if (sc.length < QUIZ_N) { z.usate.clear(); sc = mescolaN(QUIZ.length); }          // le domande già fatte non tornano subito
    z.n++; z.attivo = true; z.aperta = false; z.k = -1; z.dom = sc.slice(0, QUIZ_N); z.punti = 0; z.vuote = 0;
    quizProssima(pz);
  }
  // Il quiz a sorpresa: se in piazza ci sono abbastanza bambini, ogni tanto parte da solo. Prima arriva un avviso («qs»: tra pochi secondi…), poi la prima domanda.
  const quizTraQuanto = () => Math.round(O.quizSorpresaMs * (0.7 + crypto.randomInt(0, 601) / 1000));          // l'attesa varia un po' (da 70% a 130%), così non è mai puntuale come un orologio
  function quizSorpresa(pz, t) {
    const z = pz.quiz; if (!(O.quizSorpresaMs > 0) || z.attivo || z.avvisando) return;
    const qui = [...pz.piazza.membri].filter(aperta).length;
    if (qui < O.quizSorpresaMin) { z.prossimo = 0; return; }          // da soli (o in pochi) non parte; il conto riparte quando ci sono abbastanza bambini
    if (!z.prossimo) { z.prossimo = t + quizTraQuanto(); return; }
    if (t < z.prossimo || t - z.ultimo < O.quizRiposoMs) return;
    z.avvisando = true; z.prossimo = 0;
    aLuogo(pz.piazza, { t: 'qs', sec: Math.max(1, Math.round(O.quizAvvisoMs / 1000)) });
    z.timerAvviso = setTimeout(() => {
      z.timerAvviso = null; z.avvisando = false;
      if (piazze.get(pz.id) !== pz || z.attivo) return;
      if ([...pz.piazza.membri].filter(aperta).length < O.quizSorpresaMin) return;          // nel frattempo sono andati via quasi tutti: non parte
      quizNuova(pz);
    }, O.quizAvvisoMs);
  }
  function quizProssima(pz) {
    const z = pz.quiz; clearTimeout(z.timer); if (piazze.get(pz.id) !== pz) return;
    z.k++;
    if (z.k >= z.dom.length) return quizFine(pz, false);
    const d = QUIZ[z.dom[z.k]], ord = mescolaN(d.o.length);
    z.giusta = ord.indexOf(d.g); z.sp = d.sp; z.risp = new Map(); z.aperta = true; z.fine = ora() + O.quizSecMs;
    z.msgQi = { t: 'qi', n: z.n, k: z.k, K: z.dom.length, q: d.q, o: ord.map((i) => d.o[i]), sec: Math.max(1, Math.round(O.quizSecMs / 1000)) };      // (senza la risposta giusta)
    aLuogo(pz.piazza, z.msgQi);
    z.timer = setTimeout(() => quizChiudi(pz), O.quizSecMs);
  }
  function quizRisposta(g, m) {
    const pz = g.pz, z = pz.quiz; if (g.luogo !== pz.piazza || !z.attivo || !z.aperta) return;
    if (m.n !== z.n || m.k !== z.k || !Number.isInteger(m.s) || m.s < 0 || m.s >= z.msgQi.o.length || z.risp.has(g.id)) return;       // una sola risposta a testa
    z.risp.set(g.id, m.s);
    const tot = Math.max(z.risp.size, [...pz.piazza.membri].filter(aperta).length);
    aLuogo(pz.piazza, { t: 'qp', n: z.n, k: z.k, r: z.risp.size, tot });
    if (z.risp.size >= tot) { clearTimeout(z.timer); z.timer = setTimeout(() => quizChiudi(pz), 1200); }          // hanno risposto tutti: si va avanti
  }
  function quizChiudi(pz) {
    const z = pz.quiz; clearTimeout(z.timer); if (!z.attivo || !z.aperta) return; z.aperta = false;
    const per = z.msgQi.o.map(() => 0); let ok = 0;
    for (const s of z.risp.values()) { per[s]++; if (s === z.giusta) ok++; }
    const tot = z.risp.size, punto = tot > 0 && ok * 2 >= tot;          // un punto di squadra se almeno metà di chi ha risposto ha indovinato
    if (punto) z.punti++;
    z.vuote = tot === 0 ? z.vuote + 1 : 0;
    aLuogo(pz.piazza, { t: 'qf', n: z.n, k: z.k, g: z.giusta, sp: z.sp, ok, tot, per, punto, punti: z.punti });
    const stop = z.vuote >= 2, ultima = z.k + 1 >= z.dom.length;          // se per due domande non risponde nessuno, il quiz si ferma da solo
    z.timer = setTimeout(() => { if (stop || ultima) quizFine(pz, stop); else quizProssima(pz); }, O.quizPausaMs);
  }
  function quizFine(pz, interrotto) {
    const z = pz.quiz; clearTimeout(z.timer);
    const premio = !interrotto && z.punti >= QUIZ_SOGLIA;
    aLuogo(pz.piazza, { t: 'qx', n: z.n, punti: z.punti, K: z.dom.length, soglia: QUIZ_SOGLIA, premio, stop: !!interrotto });
    for (const i of z.dom) z.usate.add(i);
    z.attivo = false; z.aperta = false; z.msgQi = null; z.ultimo = ora();
    z.prossimo = O.quizSorpresaMs > 0 ? z.ultimo + quizTraQuanto() * (interrotto ? 2 : 1) : 0;          // il prossimo a sorpresa: se nessuno rispondeva si aspetta il doppio
  }
  function cuore(g, m) {
    const pz = g.pz, c = pz.cuori; if (g.luogo !== pz.piazza) return;
    if (c.vinto || !Number.isInteger(m.id) || m.id < 0 || m.id >= c.lista.length || c.presi.has(m.id)) return;
    const [, hx, hz] = c.lista[m.id]; if (Math.hypot(g.x - hx, g.z - hz) > RAGGIO_CUORE) return;
    c.presi.add(m.id);
    aLuogo(pz.piazza, { t: 'cuore', id: m.id, da: g.id, presi: c.presi.size, tot: c.lista.length });
    if (c.presi.size >= c.lista.length) { c.vinto = true; aLuogo(pz.piazza, { t: 'vinto', round: c.round }); c.timer = setTimeout(() => { if (piazze.get(pz.id) === pz) nuovoRound(pz); }, O.pausaRoundMs); c.timer.unref(); }
  }

  // ── i rifiuti sparsi per la piazza e i cestini della raccolta differenziata (attività insieme) ──
  // I rifiuti compaiono a «ondate» di N_RIFIUTI. Ogni bambino ne prende uno alla volta e lo porta nel cestino del colore giusto (se sbaglia, lo sa solo lui e il rifiuto resta in mano).
  // Quando sono tutti nei cestini giusti la piazza è pulita (festa per tutti); dopo un po' ne compare una nuova ondata.
  const rifTraQuanto = () => Math.round(O.rifPausaMs * (0.8 + crypto.randomInt(0, 401) / 1000));          // l'attesa varia un po' (da 80% a 120%)
  const rifLista = (pz) => [...pz.rif.lista.values()].map((o) => [o.id, o.k, o.x, o.z]);
  const rifSnap = (pz) => ({ onda: pz.rif.onda, tot: pz.rif.tot, fatti: pz.rif.fatti, lista: rifLista(pz), presi: [...pz.rif.presi].map(([gid, p]) => [p.it.id, p.it.k, gid]) });
  function rifiutiNuovi(pz, annuncia) {
    const r = pz.rif; clearTimeout(r.timer); r.timer = null;
    const posti = mescolaN(SPOT_RIFIUTI.length).slice(0, N_RIFIUTI);
    const tipi = mescolaN(RIFIUTI.length * 2).map((i) => i % RIFIUTI.length);          // ogni tipo al massimo due volte (così ci sono sempre almeno tre colori di cestino da usare)
    r.onda++; r.lista = new Map(); r.presi = new Map(); r.tot = posti.length; r.fatti = 0; r.pulita = false;
    posti.forEach((k, i) => { const id = r.prossimoId++; r.lista.set(id, { id, k: tipi[i], x: SPOT_RIFIUTI[k][0], z: SPOT_RIFIUTI[k][1] }); });
    if (annuncia) aLuogo(pz.piazza, { t: 'rn', onda: r.onda, tot: r.tot, lista: rifLista(pz) });
  }
  function rifiutoRaccogli(g, m) {
    const pz = g.pz, r = pz.rif; if (g.luogo !== pz.piazza || !Number.isInteger(m.id) || r.presi.has(g.id)) return;
    const t = ora(); if (t - (g.ultimoRif || 0) < O.rifOgniMs) return; g.ultimoRif = t;
    const it = r.lista.get(m.id); if (!it || Math.hypot(g.x - it.x, g.z - it.z) > RAGGIO_RIF) return;          // già preso da un altro, o troppo lontano
    r.lista.delete(it.id); r.presi.set(g.id, { it, t });
    aLuogo(pz.piazza, { t: 'rp', id: it.id, k: it.k, da: g.id });
  }
  function rifiutoButta(g, m) {
    const pz = g.pz, r = pz.rif; if (g.luogo !== pz.piazza) return;
    const p = r.presi.get(g.id); if (!p || !Number.isInteger(m.b) || m.b < 0 || m.b >= BIDONI.length) return;
    const t = ora(); if (t - (g.ultimoRif || 0) < O.rifOgniMs) return; g.ultimoRif = t;
    const [bx, bz, col] = BIDONI[m.b]; if (Math.hypot(g.x - bx, g.z - bz) > RAGGIO_BID) return;
    const giusto = RIFIUTI[p.it.k][1];
    if (col !== giusto) { if (aperta(g)) g.conn.invia({ t: 're', id: p.it.id, b: m.b, g: giusto }); return; }          // cestino sbagliato: lo sa solo lui (con il colore giusto) e il rifiuto resta in mano
    r.presi.delete(g.id); r.fatti++;
    aLuogo(pz.piazza, { t: 'rd', id: p.it.id, k: p.it.k, da: g.id, b: m.b, fatti: r.fatti, tot: r.tot });
    if (r.fatti >= r.tot && !r.pulita) {          // piazza pulita!
      r.pulita = true; aLuogo(pz.piazza, { t: 'rf', onda: r.onda, tot: r.tot });
      if (O.rifPausaMs > 0) { r.timer = setTimeout(() => { if (piazze.get(pz.id) === pz) rifiutiNuovi(pz, true); }, rifTraQuanto()); r.timer.unref(); }
    }
  }
  function rifiutoMolla(g) { const pz = g.pz; if (g.luogo === pz.piazza) rifiutoRimetti(pz, g.id, 'mollato'); }
  function rifiutoRimetti(pz, gid, motivo) {          // il rifiuto che un bambino tiene in mano torna a terra, dov'era (se lo molla, se va via o se lo tiene troppo a lungo)
    const r = pz.rif, p = r.presi.get(gid); if (!p) return;
    r.presi.delete(gid); r.lista.set(p.it.id, p.it);
    aLuogo(pz.piazza, { t: 'rr', id: p.it.id, k: p.it.k, x: p.it.x, z: p.it.z, da: gid, c: motivo });
  }
  function rifiutiSpazza(pz, t) {          // chi se ne sta fermo con un rifiuto in mano per troppo tempo: il rifiuto torna a terra, così gli altri possono aiutare
    if (!(O.rifTenutoMs > 0)) return;
    for (const [gid, p] of [...pz.rif.presi]) if (t - p.t > O.rifTenutoMs) rifiutoRimetti(pz, gid, 'tempo');
  }

  // ── nomi e posti ──
  function scegliNome(pz) {            // il nome a sorpresa (e il colore della maglia): il colore è diverso da quello degli altri finché ce ne sono di liberi; la coppia animale+colore è sempre unica
    const usati = [...pz.giocatori.values()];
    const conta = COLORI.map((_, i) => usati.filter((g) => g.col === i).length), min = Math.min(...conta);
    const liberi = conta.map((n, i) => n === min ? i : -1).filter((i) => i >= 0), col = liberi[crypto.randomInt(liberi.length)];
    const animaliLiberi = ANIMALI.map((_, i) => i).filter((i) => !usati.some((g) => g.col === col && g.an === i)), an = animaliLiberi[crypto.randomInt(animaliLiberi.length)];
    return { an, col };
  }
  function nomeLibero(pz, nome) {      // se un altro bambino della piazza ha già questo nome, si aggiunge un numero: «Mario 2», «Mario 3»…
    const usati = new Set([...pz.giocatori.values()].filter((g) => g.nm).map((g) => chiaveNome(g.nm)));
    if (!usati.has(chiaveNome(nome))) return nome;
    for (let k = 2; k < 100; k++) if (!usati.has(chiaveNome(nome + ' ' + k))) return nome + ' ' + k;
    return nome + ' ' + crypto.randomInt(100, 1000);
  }
  const CASELLE = [];                  // dove nasce chi entra in piazza: la prima casella libera davanti all'ingresso, così nessuno nasce sopra un altro
  for (let riga = 0; riga < 5; riga++) {
    const z = arrot(PIAZZA.inizio[1] - riga * 1.3);
    for (const o of (riga % 2 ? [0.65, -0.65, 1.95, -1.95, 3.25, -3.25, 4.55, -4.55] : [0, 1.3, -1.3, 2.6, -2.6, 3.9, -3.9])) CASELLE.push([arrot(PIAZZA.inizio[0] + o), z]);
  }
  function posizioneInizio(pz) {
    const altri = [...pz.piazza.membri];
    for (const [x, z] of CASELLE) if (altri.every((a) => Math.hypot(a.x - x, a.z - z) >= 1.1)) return [x, z];
    return [PIAZZA.inizio[0], PIAZZA.inizio[1]];
  }
  function limitaPos(g, x, z, r) {
    if (!num(x) || !num(z)) return;
    if (g.luogo && g.luogo.inst) { g.x = arrot(limita(x, -LIM_LIVELLO.x, LIM_LIVELLO.x)); g.z = arrot(limita(z, LIM_LIVELLO.zMin, LIM_LIVELLO.zMax)); }
    else { g.x = arrot(limita(x, -PIAZZA.xMax, PIAZZA.xMax)); g.z = arrot(limita(z, PIAZZA.zMin, PIAZZA.zMax)); }
    if (num(r)) g.r = arrot(limita(r, -7, 7));
  }
  function nuovoGiocatore(pz, conn, an, col, nm, sx) {
    const [x0, z0] = posizioneInizio(pz);
    const g = { pz, id: pz.prossimoId++, an, col, nm, sx, x: x0, z: z0, r: Math.PI, luogo: null, ritorno: null, conn, ip: conn.ip, token: nuovoToken(),
      muto: { auto: 0 }, colpi: [], mutiAuto: 0, timerMuto: null, ritmo: [], ultimoMsg: 0, ultimoTesto: '', tUltimoTesto: 0, ultimaFrase: 0, ultimoVai: 0, ultimoEv: 0,
      timerOffline: null, sporco: false };
    pz.giocatori.set(g.id, g); conn.g = g; entraNelLuogo(g, pz.piazza); return g;
  }
  function scegliSquadra(l) {          // la squadra con meno bambini (a parità, a sorte): le due squadre restano pari o quasi
    const n = [0, 0]; for (const h of l.membri) { const s = l.sq.get(h.id); if (s === 0 || s === 1) n[s]++; }
    return n[0] === n[1] ? crypto.randomInt(2) : (n[0] < n[1] ? 0 : 1);
  }
  function entraNelLuogo(g, l) {
    g.luogo = l;
    if (l.sq && !l.sq.has(g.id)) l.sq.set(g.id, scegliSquadra(l));      // chi torna (rete caduta) ritrova la sua squadra
    l.membri.add(g); g.pz.presSporca = true;
  }
  function potaIstanza(pz, l) {        // una copia di livello vuota si butta via, a meno che qualcuno sia solo caduto di rete e possa ancora tornarci
    if (!l || !l.inst || l.membri.size) return;
    for (const x of pz.giocatori.values()) if (x.ritorno === l) return;
    pz.istanze.delete(l.dove + '#' + l.gen);
  }
  function lascia(g, motivo) {         // esce dal luogo dove si trova (lascia anche le «prenotazioni» delle tappe)
    const l = g.luogo; if (!l) return; const pz = g.pz;
    l.membri.delete(g); g.luogo = null;
    if (l === pz.piazza) rifiutoRimetti(pz, g.id, 'esce');          // il rifiuto che teneva in mano torna a terra
    if (l.inst) for (const [id, c] of [...l.claims]) if (c.da === g.id) { l.claims.delete(id); aLuogo(l, { t: 'fine', id, da: g.id }); }
    aLuogo(l, { t: 'uscito', id: g.id, c: motivo });
    potaIstanza(pz, l);
    pz.presSporca = true;
  }
  function rimuoviGiocatore(g, motivo) {
    const pz = g.pz; if (!pz.giocatori.has(g.id)) return;
    clearTimeout(g.timerOffline); clearTimeout(g.timerMuto);
    lascia(g, motivo || 'esce'); pz.giocatori.delete(g.id);
    if (g.ritorno) { const r = g.ritorno; g.ritorno = null; potaIstanza(pz, r); }
    if (g.conn) g.conn.g = null; g.conn = null;
    if (pz.giocatori.size === 0) chiudiPiazza(pz); else pz.presSporca = true;
  }
  function sgancia(g) {                // la connessione è caduta: si tiene il posto per un po', nel caso torni
    const c = g.conn; g.conn = null; if (c) c.g = null;
    g.ritorno = g.luogo; lascia(g, 'caduta');
    clearTimeout(g.timerOffline); g.timerOffline = setTimeout(() => rimuoviGiocatore(g, null), O.graceBambino); g.timerOffline.unref();
  }

  // ── entrare ──
  function scegliPiazzaBambino(ip) {   // le piazze più piene prima (così ci si incontra); si apre una nuova piazza solo se serve
    const t = ora();
    const candidate = [...piazze.values()].filter((pz) => bambini(pz) < O.maxBambini && !((pz.esclusi.get(ip) || 0) > t));
    candidate.sort((a, b) => bambini(b) - bambini(a) || a.n - b.n);
    if (candidate.length) return candidate[0];
    return piazze.size < O.maxPiazze ? creaPiazza() : null;
  }
  function entra(conn, m) {
    if (m.v !== VERSIONE) return erroreA(conn, 'versione');
    if (conn.g) return erroreA(conn, 'giaDentro');
    const bando = banditi.get(conn.ip);
    if (bando && bando > ora()) return conn.invia({ t: 'errore', c: 'pausa', min: Math.max(1, Math.ceil((bando - ora()) / 60_000)) });
    if (!entro(entrate, conn.ip, O.maxEntrate, O.finestraEntrate)) return erroreA(conn, 'troppiTentativi');
    // il nome è facoltativo: senza nome (o se il bambino lo preferisce) c'è il nome a sorpresa; se c'è, deve essere un nome vero e passare il controllo
    let nome = null;
    if (m.nm !== undefined && m.nm !== null && m.nm !== '') {
      const r = controllaNome(m.nm);
      if (!r.ok) { if (++conn.nomiNo > O.maxNomiNo) { conn.chiudi(1008, 'troppi nomi'); return; } return erroreA(conn, 'nome'); }       // (il nome sbagliato non viene mai rimandato indietro né scritto nel registro)
      nome = r.nome;
    }
    const sx = m.sx === 'm' || m.sx === 'f' ? m.sx : (crypto.randomInt(2) ? 'f' : 'm');
    const pz = scegliPiazzaBambino(conn.ip); if (!pz) return erroreA(conn, 'piena');
    const { an, col } = scegliNome(pz), g = nuovoGiocatore(pz, conn, an, col, nome ? nomeLibero(pz, nome) : null, sx);
    conn.invia({ t: 'dentro', tu: g.id, token: g.token, pz: pz.id, stanza: istantanea(pz, g) });
    aLuogo(pz.piazza, { t: 'entrato', g: pubblico(g) }, false, g);
  }
  function riprendi(conn, m) {
    if (m.v !== VERSIONE) return erroreA(conn, 'versione');
    if (conn.g) return erroreA(conn, 'giaDentro');
    if (sporco(errRiprese, conn.ip, O.maxRiprese, O.finestraErrati)) return erroreA(conn, 'troppiTentativi');
    const pz = Number.isInteger(m.pz) ? piazze.get(m.pz) : null;
    const g = pz && typeof m.token === 'string' && m.token.length === 32 ? [...pz.giocatori.values()].find((x) => { const a = Buffer.from(x.token), b = Buffer.from(m.token); return a.length === b.length && crypto.timingSafeEqual(a, b); }) : null;
    if (!g) { entro(errRiprese, conn.ip, O.maxRiprese, O.finestraErrati); return erroreA(conn, 'nonTrovata'); }
    let prima = g.ritorno;
    if (g.conn && g.conn.aperto) { prima = g.luogo; g.ritorno = prima; const vecchia = g.conn; g.conn = null; vecchia.g = null; lascia(g, 'caduta'); vecchia.chiudi(1000, 'sostituita'); }
    g.ritorno = null;
    clearTimeout(g.timerOffline); g.conn = conn; conn.g = g; g.ip = conn.ip;
    const stessaCopia = !!(prima && prima.inst && pz.istanze.get(prima.dove + '#' + prima.gen) === prima && !prima.finito);
    entraNelLuogo(g, stessaCopia ? prima : pz.piazza);
    if (!stessaCopia) potaIstanza(pz, prima);
    if (!stessaCopia) { const [x, z] = posizioneInizio(pz); g.x = x; g.z = z; }
    conn.invia({ t: 'ripreso', tu: g.id, token: g.token, pz: pz.id, muto: mutoEff(g), stanza: istantanea(pz, g) });
    aLuogo(g.luogo, { t: 'entrato', g: pubblico(g) }, false, g);
  }

  // ── muoversi e cambiare luogo ──
  function posizione(g, m) { limitaPos(g, m.x, m.z, m.r); g.sporco = true; }
  function vai(g, m) {
    const pz = g.pz, dove = m.dove;
    if (typeof dove !== 'string' || !NOMI_LUOGHI.has(dove)) return erroreA(g.conn, 'luogo');
    const t = ora(); if (t - g.ultimoVai < O.vaiOgniMs) return; g.ultimoVai = t;
    const attuale = g.luogo, nuovo = dove === 'piazza' ? pz.piazza : (attuale && attuale.dove === dove && !attuale.finito ? attuale : istanzaPer(pz, dove));
    if (attuale === nuovo) { g.conn.invia(Object.assign({ t: 'dove' }, descriviLuogo(pz, g))); return; }
    lascia(g, 'va'); entraNelLuogo(g, nuovo);
    if (num(m.x) && num(m.z)) limitaPos(g, m.x, m.z, m.r); else if (!nuovo.inst) { const [x, z] = posizioneInizio(pz); g.x = x; g.z = z; } else { g.x = 0; g.z = 0; }
    g.sporco = false;
    g.conn.invia(Object.assign({ t: 'dove' }, descriviLuogo(pz, g)));
    aLuogo(nuovo, { t: 'entrato', g: pubblico(g) }, false, g);
  }

  // ── frasi pronte e scrittura libera ──
  function frase(g, m) {              // le frasi pronte si possono dire sempre (anche durante un silenzio), ma non troppo spesso
    const def = typeof m.id === 'string' ? FRASE_PER_ID.get(m.id) : null; if (!def) return;
    const t = ora(); if (t - g.ultimaFrase < O.fraseOgniMs) return; g.ultimaFrase = t;
    aLuogo(g.luogo, { t: 'f', da: g.id, id: def.id });
  }
  function colpo(pz, g, c) {           // un messaggio fermato pesa un po': a 3 «colpi» in 3 minuti, silenzio automatico (sempre più lungo)
    const w = PESO_COLPO[c] || 0; if (!w) return;
    const t = ora(); g.colpi = g.colpi.filter((x) => t - x.t < O.finestraColpi); g.colpi.push({ t, w });
    if (g.colpi.reduce((a, x) => a + x.w, 0) < SOGLIA_COLPI - 1e-9) return;
    if (O.espelliDopoMuti > 0 && g.mutiAuto >= O.espelliDopoMuti) { log('piazza ' + pz.n + ': un bambino è stato mandato fuori dal controllo automatico'); mandaFuori(pz, g); return; }      // ha già avuto i suoi silenzi e continua
    const dur = O.durateMuto[Math.min(g.mutiAuto++, O.durateMuto.length - 1)]; g.colpi = []; g.muto.auto = t + dur;
    clearTimeout(g.timerMuto);
    g.timerMuto = setTimeout(() => { g.muto.auto = 0; if (aperta(g)) g.conn.invia({ t: 'muto', id: g.id, on: false, auto: true }); }, dur); g.timerMuto.unref();
    if (aperta(g)) g.conn.invia({ t: 'muto', id: g.id, on: true, auto: true, sec: Math.round(dur / 1000) });
  }
  function mandaFuori(pz, b) {         // il controllo automatico manda fuori un bambino che continua: per 10 minuti non rientra in quella piazza e, di solito, per «bandoMs» in nessuna
    const t = ora(), c = b.conn;
    if (c) { c.invia({ t: 'cacciato', min: Math.max(1, Math.ceil((O.bandoMs > 0 ? O.bandoMs : O.esclusioneMs) / 60_000)) }); c.g = null; c.chiudi(1000, 'fuori'); }
    b.conn = null; pz.esclusi.set(b.ip, t + O.esclusioneMs);
    if (O.bandoMs > 0) banditi.set(b.ip, t + O.bandoMs);
    rimuoviGiocatore(b, 'cacciato');
  }
  function testoLibero(g, m) {
    const pz = g.pz, c = g.conn, t = ora();
    if (typeof m.testo !== 'string') return;
    if (!O.scritturaLibera) return c.invia({ t: 'mx', c: 'spenta' });
    if (g.muto.auto > t) return c.invia({ t: 'mx', c: 'muto', auto: true, sec: Math.ceil((g.muto.auto - t) / 1000) });
    g.ritmo = g.ritmo.filter((x) => t - x < O.rafficaMs);
    if (t - g.ultimoMsg < O.msgOgniMs || g.ritmo.length >= O.rafficaMax) return c.invia({ t: 'mx', c: 'veloce' });
    g.ultimoMsg = t; g.ritmo.push(t);          // anche i messaggi fermati contano per il ritmo
    const p = pulisci(m.testo);
    if (!p.ok) return c.invia({ t: 'mx', c: p.c });
    const chiave = p.testo.toLowerCase();
    if (chiave === g.ultimoTesto && t - g.tUltimoTesto < O.ripetiMs) return c.invia({ t: 'mx', c: 'ripeti' });
    const v = valuta(p.testo);
    if (!v.ok) {
      c.invia({ t: 'mx', c: v.c });
      if (v.g >= 2) log('piazza ' + pz.n + ': un messaggio di aiuto (gravità 2) è stato fermato');          // mai il testo
      colpo(pz, g, v.c);                  // per ultimo: può mandare fuori il bambino
      return;
    }
    g.ultimoTesto = chiave; g.tUltimoTesto = t;
    aLuogo(g.luogo, { t: 'm', da: g.id, testo: p.testo });
  }

  // ── i livelli insieme ──
  function istanzaDi(g, m) { const l = g.luogo; if (!l || !l.inst || typeof m.id !== 'string' || !ID_TAPPA.test(m.id) || !l.tutte.has(m.id)) return null; return l; }
  function fatto(g, m) {               // una tappa completata da uno vale per tutti
    const l = istanzaDi(g, m); if (!l || l.fatti.has(m.id)) return;
    l.fatti.add(m.id); l.claims.delete(m.id);
    aLuogo(l, { t: 'fatto', id: m.id, da: g.id }, false, g);
    if (l.sq) { const sq = l.sq.get(g.id); if (sq === 0 || sq === 1) { l.punti[sq]++; aLuogo(l, { t: 'punti', p: l.punti.slice() }); } }      // ogni gesto gentile vale 1 per la squadra di chi lo fa
    if (l.fatti.size >= l.tutte.size && !l.finito) { l.finito = true; aLuogo(l, { t: 'lvFine' }); }
  }
  function ini(g, m) {                 // «prenoto» una tappa: se la sta già facendo un altro, gli altri aspettano
    const l = istanzaDi(g, m); if (!l) return;
    if (l.fatti.has(m.id)) return g.conn.invia({ t: 'negato', id: m.id, da: 0, c: 'fatto' });
    const t = ora(), c = l.claims.get(m.id);
    if (c && c.da === g.id) { c.t = t; g.conn.invia({ t: 'ini', id: m.id, da: g.id }); return; }       // rinnovo: la prenotazione vale ancora
    if (c && t - c.t < O.claimMs && c.g.luogo === l) return g.conn.invia({ t: 'negato', id: m.id, da: c.da });
    l.claims.set(m.id, { da: g.id, g, t });
    aLuogo(l, { t: 'ini', id: m.id, da: g.id });
  }
  function fine(g, m) {
    const l = istanzaDi(g, m); if (!l) return; const c = l.claims.get(m.id);
    if (!c || c.da !== g.id) return;
    l.claims.delete(m.id); aLuogo(l, { t: 'fine', id: m.id, da: g.id });
  }
  function sgPos(g, m) {               // chi sta guidando un personaggio che «segue» manda dove si trova: gli altri lo vedono muoversi
    const l = istanzaDi(g, m); if (!l || !num(m.x) || !num(m.z)) return;
    const c = l.claims.get(m.id); if (!c || c.da !== g.id) return;
    c.x = arrot(limita(m.x, -LIM_LIVELLO.x, LIM_LIVELLO.x)); c.z = arrot(limita(m.z, LIM_LIVELLO.zMin, LIM_LIVELLO.zMax)); c.r = num(m.r) ? arrot(limita(m.r, -7, 7)) : 0; c.t = ora();
    l.sgSporchi.add(m.id);
  }
  function evento(g, m) {
    const l = g.luogo; if (!l || !l.inst || typeof m.k !== 'string' || !EV_AMMESSI.has(m.k)) return;
    const t = ora(); if (t - g.ultimoEv < 400) return; g.ultimoEv = t;
    aLuogo(l, { t: 'ev', k: m.k, da: g.id }, false, g);
  }

  function gestisci(conn, m) {
    switch (m.t) {
      case 'ping': conn.invia({ t: 'pong' }); return;
      case 'entra': return entra(conn, m);
      case 'riprendi': return riprendi(conn, m);
      case 'esci': { const g = conn.g; if (g && piazze.get(g.pz.id) === g.pz) rimuoviGiocatore(g, 'esce'); conn.chiudi(1000, 'ciao'); return; }
    }
    const g = conn.g; if (!g) return erroreA(conn, 'nonAutorizzato');
    const pz = g.pz; if (!pz || piazze.get(pz.id) !== pz || !g.luogo) return;
    switch (m.t) {
      case 'p': return posizione(g, m);
      case 'vai': return vai(g, m);
      case 'f': return frase(g, m);
      case 'm': return testoLibero(g, m);
      case 'c': return cuore(g, m);
      case 'b': return biglietto(g, m);
      case 'ra': return rifiutoRaccogli(g, m);
      case 'rb': return rifiutoButta(g, m);
      case 'rl': return rifiutoMolla(g);
      case 'qa': return quizAvvia(g);
      case 'qr': return quizRisposta(g, m);
      case 'fatto': return fatto(g, m);
      case 'ini': return ini(g, m);
      case 'fine': return fine(g, m);
      case 'sg': return sgPos(g, m);
      case 'ev': return evento(g, m);
    }
  }
  function connChiusa(conn) {
    conns.delete(conn); const n = (perIp.get(conn.ip) || 1) - 1; if (n <= 0) perIp.delete(conn.ip); else perIp.set(conn.ip, n);
    if (conn.g) { const g = conn.g; conn.g = null; if (piazze.get(g.pz.id) === g.pz && g.conn === conn) sgancia(g); }
  }

  // ── il giro del server: posizioni, battito, pulizia ──
  timers.push(setInterval(() => {
    for (const pz of piazze.values()) {
      const gruppi = new Map();
      for (const g of pz.giocatori.values()) if (g.sporco && g.luogo && g.conn) { g.sporco = false; if (!gruppi.has(g.luogo)) gruppi.set(g.luogo, []); gruppi.get(g.luogo).push([g.id, g.x, g.z, g.r]); }
      for (const [l, p] of gruppi) aLuogo(l, { t: 's', p }, true);
      for (const l of pz.istanze.values()) if (l.sgSporchi.size) {
        const p = [...l.sgSporchi].map((id) => { const c = l.claims.get(id); return c && c.x !== undefined ? [id, c.x, c.z, c.r, c.da] : null; }).filter(Boolean); l.sgSporchi.clear();
        if (p.length) aLuogo(l, { t: 'sg', p }, true);
      }
      if (pz.presSporca) { pz.presSporca = false; aTutti(pz, { t: 'pres', n: conteggi(pz) }); }
    }
  }, O.tickMs));
  timers.push(setInterval(() => { const f = frameTesto('{"t":"hb"}'); for (const c of conns) c.scrivi(f, true); }, O.hbMs));
  timers.push(setInterval(() => { for (const c of conns) { if (!c.vivo) { c.socket.destroy(); continue; } c.vivo = false; c.ping(); } }, O.pingMs));
  timers.push(setInterval(() => {
    const t = ora();
    for (const pz of [...piazze.values()]) {
      for (const [ip, fino] of pz.esclusi) if (fino < t) pz.esclusi.delete(ip);
      quizSorpresa(pz, t); rifiutiSpazza(pz, t);
      for (const l of pz.istanze.values()) for (const [id, c] of [...l.claims]) if (t - c.t > O.claimMs) { l.claims.delete(id); aLuogo(l, { t: 'fine', id, da: c.da }); }
    }
    for (const c of conns) if (!c.g && t - c.nata > O.attesaSenzaStanza) c.chiudi(1000, 'inattiva');       // chi si collega e non fa niente viene salutato
    for (const m of [errRiprese, entrate]) for (const [ip, e] of m) if (t - e.t0 > O.finestraErrati) m.delete(ip);
    for (const [ip, fino] of banditi) if (fino < t) banditi.delete(ip);
  }, O.spazzaMs));
  for (const t of timers) t.unref();

  // ── HTTP: il gioco stesso (se il file è accanto al server), una paginetta per controllare che il server funzioni, e il passaggio a WebSocket ──
  // Se accanto al server c'è gioca-con-nico.html, il server la dà direttamente: gioco e server stanno nello stesso posto e non c'è niente da collegare a mano.
  // Il file è uno solo e fisso (nessun percorso arriva dal visitatore). Dentro, «const SERVER_INSIEME='';» diventa 'auto': il gioco userà l'indirizzo da cui è stato aperto.
  let cachePagina = null;
  function paginaGioco() {
    if (!O.paginaGioco) return null;
    try {
      const f = fs.statSync(O.paginaGioco); if (!f.isFile() || f.size > 8_000_000) return null;
      if (!cachePagina || cachePagina.mtime !== f.mtimeMs || cachePagina.size !== f.size) {
        const buf = Buffer.from(fs.readFileSync(O.paginaGioco, 'utf8').replace("const SERVER_INSIEME='';", "const SERVER_INSIEME='auto';"), 'utf8');
        cachePagina = { mtime: f.mtimeMs, size: f.size, buf, gz: zlib.gzipSync(buf, { level: 9 }), etag: 'W/"' + crypto.createHash('sha1').update(buf).digest('hex').slice(0, 24) + '"' };
      }
      return cachePagina;
    } catch (e) { return null; }
  }
  const server = http.createServer((req, res) => {
    const intest = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
    const url = (req.url || '/').split('?')[0], metodo = req.method || 'GET';
    if (url === '/' || url === '/gioco') {
      const pg = paginaGioco();
      if (pg) {
        if (metodo !== 'GET' && metodo !== 'HEAD') { res.writeHead(405, Object.assign({ Allow: 'GET, HEAD', 'Content-Type': 'text/plain; charset=utf-8' }, intest)); res.end('Metodo non ammesso'); return; }
        const h = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache', ETag: pg.etag, Vary: 'Accept-Encoding', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };
        if (req.headers['if-none-match'] === pg.etag) { res.writeHead(304, h); res.end(); return; }
        const gz = /\bgzip\b/.test(String(req.headers['accept-encoding'] || '')), corpo = gz ? pg.gz : pg.buf;
        if (gz) h['Content-Encoding'] = 'gzip'; h['Content-Length'] = corpo.length;
        res.writeHead(200, h); res.end(metodo === 'HEAD' ? undefined : corpo); return;
      }
    }
    if (url === '/salute') { res.writeHead(200, Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, intest)); res.end(JSON.stringify({ ok: true, versione: VERSIONE, piazze: piazze.size, connessioni: conns.size })); return; }
    if (url === '/' || url === '/server') {
      res.writeHead(200, Object.assign({ 'Content-Type': 'text/html; charset=utf-8' }, intest));
      res.end('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Gioca insieme · server</title>' +
        '<body style="font:18px system-ui,sans-serif;background:#2b1264;color:#fff;text-align:center;padding:12vh 20px"><h1>💜 Gioca insieme</h1><p>Il server della piazza funziona. ✅</p>' +
        '<p style="opacity:.75;font-size:15px">Piazze aperte adesso: ' + piazze.size + '</p><p style="opacity:.6;font-size:13px">Questa pagina non serve ai bambini: il gioco si collega da solo.</p></body>');
      return;
    }
    res.writeHead(404, Object.assign({ 'Content-Type': 'text/plain; charset=utf-8' }, intest)); res.end('Non trovato');
  });
  const ipDi = (req) => { if (O.fidatiProxy) { const x = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim(); if (x) return x; } return req.socket.remoteAddress || '?'; };
  server.on('upgrade', (req, socket, head) => {
    const rifiuta403 = (codice, testo) => { try { socket.write('HTTP/1.1 ' + codice + ' ' + testo + '\r\nConnection: close\r\nContent-Length: 0\r\n\r\n'); } catch (e) { /* niente */ } socket.destroy(); };
    const url = (req.url || '/').split('?')[0];
    if (url !== '/' && url !== '/ws') return rifiuta403(404, 'Not Found');
    if (String(req.headers.upgrade || '').toLowerCase() !== 'websocket' || !/upgrade/i.test(String(req.headers.connection || ''))) return rifiuta403(400, 'Bad Request');
    if (req.headers['sec-websocket-version'] !== '13') return rifiuta403(426, 'Upgrade Required');
    const chiave = req.headers['sec-websocket-key']; if (typeof chiave !== 'string' || Buffer.from(chiave, 'base64').length !== 16) return rifiuta403(400, 'Bad Request');
    if (O.origini.length && !O.origini.includes(String(req.headers.origin || ''))) return rifiuta403(403, 'Forbidden');
    const ip = ipDi(req);
    if (conns.size >= O.maxConn || (perIp.get(ip) || 0) >= O.maxPerIp) return rifiuta403(503, 'Service Unavailable');
    const accetta = crypto.createHash('sha1').update(chiave + GUID_WS).digest('base64');
    socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accetta + '\r\n\r\n');
    const conn = new Conn(socket, ip, srv); conns.add(conn); perIp.set(ip, (perIp.get(ip) || 0) + 1);
    if (head && head.length) conn.ricevi(head);
  });
  server.on('clientError', (e, socket) => { try { socket.destroy(); } catch (x) { /* niente */ } });

  const srv = {
    O, server, log, gestisci, connChiusa,
    avvia(porta = 8080, host = '0.0.0.0') { return new Promise((ok, no) => { server.once('error', no); server.listen(porta, host, () => { server.off('error', no); ok(server.address().port); }); }); },
    ferma() { return new Promise((ok) => { for (const t of timers) clearInterval(t); for (const pz of [...piazze.values()]) { for (const g of pz.giocatori.values()) { clearTimeout(g.timerOffline); clearTimeout(g.timerMuto); } clearTimeout(pz.cuori.timer); clearTimeout(pz.quiz.timer); clearTimeout(pz.quiz.timerAvviso); clearTimeout(pz.rif.timer); } piazze.clear(); banditi.clear(); for (const c of conns) c.socket.destroy(); server.close(() => ok()); }); },
    stato() { return { piazze: piazze.size, connessioni: conns.size, ips: perIp.size }; },
    _piazze: piazze, _banditi: banditi, _rifiutiNuovi: (pz) => rifiutiNuovi(pz, false)          // (solo per le prove)
  };
  return srv;
}

// ───────────────────────── avvio da riga di comando ─────────────────────────
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const porta = parseInt(process.env.PORT || '8080', 10);
  const origini = (process.env.ORIGINI || '').split(',').map((s) => s.trim()).filter(Boolean);
  const maxB = parseInt(process.env.MAX_BAMBINI || '', 10);
  const pagina = process.env.PAGINA || path.join(path.dirname(fileURLToPath(import.meta.url)), 'gioca-con-nico.html');
  const ban = parseInt(process.env.BAN_MINUTI || '', 10);
  const libera = !/^(0|no|false|spenta|off)$/i.test(String(process.env.SCRITTURA_LIBERA == null ? '1' : process.env.SCRITTURA_LIBERA).trim());
  const srv = creaServer(Object.assign({ origini, fidatiProxy: process.env.FIDATI_PROXY === '1', log: true, paginaGioco: pagina, scritturaLibera: libera }, maxB >= 2 && maxB <= 40 ? { maxBambini: maxB } : {}, ban >= 0 && ban <= 1440 ? { bandoMs: ban * 60_000 } : {}));
  process.on('uncaughtException', (e) => srv.log('errore non gestito: ' + (e && e.stack || e)));      // un errore non deve mai spegnere la piazza
  process.on('unhandledRejection', (e) => srv.log('promessa rifiutata: ' + (e && e.stack || e)));
  srv.avvia(porta).then((p) => {
    console.log('💜 Gioca insieme: il server è acceso sulla porta ' + p + '.');
    const haGioco = fs.existsSync(pagina);
    if (haGioco) {
      console.log('   Il gioco è qui (apri questo indirizzo nel browser):  http://localhost:' + p);
      const lan = []; for (const lista of Object.values(os.networkInterfaces())) for (const a of lista || []) if (a.family === 'IPv4' && !a.internal) lan.push(a.address);
      if (lan.length) console.log('   Dai telefoni collegati allo stesso Wi-Fi:  ' + lan.map((a) => 'http://' + a + ':' + p).join('   oppure   '));
    } else {
      console.log('   Non trovo gioca-con-nico.html accanto al server: il server funziona, ma il gioco va aperto da un altro sito.');
      console.log('   Per controllare il server, apri nel browser:  http://localhost:' + p + '/server');
    }
    console.log('   Controllo delle parole: tutto automatico (non ci sono adulti «Guardiani» né parole segrete). Il nome dei bambini passa dallo stesso controllo.');
    console.log('   Scrittura libera dei bambini: ' + (libera ? 'ACCESA (con il controllo delle parole)' : 'SPENTA (restano le frasi pronte)') + '   — per cambiare: SCRITTURA_LIBERA=0 oppure 1');
    console.log('   Chi continua dopo i silenzi viene mandato fuori; pausa dalle piazze: ' + (srv.O.bandoMs > 0 ? Math.round(srv.O.bandoMs / 60_000) + ' minuti' : 'nessuna (solo da quella piazza)') + '   — per cambiare: BAN_MINUTI=15');
    if (origini.length) console.log('   Siti ammessi: ' + origini.join(', ')); else console.log('   Siti ammessi: tutti (per limitarli, imposta ORIGINI).');
    console.log('   Per spegnere il server: premi Ctrl+C.');
  }).catch((e) => { console.error('Non riesco ad accendere il server:', e.message); process.exit(1); });
  const spegni = () => { console.log('\nSpengo il server…'); srv.ferma().then(() => process.exit(0)); setTimeout(() => process.exit(0), 2000).unref(); };
  process.on('SIGINT', spegni); process.on('SIGTERM', spegni);
}
