// Collecteurs : chaque source renvoie une liste d'annonces au format commun.
// Format commun : { source, id, url, titre, ville, insee, cp, prix, surface, terrain,
//   chambres, pieces, dpe, description, photo, datePublication, agence, neuf, aConstruire, viager }

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJson(url) {
  const r = await fetch(url, { headers: { 'user-agent': UA, accept: 'application/json' } });
  if (!r.ok) throw new Error(`HTTP ${r.status} sur ${url.slice(0, 80)}`);
  const t = await r.text();
  try { return JSON.parse(t); } catch { throw new Error(`Réponse non-JSON (site protégé ?) sur ${url.slice(0, 80)}`); }
}

const slug = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// ---------------------------------------------------------------- Bien'ici
// cacheDetails : { [id]: detail } pour ne pas re-télécharger le détail des annonces déjà vues.
export async function bienici(communes, crit, cacheDetails) {
  const zoneIds = communes.flatMap((c) => c.zoneIds);
  const out = [];
  let from = 0, total = Infinity;
  while (from < total) {
    const filters = {
      size: 100, from, page: 1 + from / 100, filterType: 'buy', propertyType: ['house'],
      maxPrice: crit.prixMax, minArea: crit.surfaceMin, minBedrooms: crit.chambresMin,
      sortBy: 'publicationDate', sortOrder: 'desc', onTheMarket: [true], isNotLifeAnnuitySale: true,
      zoneIdsByTypes: { zoneIds },
    };
    const j = await getJson('https://www.bienici.com/realEstateAds.json?filters=' + encodeURIComponent(JSON.stringify(filters)));
    total = j.total;
    out.push(...j.realEstateAds);
    from += 100;
    if (!j.realEstateAds.length) break;
    await pause(800);
  }

  const res = [];
  for (const a of out) {
    // Le détail (terrain, DPE) n'est pas dans la liste : on le récupère une seule fois par annonce,
    // et de nouveau seulement si l'annonce a été modifiée.
    let d = cacheDetails[a.id];
    if (!d || d.modificationDate !== a.modificationDate || !d.photos) {
      try {
        d = await getJson('https://www.bienici.com/realEstateAd.json?id=' + encodeURIComponent(a.id));
        cacheDetails[a.id] = {
          modificationDate: a.modificationDate, landSurfaceArea: d.landSurfaceArea ?? null,
          energyClassification: d.energyClassification ?? null, hasGarden: d.hasGarden ?? null,
          contact: d.contactRelativeData?.agencyNameToDisplay ?? null,
          photos: (d.photos || []).map((p) => p.url).filter(Boolean),
        };
        d = cacheDetails[a.id];
        await pause(400);
      } catch (e) {
        d = {};
      }
    }
    res.push({
      source: "Bien'ici",
      id: 'bienici:' + a.id,
      url: `https://www.bienici.com/annonce/vente/${slug(a.city)}/maison/${a.roomsQuantity || 1}pieces/${a.id}`,
      titre: a.title,
      ville: a.city,
      insee: a.district?.insee_code ?? null,
      cp: a.postalCode,
      prix: a.price,
      surface: a.surfaceArea ?? null,
      terrain: d.landSurfaceArea ?? null,
      chambres: a.bedroomsQuantity ?? null,
      pieces: a.roomsQuantity ?? null,
      dpe: normDpe(d.energyClassification),
      description: a.description || '',
      photo: a.photos?.[0]?.url ?? null,
      photos: d.photos?.length ? d.photos : (a.photos || []).map((p) => p.url),
      datePublication: a.publicationDate,
      agence: d.contact || a.accountDisplayName || (a.adCreatedByPro ? 'Agence' : 'Particulier'),
      neuf: !!a.newProperty,
      aConstruire: !!a.hasToBeBuilt || a.accountType === 'builder',
      viager: false,
    });
  }
  return res;
}

// ---------------------------------------------------------------- Notaires
export async function notaires(communes, crit, cacheDetails) {
  const insees = new Set(communes.flatMap((c) => c.insees || [c.insee]));
  const res = [];
  let page = 1, nbPages = 1;
  while (page <= nbPages) {
    const u = 'https://www.immobilier.notaires.fr/pub-services/inotr-www-annonces/v1/annonces?' + new URLSearchParams({
      offset: String((page - 1) * 100), page: String(page), parPage: '100',
      typeTransactions: 'VENTE,VNI,VAE', typeBiens: 'MAI', departements: '34',
      prixMax: String(crit.prixMax), surfaceMin: String(crit.surfaceMin),
    });
    const j = await getJson(u);
    nbPages = j.nbPages || 1;
    for (const a of j.annonceResumeDto || []) {
      if (!insees.has(a.inseeCommune)) continue;
      const cle = 'notaires:' + a.annonceId;
      let d = cacheDetails[cle];
      if (!d || d.dateMaj !== a.dateMaj) {
        try {
          const j = await getJson('https://www.immobilier.notaires.fr/pub-services/inotr-www-annonces/v1/annonces/' + a.annonceId);
          const bien = JSON.stringify(j);
          d = cacheDetails[cle] = {
            dateMaj: a.dateMaj,
            dpe: (bien.match(/"consommationClasse":"([A-G])"/) || [])[1] || null,
            photos: (j.vente?.multimedias || j.bien?.multimedias || []).filter((m) => m.type?.startsWith('image')).map((m) => m.vga?.url || m.urlHighestResolution).filter(Boolean),
          };
          await pause(400);
        } catch { d = {}; }
      }
      res.push({
        source: 'Notaires',
        id: 'notaires:' + a.annonceId,
        url: a.urlDetailAnnonceFr,
        titre: `Maison ${a.nbPieces ?? '?'} pièces ${a.surface ?? '?'} m²`,
        ville: a.communeNom,
        insee: a.inseeCommune,
        cp: a.codePostal,
        prix: a.prixAffiche ?? a.prixTotal,
        surface: a.surface ?? null,
        terrain: a.surfaceTerrain ?? null,
        chambres: a.nbChambres ?? null,
        pieces: a.nbPieces ?? null,
        dpe: d.dpe ?? null,
        description: a.descriptionFr || '',
        photo: a.urlPhotoPrincipale ?? null,
        photos: d.photos?.length ? d.photos : [a.urlPhotoPrincipale].filter(Boolean),
        datePublication: a.dateCreation,
        agence: 'Notaire',
        neuf: a.ancienNeuf === 'NEUF',
        aConstruire: false,
        viager: a.viager === 'OUI',
        enchere: a.typeTransaction === 'VAE' || a.typeTransaction === 'VNI',
      });
    }
    page++;
    await pause(800);
  }
  return res;
}

function normDpe(v) {
  if (!v) return null;
  const s = String(v).trim().toUpperCase();
  return /^[A-G]$/.test(s) ? s : null;
}

// ---------------------------------------------------------------- ParuVendu
// Une page de liste par commune (déjà presque complète), puis la fiche détaillée seulement
// pour les annonces qui passent le premier tri (description entière + toutes les photos).
const htmlTexte = (s) => s.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, ' ').replace(/<sup>2<\/sup>/g, '²')
  .replace(/<br\s*\/?>/g, '\n').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&euro;/g, '€').replace(/&amp;/g, '&')
  .replace(/&#0?39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/[ \t]+/g, ' ').trim();
const entier = (s) => (s == null ? null : Number(String(s).replace(/[^\d]/g, '')) || null);

async function getHtml(url) {
  const r = await fetch(url, { headers: { 'user-agent': UA, accept: 'text/html' } });
  if (r.status === 404 || r.status === 410) return null; // commune sans annonce
  const t = await r.text();
  if (!r.ok || /Just a moment|captcha|datadome/i.test(t.slice(0, 5000))) throw new Error(`HTTP ${r.status} / page protégée sur ${url.slice(0, 80)}`);
  return t;
}

export async function paruvendu(communes, crit, cacheDetails) {
  const res = [];
  let pagesOk = 0;
  for (const c of communes) {
    const bases = c.name === 'Entre-Vignes'
      ? [['Saint-Christol', '34400'], ['Vérargues', '34400'], ['Entre-Vignes', '34400']]
      : [[c.name, c.cp]];
    for (const [nom, cp] of bases) {
      let url = `https://www.paruvendu.fr/immobilier/vente/maison/${slug(nom)}-${cp}/`;
      for (let p = 1; p <= 6 && url; p++) {
        const h = await getHtml(url);
        await pause(700);
        if (!h) break;
        pagesOk++;
        // Sans annonce, ParuVendu renvoie la liste de tout le département : on l'ignore.
        const titrePage = (h.match(/<title>([^<]*)/) || [])[1] || '';
        if (!slug(titrePage).includes(slug(nom))) break;
        for (const bloc of h.split('class="blocAnnonce').slice(1)) {
          const id = (bloc.match(/data-id="(\d+)"/) || [])[1];
          const href = (bloc.match(/href="(\/immobilier\/vente\/maison\/\d+[A-Z0-9]+)"/) || [])[1];
          if (!id || !href) continue;
          const txt = htmlTexte(bloc);
          const h3 = htmlTexte((bloc.match(/<h3[\s\S]*?<\/h3>/) || [''])[0]).replace(/\s+/g, ' ');
          const villeAnnonce = (h3.match(/([^\d²]+?)\s*\(\d{2}\)\s*$/) || [])[1]?.trim() || '';
          // Les listes ajoutent parfois des communes voisines : on ne garde que la bonne commune.
          if (!slug(villeAnnonce).startsWith(slug(nom))) continue;
          const prix = entier((bloc.match(/<!-- Prix -->\s*<div>\s*([\d\s ]+)&euro;/) || [])[1]);
          const a = {
            source: 'ParuVendu',
            id: 'paruvendu:' + id,
            url: 'https://www.paruvendu.fr' + href,
            titre: ((bloc.match(/title="([^"]+)"/) || [])[1] || 'Maison').trim(),
            ville: c.name, insee: c.insee, cp: c.cp,
            prix,
            surface: entier((h3.match(/(\d+)\s*m\s*[²2]/) || [])[1]),
            terrain: entier((txt.match(/Terrain ([\d\s]+) m²/) || [])[1]),
            chambres: entier((txt.match(/(\d+) chambres?/) || [])[1]),
            pieces: entier((txt.match(/(\d+) pièces?/) || [])[1]),
            dpe: (txt.match(/DPE\s*:\s*([A-G])\b/) || [])[1] || null,
            description: '',
            photos: [...new Set([...bloc.matchAll(/https:\/\/img\.paruvendu\.fr\/media_ext\/[^"'\s)?]+/g)].map((m) => m[0]))],
            datePublication: null,
            agence: null,
            neuf: /programme neuf|\bneuf\b.*livraison/i.test(txt),
            aConstruire: false, viager: /viager/i.test(txt),
          };
          a.photo = a.photos[0] || null;
          // Premier tri avant d'aller chercher la fiche
          if (!a.prix || a.prix > crit.prixMax || (a.surface && a.surface < crit.surfaceMin)) { res.push(a); continue; }
          let d = cacheDetails[a.id];
          if (!d) {
            try {
              const fiche = await getHtml(a.url);
              await pause(600);
              if (fiche) {
                const desc = (fiche.match(/id="txtAnnonceTrunc"[^>]*>([\s\S]*?)<\/(?:p|div)>/) || [])[1];
                d = cacheDetails[a.id] = {
                  description: desc ? htmlTexte(desc).slice(0, 4000) : '',
                  photos: [...new Set([...fiche.matchAll(/https:\/\/img\.paruvendu\.fr\/media_ext\/[^"'\s)?]+/g)].map((m) => m[0]))].slice(0, 40),
                  particulier: /Annonce de particulier|annonce\s+particulier/i.test(fiche),
                };
              }
            } catch { d = null; }
          }
          if (d) {
            a.description = d.description || a.description;
            if (d.photos?.length) { a.photos = d.photos; a.photo = d.photos[0]; }
            a.agence = d.particulier ? 'Particulier' : null;
          }
          if (!a.description) a.description = (txt.match(/kg CO 2 \/m²\.an (.*)$/s) || [])[1]?.slice(0, 600) || '';
          res.push(a);
        }
        const suivante = (h.match(/href="([^"]*[?&]p=(\d+)[^"]*)"/g) || [])
          .map((m) => m.match(/href="([^"]*)"/)[1]).find((u) => u.includes(`p=${p + 1}`));
        url = suivante ? new URL(suivante.replace(/&amp;/g, '&'), 'https://www.paruvendu.fr').href : null;
      }
    }
  }
  if (!pagesOk) throw new Error('aucune page lisible');
  return res;
}

// ---------------------------------------------------------------- Immozia (agrégateur)
// Une recherche multi-communes paginée, puis la fiche (description, DPE, lien d'origine)
// seulement pour les annonces qui passent le premier tri.
export async function immozia(communes, crit, cacheDetails) {
  const locs = communes.flatMap((x) => x.name === 'Entre-Vignes'
    ? ['Saint-Christol (34400)', 'Vérargues (34400)'] : [`${x.name} (${x.cp})`]).join(',');
  const parSlug = new Map(communes.map((x) => [slug(x.name), x]));
  parSlug.set('saint-christol', communes.find((x) => x.name === 'Entre-Vignes'));
  parSlug.set('verargues', communes.find((x) => x.name === 'Entre-Vignes'));
  const vus = new Set();
  const res = [];
  for (let p = 1; p <= 25; p++) {
    const q = new URLSearchParams({ 'type-bien': 'Maison', 'prix-max': String(crit.prixMax), 'surface-min': String(crit.surfaceMin), 'total-localisation': locs });
    if (p > 1) q.set('page', String(p));
    const h = await getHtml('https://immozia.com/recherche?' + q);
    await pause(800);
    if (!h) break;
    const cartes = h.split('<div class="annonce map-listing"').slice(1);
    let nouveaux = 0;
    for (const carte of cartes) {
      const id = (carte.match(/data-id="(\d+)"/) || [])[1];
      const href = (carte.match(/href="(\/annonce\/[^"]+)"/) || [])[1];
      if (!id || !href || vus.has(id)) continue;
      vus.add(id); nouveaux++;
      const villeTxt = htmlTexte((carte.match(/class="localisation-annonce">([\s\S]*?)<\/p>/) || [])[1] || '');
      const commune = parSlug.get(slug(villeTxt.replace(/\s*\d{5}\s*$/, '')));
      if (!commune) continue; // hors de vos communes
      const titre = (carte.match(/data-title="([^"]+)"/) || [])[1] || '';
      const info = htmlTexte((carte.match(/class="info-annonce">([\s\S]*?)<\/p>/) || [])[1] || '');
      const a = {
        source: 'Immozia',
        id: 'immozia:' + id,
        url: 'https://immozia.com' + href,
        titre: htmlTexte((carte.match(/class="title-annonce">([\s\S]*?)<\/h3>/) || [])[1] || titre),
        ville: commune.name, insee: commune.insee, cp: commune.cp,
        prix: entier((carte.match(/data-price="(\d+)"/) || [])[1]),
        surface: entier((titre.match(/(\d+)\s*m²/) || [])[1]),
        terrain: null,
        chambres: entier((info.match(/(\d+) chambres?/) || [])[1]),
        pieces: entier((info.match(/(\d+) pièces?/) || [])[1]),
        dpe: null, description: '',
        photo: (carte.match(/data-image="([^"]+)"/) || [])[1] || null,
        datePublication: null,
        agence: /class='pro'>PRO</.test(carte) ? null : 'Particulier',
        derniereActivite: dateDepuisAge(htmlTexte((carte.match(/class='date'>([^<]*)</) || [])[1] || '')),
        neuf: false, aConstruire: false, viager: false,
      };
      a.photos = a.photo ? [a.photo] : [];
      if (!a.prix || a.prix > crit.prixMax || (a.surface && a.surface < crit.surfaceMin)) { res.push(a); continue; }
      let d = cacheDetails[a.id];
      if (!d) {
        try {
          const f = await getHtml(a.url);
          await pause(600);
          if (f) {
            const lienOrigine = (f.match(/class="annonce-contact-btn" href="([^"]+)"/) || [])[1] || null;
            d = cacheDetails[a.id] = {
              description: htmlTexte((f.match(/id='description-content'[^>]*>([\s\S]*?)<\/p>/) || [])[1] || '').replace(/\s+/g, ' ').slice(0, 4000),
              dpe: (f.match(/data-dpe="([A-G])"/) || [])[1] || null,
              date: (f.match(/Date de création : (\d{4}-\d{2}-\d{2})/) || [])[1] || null,
              annonceur: htmlTexte((f.match(/class="contact-name">([\s\S]*?)<\/div>/) || [])[1] || '') || null,
              lienOrigine,
              photos: [...new Set([...f.matchAll(/https:\/\/media\.immozia\.com\/img\/[^"' )]+/g)].map((m) => m[0]))].slice(0, 40),
            };
          }
        } catch { d = null; }
      }
      if (d) {
        a.description = d.description; a.dpe = d.dpe; a.datePublication = d.date;
        if (d.annonceur) a.agence = d.annonceur;
        if (d.photos?.length) { a.photos = d.photos; a.photo = d.photos[0]; }
        if (d.lienOrigine) { a.lienOrigine = d.lienOrigine; a.siteOrigine = new URL(d.lienOrigine).hostname.replace(/^www\./, ''); }
      }
      res.push(a);
    }
    if (!cartes.length || !nouveaux) break;
  }
  return res;
}

// « Dernière publication : 1 mois et 4 jours » / « Date de création : 11 jours » -> date ISO approximative
function dateDepuisAge(txt) {
  if (!txt) return null;
  const n = (re) => Number((txt.match(re) || [])[1] || 0);
  const jours = n(/(\d+)\s*ans?/) * 365 + n(/(\d+)\s*mois/) * 30 + n(/(\d+)\s*jours?/);
  if (!jours && !/aujourd|heure|minute|0 jour/i.test(txt)) return null;
  return new Date(Date.now() - jours * 864e5).toISOString();
}
