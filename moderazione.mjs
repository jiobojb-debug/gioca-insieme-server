// ═════════════════════════════════════════════════════════════════════════════════════════════
//  GIOCA INSIEME · il controllo delle parole della chat libera
//
//  Cosa fa
//  • pulisci(testo)   → toglie i caratteri strani e invisibili, accorcia le lettere ripetute, controlla la lunghezza.
//  • valuta(testo)    → dice se il messaggio si può mandare agli altri bambini, oppure perché no (categoria + gravità).
//
//  Perché serve un controllo «furbo»
//  Chi vuole scrivere una parolaccia prova a nasconderla: «c a z z o», «c@zz0», «cazzzzzo», «c.a.z.z.o», «ca*zo»…
//  Qui ogni messaggio viene prima «ripiegato» (minuscolo, senza accenti, numeri e simboli trasformati in lettere,
//  lettere ripetute ridotte, spazi dentro le parole uniti) e poi confrontato con le liste.
//  Le liste sono di PAROLE INTERE (non pezzi di parola), così «scopa» (il gioco di carte), «articolo», «contro i amici»
//  o «pacifica» non vengono bloccate per sbaglio.
//
//  Cosa NON può fare (è scritto anche nella guida): nessun filtro automatico prende tutto. Una frase cattiva senza parole
//  brutte, o scritta con una grafia inventata, può passare. Per questo il server tiene anche il silenzio automatico
//  (3 messaggi bloccati = pausa, poi pause più lunghe e, in fondo, fuori dalla piazza per un po'). Non c'è nessun adulto che controlla: fa tutto il server.
//
//  Il testo dei messaggi non viene mai salvato né scritto nei registri del server.
// ═════════════════════════════════════════════════════════════════════════════════════════════

export const MAX_LUNGHEZZA = 80;

// ───────────────────────── 1) pulizia ─────────────────────────
// Lettere ammesse: alfabeto latino con gli accenti europei (niente cirillico, greco, arabo, cinese…: servirebbero a travestire le parole).
const AMMESSO = /^(?:[A-Za-zÀ-ÖØ-öø-ſ0-9 ]|[.,;:!?'‘’"“”()\-–—+\/&%*=#@_…<>^~|$€]|\p{Extended_Pictographic}|\p{Emoji_Modifier}|\p{Regional_Indicator}|[\u{FE0F}\u{20E3}])$/u;
const EMOJI_SESSO = /[\u{1F51E}\u{1F346}]/u;      // 🔞 🍆
const EMOJI_VOLGARE = /[\u{1F595}]/u;              // 🖕

export function pulisci(testo) {
  if (typeof testo !== 'string') return { ok: false, c: 'vuoto' };
  if (testo.length > 800) return { ok: false, c: 'lungo' };
  let t = testo.normalize('NFC');
  t = t.replace(/[\u0000-\u001F\u007F-\u009F\u2028\u2029]/g, ' ');        // a capo, tab e simili → spazio
  t = t.replace(/\p{Cf}/gu, '');                                           // invisibili (zero-width, direzione del testo…)
  t = t.replace(/\p{Zs}/gu, ' ');                                          // spazi «speciali» → spazio normale
  t = t.replace(/(?![\u{FE0F}\u{20E3}])\p{M}/gu, '');                      // accenti staccati e testo «zalgo»
  t = t.replace(/<3+/g, '💜').replace(/[<>]/g, ' ');                      // «<3» è un cuore; le parentesi angolari non arrivano mai a nessuno (niente «tag» nemmeno per sbaglio)
  t = t.replace(/ {2,}/g, ' ').trim();
  t = t.replace(/(.)\1{3,}/gsu, '$1$1$1');                                 // «ciaooooooo» → «ciaooo»
  if (!t) return { ok: false, c: 'vuoto' };
  const cp = [...t];
  if (cp.length > MAX_LUNGHEZZA) return { ok: false, c: 'lungo' };
  for (const ch of cp) if (!AMMESSO.test(ch)) return { ok: false, c: 'caratteri' };
  const lettere = t.replace(/[^A-Za-zÀ-ſ]/g, '');
  if (lettere.length >= 8 && t.replace(/[^A-ZÀ-Þ]/g, '').length / lettere.length > 0.8) { const m = [...t.toLowerCase()]; m[0] = m[0].toUpperCase(); t = m.join(''); }   // IL MAIUSCOLO URLATO diventa normale
  return { ok: true, testo: t };
}

// ───────────────────────── 2) «ripiegare» il testo per confrontarlo ─────────────────────────
const LEET = { '0': 'o', '1': 'i', '2': 'z', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', '$': 's', '€': 'e', '|': 'i' };
const PICCOLE_OK = new Set('a e i o u il lo la le un di da in su se ne mi ti ci vi si ma ha ho no ok me te ce ve tu io noi voi che chi con per tra fra non del al dal nel sul dei gli li ai uno una'.split(' '));
const r2 = (s) => s.replace(/([a-z0-9])\1{2,}/g, '$1$1');       // tre o più uguali → due
const r1 = (s) => s.replace(/([a-z])\1+/g, '$1');               // tutte le doppie → una

function piega(testo) {
  let t = testo.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/ß/g, 'ss').replace(/æ/g, 'ae').replace(/œ/g, 'oe').replace(/ø/g, 'o').replace(/đ/g, 'd').replace(/ł/g, 'l').replace(/þ/g, 'th');
  t = t.replace(/[^\x00-\x7f]/g, (m) => (m === '€' ? 'e' : ' '));      // emoji e simboli → spazio
  const blocchi = t.split(/\s+/).filter(Boolean).map((b) => {            // dentro un blocco con lettere, numeri e simboli diventano lettere
    if (!/[a-z]/.test(b)) return b;
    return b.replace(/[0-9@$|!]/g, (ch, i, s) => {
      if (ch === '!') return (i > 0 && /[a-z]/.test(s[i - 1]) && i < s.length - 1 && /[a-z0-9]/.test(s[i + 1])) ? 'i' : ch;
      return LEET[ch] || ch;
    });
  });
  const uniti = blocchi.map((b) => b.replace(/[^a-z0-9*]/g, '')).filter(Boolean);              // c.a.z.z.o → cazzo
  const divisi = blocchi.flatMap((b) => b.split(/[^a-z0-9*]+/)).filter(Boolean);               // c.azzo → c, azzo
  const tok = new Set([...uniti, ...divisi]);
  // lettere staccate: «c a z z o»
  for (let i = 0; i < divisi.length;) {
    let j = i; while (j < divisi.length && divisi[j].length === 1 && /[a-z]/.test(divisi[j])) j++;
    if (j - i >= 3) tok.add(divisi.slice(i, j).join(''));
    i = Math.max(j, i + 1);
  }
  // due pezzi che messi insieme fanno una parola: «ca zzo» (solo se un pezzo è cortissimo e non è una parolina normale)
  const coppie = [];
  for (let i = 0; i + 1 < divisi.length; i++) {
    const a = divisi[i], b = divisi[i + 1];
    if (a.length + b.length >= 4 && ((a.length <= 4 && !PICCOLE_OK.has(a)) || (b.length <= 4 && !PICCOLE_OK.has(b)))) coppie.push(a + b);
  }
  const unite = [];                                                         // le stesse parole, ma «v o g l i o» diventa «voglio»
  for (let i = 0; i < divisi.length;) {
    let j = i; while (j < divisi.length && divisi[j].length === 1 && /[a-z]/.test(divisi[j])) j++;
    if (j - i >= 3) { unite.push(divisi.slice(i, j).join('')); i = j; } else { unite.push(divisi[i]); i++; }
  }
  return { tok: [...tok], coppie, P: r2(divisi.join(' ')), P2: r2(unite.join(' ')), squash: r2(divisi.join('')), divisi };
}

// ───────────────────────── 3) le liste ─────────────────────────
const PRI = { pericolo: 90, contatto: 80, minaccia: 70, odio: 60, sesso: 50, parola: 40, droga: 30, personale: 20, gentile: 10 };
export const GRAVITA = { pericolo: 2, contatto: 1, minaccia: 1, odio: 1, sesso: 1, parola: 0, droga: 0, personale: 0, gentile: 0 };
export const PESO_COLPO = { pericolo: 0, contatto: 1, minaccia: 1, odio: 1, sesso: 1, parola: 1, droga: 1, personale: 0.34, gentile: 0.5 };

const PAROLE = new Map();         // parola (già ripiegata) → categoria
const kv = (w) => w.replace(/ch/g, 'k').replace(/c/g, 'k');        // cazzo → kazzo, minchia → minkia
const SENZA_SINGOLA = new Set(['pippa', 'pippe', 'fessa', 'fesse', 'fotto', 'nigger', 'boobs']);                 // «pipa» è una parola vera (la pipa): per queste non si accettano le doppie ridotte
function agg(cat, lista) {
  for (const w0 of lista.split(/\s+/).filter(Boolean)) {
    const forme = new Set([w0, kv(w0)]);
    if (!SENZA_SINGOLA.has(w0)) for (const f of [w0, kv(w0)]) { const s = r1(f); if (s.length >= 4) forme.add(s); }
    for (const w of forme) { const v = PAROLE.get(w); if (!v || PRI[cat] > PRI[v]) PAROLE.set(w, cat); }
  }
}

agg('parola', `
cazzo cazzi cazzata cazzate cazzone cazzoni cazzona cazzuto cazzuta cazzeggio cazzeggiare cazzeggia incazzato incazzata incazzati incazzate incazzarsi incazzare incazzo scazzo scazzato scazzata scazzati scazzi stracazzo stocazzo sticazzi sticazzo azz bordello cagare cagata cagate cagone cagona cagasotto cacasotto cagacazzo mortacci mortaccia cago caga cagano cagato
minchia minchie minchione minchioni minchiata minchiate
merda merde merdoso merdosa merdosi merdose merdone merdata merdate merdaccia merdina merdaio
stronzo stronza stronzi stronze stronzata stronzate stronzetto stronzetta stronzone stronzaccio stronzoni
culo culi culone culona culetto culetti culattone culattoni inculare inculato inculata inculati inculate inculo inculi rottinculo rompiculo leccaculo leccaculi pigliainculo vaffanculo fanculo affanculo vaffa vaffancul
coglione coglioni cogliona coglionata coglionate coglionaggine rompicoglioni rompicazzo cojone cojones
bastardo bastarda bastardi bastarde bastardata
troia troie troione troiaio troietta puttana puttane puttanata puttanate puttaniere puttanella puttanone puttanaccia putta mignotta mignotte zoccola zoccole bagascia baldracca battona sgualdrina cornuto cornuta cornuti cornute
cesso cessi mona monata monate fregna
porcodio porcamadonna porcazzo porcata porcate porcaccio
fottere fottuto fottuta fottuti fottute fottiti fottersi fotti fotto fottono
scopare scopata scopate scopano scopiamo scopami trombare trombata trombate trombarsi chiavare chiavata chiavate
sexy
fuck fucker fuckers fucking fucked fucks fuk fuc fck fcking fking fuking motherfucker wtf stfu gtfo shit shits shitty shite bullshit bitch bitches bitchy asshole assholes arsehole dickhead prick cunt cunts twat wanker wankers bollocks piss
puta puto putas putos mierda joder jodete jodido cabron cabrona pendejo pendeja gilipollas hijueputa malparido carajo culero marica maricon
putain pute salope salopard connard connasse encule enculer nique niquer ntm fdp hdp batard bordel foutre
scheisse scheiss arschloch arsch fotze hurensohn hure wichser schwuchtel schlampe fick ficken ficker fickdich
caralho porra foder buceta viado cuzao
blyat blyad blyadina suka pizdec pizda hui huy khuy nahui nahuy ebat ebany cyka
pula muie futut dracu cacat kurve qifsha sharmuta sharmouta sharmota zebi kurwa chuj pierdole jebac spierdalaj orospu amk siktir caonima
`);
agg('sesso', `
sesso pene peni pisello pisellino pisellone vagina vagine fica fighe figa figona ficona tette tetta tettona tettone capezzolo capezzoli seghe segaiolo segaiola segarsi pompino pompini pompinara sborra sborrata sborrare sborrate
masturbazione masturbarsi masturbare erezione erotico erotica erotici orgasmo eiaculare eiaculazione sperma porno pornografia pornografico pornostar pornhub sex nudes preservativo preservativi profilattico condom prostituta prostitute prostituzione escort
porn penis dick cock cocks pussy cum cumming blowjob handjob anal dildo horny milf hentai erotic orgasm masturbate masturbation fap incest slut sluts whore whores hooker bdsm fetish nsfw onlyfans boobs tits titties
`);
agg('odio', `
negro negra negri negre negraccio nigger nigga niggas frocio froci frocia froce frociaggine ricchione ricchioni checca checche zingaro zingara zingari zingare mongoloide mongoloidi
handicappato handicappata handicappati handicappate spastico spastica spastici spastiche storpio storpia storpi cerebroleso cerebrolesa subnormale subnormali terrone terroni terrona polentone polentoni
nazi nazista nazisti naziskin heil svastica swastika retard retarded retards faggot faggots fag fags dyke tranny chink gook spic kike
`);
agg('droga', `
droga droghe drogato drogata drogati drogate drogarsi drogarti cocaina eroina hashish hascisc marijuana spinello spinelli ketamina ecstasy lsd anfetamina anfetamine metanfetamina sballo sballato sballata sballarsi sniffare drogare stupefacente stupefacenti oppio weed cocaine heroin meth
`);
agg('pericolo', `
suicidio suicidarmi suicidarsi autolesionismo stupro stuprare stuprata stuprato stupratore violentata violentato molestie molestato molestata molestatore pedofilo pedofila pedofili abusato abusata abusi rape raped rapist
`);
agg('gentile', `
scemo scema scemi scemotto scemotta scemone scemona stupido stupida stupidi stupide stupidone stupidona idiota idioti idiote cretino cretina cretini cretine cretinetto imbecille imbecilli deficiente deficienti fesso fessa fessi fesse
sfigato sfigata sfigati sfigate babbeo babbea tonto tonta tonti rimbambito rimbambita demente dementi pirla pirlone pirlata scimunito scimunita ebete citrullo piagnone piagnona pippa pippe fallito fallita falliti perdente perdenti
ciccione cicciona ciccioni grassone grassona puzzone puzzona loser idiot stupid dumb moron jerk ugly
`);

// frasi e giri di parole (applicati al testo ripiegato, senza accenti né punteggiatura)
const MOTIVI = {
  pericolo: [
    /(?<!non )\b(voglio|vorrei|ho voglia di|penso di|sto per|devo|meglio) (morire|uccidermi|ammazzarmi|farla finita|farmi del male|suicidarmi|togliermi la vita|sparire per sempre)\b(?! (dal ridere|di (ridere|freddo|caldo|fame|sonno|sete|paura|vergogna|noia|imbarazzo|risate)))/,
    /\bmi (uccido|ammazzo|taglio le vene|faccio male apposta|butto (di sotto|dalla finestra|giu dal)|voglio uccidere|voglio ammazzare)\b(?! (di|dal) (fatica|studio|lavoro|risate|ridere))/,
    /\b(farla|farlo) finita\b(?! con)|\bnon voglio piu vivere\b|\bnon ho piu voglia di vivere\b|\bvorrei non essere (mai )?nat[oa]\b|\bmeglio se non ci fossi\b|\bnon voglio piu stare al mondo\b/,
    /\bnessuno mi vuole bene\b|\bnessuno mi ama\b|\bmi odiano tutti\b|\bsono (sempre )?(solo|sola) e (triste|nessuno)\b/,
    /\b(want to die|kill myself|hurt myself|cut myself|end my life|suicide)\b/,
    /\bmi (ha |hanno )?(toccat[oa]|toccati) (le parti|nelle mutande|il sedere|il petto|il seno|i genitali|il pisello|la patata|sotto le mutande|sotto la maglia)\b|\bparti (intime|private)\b|\bmi tocca (le parti|nelle mutande|il sedere|il petto)\b/,
    /\b(mamma|papa|padre|madre|zio|zia|nonno|nonna|patrigno|matrigna|maestro|maestra|genitori|babbo|allenatore|vicino|signore|uomo|prof|professore|professoressa|bulli|compagni) .{0,24}\bmi (picchia|picchiano|mena|menano|batte|battono|prende a (botte|schiaffi|cinghiate|calci|pugni)|prendono a (botte|schiaffi|calci|pugni)|molesta|minaccia|minacciano)\b/,
    /\bmi (picchia|picchiano|mena|menano|batte|battono) (sempre|tutti i giorni|ogni giorno|forte|con la cintura|con la cinghia|a scuola|dopo scuola|in classe)\b/,
    /\bmi (picchia|picchiano|mena|menano|batte|battono|molesta|minaccia|minacciano) (il |la |lo |i |le |mio |mia |il mio |la mia )?(papa|mamma|padre|madre|zio|zia|nonno|nonna|patrigno|matrigna|maestro|maestra|babbo|bulli|compagni)\b/,
    /\bho paura (di|del|dello|della|dei) (mio|mia|miei|mie|papa|mamma|padre|madre|zio|zia|nonno|nonna|patrigno|matrigna|genitori|babbo)\b|\bho paura di (tornare|andare) a casa\b/,
    /\bmi (obbliga|costringe|costringono|obbligano) a (spogliarmi|toccare|baciare|stare nudo|stare nuda|fare cose)\b|\bmi fa (spogliare|vedere cose)\b/
  ],
  minaccia: [
    /\b(ti|vi) (ammazzo|ammazziamo|uccido|uccidiamo|picchio|picchiamo|meno|meniamo|spacco|rompo|distruggo|massacro|sgozzo|strozzo|accoltello|sparo|faccio (a pezzi|fuori|male|la pelle|nero))\b/,
    /\b(rompo|spacco) (la faccia|il muso|le ossa|le gambe|la testa|i denti)\b/,
    /\b(ammazzati|ammazzatevi|suicidati|suicidatevi|vai a morire|andate a morire|va a morire|vai a crepare|va a crepare|vai a farti ammazzare|ti auguro la morte|morte a)\b|^(crepa|crepate)\b|\be (crepa|crepate)\b|\b(muori|morite)\b(?! (dal ridere|di (ridere|freddo|caldo|fame|sonno|sete|paura|vergogna|noia|risate)))/,
    /\bso dove (abiti|vivi|stai)\b/,
    /\b(kill you|kill yourself|go die|kys)\b/
  ],
  odio: [
    /\b(sei|siete|tu sei|sei proprio|sei veramente|sei troppo|sei davvero|fai|fate|che) (un |una |uno |dei |delle )?(ebreo|ebrea|ebrei|gay|lesbica|down|autistico|autistica|mongolo|mongola|mongoloide|handicappato|handicappata|zingaro|zingara|terrone|polentone|finocchio|marocchino|marocchina|cinese|arabo|araba|musulmano|musulmana|ritardato|ritardata|negro|negra|spastico|spastica|frocio|ricchione|checca)\b/,
    /\bsei (un |una )(nero|nera|rumeno|rumena|albanese|extracomunitario|clandestino|immigrato|immigrata|straniero|straniera|zoppo|zoppa|nano|nana|cieco|cieca|sordo|sorda|muto|muta|storpio|storpia|scimmia)\b/,
    /\b(ebrei|negri|neri|gay|froci|arabi|musulmani|zingari|cinesi|stranieri) di (merda|m)\b|\bsporc[oai] (ebre[oi]|negr[oi]|zingar[oi]|arab[oi]|terron[ei]|stranier[oi]|immigrat[oi])\b|\btornatene (a casa|al vostro paese|nel vostro paese|al tuo paese|nel tuo paese)\b|\bvia gli stranieri\b/,
    /\b(white power|heil hitler|sieg heil|n word|nword)\b/
  ],
  parola: [
    /\bporc[oa] (dio|madonna|cristo|gesu|zio|signore|bambin\w*)\b/,
    /\b(dio|madonna|cristo|gesu|gesu cristo|signore) (cane|porco|porca|boia|bono|maiale|ladro|bastardo|merda|schifoso|infame|serpente|maledetto|stronzo|zoccola|puttana|troia|bagascia|lurida|maiala|vacca|cagna|bestia)\b/,
    /\bmadonna (puttana|troia|bagascia|lurida|zoccola|maiala|vacca|porca|cagna|bestia)\b/,
    /\bdio (e|ha) (un |una )?(cane|porco|merda|stronzo)\b/,
    /\b(ta gueule|ferme ta gueule|nique ta mere|hijo de puta|hijo de la puta|filho da puta|son of a bitch|piece of shit|shut the fuck up|va fan culo|va fanculo|vai a cagare|vattela a pigliare|vaffanbagno)\b/,
    /\bme ne (strafotto|sbatto|fotto)\b|\bche cazzo\b|\bche palle di merda\b/
  ],
  personale: [
    /\b(mi chiamo|io mi chiamo|il mio nome (e|e il)|mi chiamano|il mio cognome|il mio vero nome|mi chiamavano)\b/,
    /\b(come ti chiami|qual e il tuo nome|il tuo nome|il tuo vero nome|come ti chiamano|il tuo cognome|come ti chiami davvero|chi sei veramente|chi sei davvero|nome vero|vero nome)\b/,
    /\b(abito|vivo) (a|ad) (?!casa\b|scuola\b|mezzo\b|meta\b|piedi\b|pezzi\b|due\b|tre\b|pochi\b|poche\b|un\b|una\b|uno\b|piano\b|livello\b)[a-z]{3,}|\babito in (via|viale|piazza|strada|corso|vicolo|largo)\b|\babito vicino\b|\bresido\b|\bil mio indirizzo\b|\bil tuo indirizzo\b|\bla mia citta (e|si chiama)\b|\bil mio paese (e|si chiama)\b/,
    /\b(dove abiti|dove vivi|dove stai di casa|dove sei di casa|dove abiti di preciso|in che citta (abiti|vivi|sei)|di che citta sei|di dove sei|da dove vieni)\b/,
    /\b(in che scuola|che scuola (fai|frequenti)|quale scuola|dove vai a scuola|la mia scuola si chiama|in che classe|che classe fai)\b/,
    /\b(sei|siete) (solo|sola|soli|sole|da solo|da sola) (a casa|in casa)\b|\bsono (solo|sola|da solo|da sola) (a casa|in casa)\b|\bsono (a casa|in casa) (solo|sola|da solo|da sola)\b|\bdove (sono|stanno) (i tuoi|la tua mamma|il tuo papa|mamma e papa)\b|\bnon c e nessuno a casa\b|\bsiamo soli a casa\b|\bi tuoi (genitori )?(ci sono|sono (a casa|con te|vicino))\b/,
    /\b(maschio o femmina|femmina o maschio|sei (un )?maschio|sei (una )?femmina|sei un bambino o una bambina|sei una bambina o un bambino)\b/,
    /\bquanti anni hai (veramente|davvero|di preciso)\b/
  ],
  gentile: [
    /\b(sei|siete|tu sei|sei proprio|sei veramente|sei troppo|sei davvero|sei molto|sei tutto|sei tutta) (un |una |uno |il |la |dei |delle )?(\w+ )?(brutto|brutta|brutti|brutte|grasso|grassa|grassi|grasse|cicciottello|obeso|obesa|cattivo|cattiva|cattivi|cattive|antipatico|antipatica|antipatici|antipatiche|noioso|noiosa|noiosi|inutile|inutili|schifoso|schifosa|schifosi|schifose|puzzone|puzzona|puzzolente|asino|asina|somaro|somara|maiale|porco|porca|vacca|mucca|cagna|scimmia|verme|ratto|topo|oca|capra|bue|pollo|lumaca|incapace|bugiardo|bugiarda|ladro|ladra|invidioso|invidiosa|viziato|viziata|egoista)\b/,
    /\b(fai|fate|mi fai|mi fate) (proprio |davvero )?schifo\b|\bmi (fai|fate) (ribrezzo|vomitare)\b/,
    /\b(ti|vi) (odio|odiamo|detesto|detestiamo|prendo in giro|prendiamo in giro)\b|\bnon (ti|vi) sopporto\b|\b(mi stai|mi state) (antipatic[oa]|antipatici)\b/,
    /\b(stai|state) (zitto|zitta|zitti|zitte)\b|^(zitto|zitta|zitti|zitte)( |$)|\btaci\b|\bchiudi (la bocca|il becco)\b|\bfatti gli affari tuoi\b|\bsparisci\b|\bvattene\b|\btogliti dai piedi\b|\bnon (ti|vi) voglio\b|\bnon giocare con noi\b|\bnon giochiamo con te\b|\bnessuno (ti|vi) vuole\b|\bnon sei (il |la )?benvenut[oa]\b|\bnon sei (nostro|mio|nostra|mia) (amico|amica)\b|\bnon sei dei nostri\b|\bnon sei (capace|brav[oa])\b/,
    /\b(shut up|go away|i hate you|you suck|get lost)\b/
  ]
};

// ───────────────────────── 4) i numeri di telefono, gli indirizzi, le altre app ─────────────────────────
const TLD = 'com|it|net|org|io|gg|me|tv|ly|co|xyz|app|dev|info|biz|eu|us|uk|de|fr|es|ru|cn|club|online|site|link|live|chat|fun|games|gl|be|to|cc|ws|im|ai|tk|ml|ga|cf|gq|su|edu|gov|shop|store|page|click';
const TLD_LUNGHE = 'com|net|org|info|biz|xyz|club|online|site|app|dev|games|live|shop|store|click|page|link|chat|edu|gov';
const CONTATTO = [
  /(https?|ftp):|\bwww\b|:\/\//,
  new RegExp('[a-z0-9-]{2,}\\.(' + TLD + ')\\b'),                              // google.com, ciao.it
  new RegExp('[a-z0-9-]{2,} ?[.,] ?(' + TLD_LUNGHE + ')\\b'),                  // google . com, google,com
  new RegExp('\\b(punto|dot|dott) ?(' + TLD_LUNGHE + '|it)\\b'),               // «google punto com»
  /[a-z0-9._-]+@[a-z0-9-]+\.[a-z]{2,}|(^|\s)@[a-z0-9._]{3,}/,
  /\bchiocciola\b|\bat (gmail|hotmail|yahoo|outlook|libero|icloud|proton)/,
  /\b(gmail|hotmail|outlook|icloud|protonmail|tiscali)\b/,
  /\b(whats ?app|whatsap+|watsap+|uatsap+|telegram+|instagram+|insta|snap ?chat|tik ?tok|tic ?toc|discord|facebook|messenger|skype|kik|omegle|only ?fans|wechat|viber|twitter|tumblr|twitch|face ?time)\b/,
  /\b(dammi|dimmi|passami|mandami|inviami|fammi|dacci|scrivimi)\b.{0,14}\b(telefono|cellulare|indirizzo|nick|username|profilo|contatto|email|mail|foto|fotografia|selfie|video|cognome|nome vero)\b/,
  /\b(dammi|dimmi|passami|mandami|inviami|qual e|scrivimi)\b.{0,8}\b(tuo|tua) (numero|id)\b|\b(tuo|tua) numero (di )?(telefono|cellulare|whatsapp|casa)\b/,
  /\b(aggiungimi|contattami|messaggiami|chiamiamoci|sentiamoci|chiamami)\b|\b(cercami|trovami) (su|sul|sulla|online|in rete|nei social)\b|\bscrivimi (su|in privato|dopo|domani|a)\b/,
  /\b(tuo|tua|tuoi|tue) (telefono|cellulare|nick|username|profilo|contatto|email|mail|indirizzo)\b|\bil mio (indirizzo|nick|username|profilo|contatto|email|mail|id)\b|\bnumero di (telefono|cellulare)\b/,
  /\b(videochiamata|videochiama|webcam|videocall|chiamata video)\b/,
  /\b(incontriamoci|vediamoci|incontrarci|incontrarti|incontrarvi)\b.{0,20}\b(domani|stasera|sabato|domenica|pomeriggio|parco|centro|weekend)\b|\b(di persona|vita reale|nella vita vera)\b|\b(vieni|vengo|veniamo|venite) a casa (mia|tua|nostra|vostra)\b|\b(ti|vi) (vengo|veniamo) a prendere (a scuola|a casa|fuori|sotto casa|all uscita)\b|\b(ti|vi) aspetto (fuori da scuola|sotto casa|a casa|all uscita|dopo scuola)\b|\bpasso a prenderti\b|\ball uscita (di|da) scuola\b/,
  /\bnon (dirlo|dire niente|raccontarlo|parlarne) (a|ai|alla|agli|con) (nessuno|tuoi|tue|genitori|mamma|papa|maestra|maestro|adulti)\b|\b(resta|restiamo) (tra|fra) noi\b|\bsolo (tra|fra) noi\b|\b(e|è) (il )?nostro (piccolo )?segreto\b/
];
const NUM_PAROLE = new Map(Object.entries({ zero: '0', uno: '1', due: '2', tre: '3', quattro: '4', cinque: '5', sei: '6', sette: '7', otto: '8', nove: '9', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9' }));
const contaSu = (v) => v.length >= 3 && v.every((x, i) => i === 0 || Math.abs(x - v[i - 1]) === 1);         // «1 2 3 4 5 6 7»: si sta contando, non è un telefono
function numeroTelefono(base, divisi) {
  for (const m of base.matchAll(/\d[\d .\-\/()]*\d/g)) {
    const d = m[0].replace(/\D/g, ''), gruppi = m[0].split(/\D+/).filter(Boolean).map(Number);
    if (d.length < 7) continue;
    if (/^\d{1,3}(\.\d{3})+$/.test(m[0]) || /^\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{2,4}$/.test(m[0]) || /^\d0{5,}$/.test(d) || contaSu(gruppi) || '01234567890'.includes(d) || '09876543210'.includes(d)) continue;      // una data, «1000000», un conto
    return true;
  }
  let run = [];                                                       // numeri scritti a parole («tre tre tre uno due…»)
  const chiudi = () => { const ok = run.join('').length >= 6 && !contaSu(run.map(Number)); run = []; return ok; };
  for (const w of divisi) {
    if (NUM_PAROLE.has(w)) run.push(NUM_PAROLE.get(w)); else if (chiudi()) return true;
  }
  return chiudi();
}

// ───────────────────────── 5) il confronto ─────────────────────────
const PER_LUNGHEZZA = new Map();
function conJolly(tok) {                           // «c*zzo», «m**da»: ogni asterisco vale una lettera qualsiasi
  if (tok.length < 4 || (tok.match(/[a-z]/g) || []).length < 2) return null;
  if (!PER_LUNGHEZZA.size) for (const k of PAROLE.keys()) { const l = k.length; if (!PER_LUNGHEZZA.has(l)) PER_LUNGHEZZA.set(l, []); PER_LUNGHEZZA.get(l).push(k); }
  const re = new RegExp('^' + tok.replace(/[^a-z0-9*]/g, '').replace(/\*/g, '[a-z]') + '$');
  for (const k of PER_LUNGHEZZA.get(tok.length) || []) if (re.test(k)) return PAROLE.get(k);
  return null;
}
const DOPPIE_LECITE = new Set(['penne', 'putto', 'putti', 'monna', 'monne', 'ficca', 'ficche']);   // parole vere che senza doppie diventerebbero parolacce («penne» → «pene»)
function varianti(tok) {                           // «cazzzzo», «meeeerda», «meerda»: se c'è una lettera ripetuta si provano anche le forme accorciate
  const v = [tok];
  if (/([a-z])\1/.test(tok) && !DOPPIE_LECITE.has(tok)) v.push(r1(tok));
  if (/(.)\1\1/.test(tok)) {
    v.push(tok.replace(/(.)\1{2,}/g, '$1$1'));
    v.push(tok.replace(/(.)\1{2,}/g, '$1'));
    v.push(tok.replace(/([aeiou])\1+/g, '$1').replace(/([^aeiou])\1{2,}/g, '$1$1'));
  }
  return v;
}
function cercaToken(tok) {
  if (tok.includes('*')) return conJolly(tok);
  for (const f of varianti(tok)) { const v = PAROLE.get(f); if (v) return v; }
  return null;
}
let LUNGHE = null;

const LECITE = /\b(cavallo|guerra|citta|città|caduta|elena|assedio|eroi|storia|mito|poema|iliade) di troia\b|\bmonn?a lisa\b/gi;
export function valuta(testo) {
  if (typeof testo !== 'string') return { ok: false, c: 'parola', g: 0 };
  testo = testo.replace(LECITE, ' ');
  const base = testo.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase();
  const F = piega(testo), trovati = [];
  const metti = (c) => trovati.push(c);
  if (EMOJI_SESSO.test(testo)) metti('sesso');
  if (EMOJI_VOLGARE.test(testo)) metti('parola');
  const forme = F.P2 === F.P ? [F.P] : [F.P, F.P2];
  if (CONTATTO.some((r) => r.test(base) || forme.some((f) => r.test(f))) || numeroTelefono(base, F.divisi)) metti('contatto');
  for (const [c, lista] of Object.entries(MOTIVI)) if (lista.some((r) => forme.some((f) => r.test(f)))) metti(c);
  for (const t of F.tok) { const c = cercaToken(t); if (c) metti(c); }
  for (const t of F.coppie) { const c = cercaToken(t); if (c) metti(c); }
  if (F.squash.length >= 8) { LUNGHE = LUNGHE || [...PAROLE.keys()].filter((k) => k.length >= 8); for (const w of LUNGHE) if (F.squash.includes(w)) { metti(PAROLE.get(w)); break; } }
  if (trovati.length) { const c = trovati.sort((a, b) => PRI[b] - PRI[a])[0]; return { ok: false, c, g: GRAVITA[c] }; }
  return { ok: true };
}
