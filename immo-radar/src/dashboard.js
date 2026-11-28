// Génère tableau-de-bord.html : une page autonome (données intégrées), à ouvrir dans le navigateur.
import fs from 'fs';
import path from 'path';

export function genererDashboard({ biens, exclues, erreurs, maintenant, debut, cfg }, root) {
  const communes = JSON.parse(fs.readFileSync(path.join(root, 'communes.json'), 'utf8'));
  const data = {
    maj: maintenant,
    debut,
    depot: cfg.depot || null,
    erreurs,
    budgetCible: cfg.criteres.budgetCible,
    prixMax: cfg.criteres.prixMax,
    lbc: lienLeboncoin(communes, cfg.criteres),
    biens: biens.map((b) => ({
      cle: b.cle,
      premiereVue: b.premiereVue,
      terrain: b.terrain,
      dpe: b.dpe,
      nonVerifiable: !!b.nonVerifiable,
      alertes: b.alertes,
      p: pick(b.principale),
      annonces: [...b.annonces].sort((x, y) => (x.siteOrigine === 'leboncoin.fr') - (y.siteOrigine === 'leboncoin.fr')).map((a) => ({ source: (a.siteOrigine ? `${a.source} › ${a.siteOrigine}` : a.source) + (a.siteOrigine === 'leboncoin.fr' ? ' ⚠️ non vérifié' : ''), url: a.lienOrigine || a.url, prix: a.prix, agence: a.agence, historiquePrix: a.historiquePrix, datePublication: a.datePublication })),
      enLigne: b.annonces.map((a) => a.datePublication).filter((d) => d && d > '2000').sort()[0] || null,
    })),
    exclues: exclues.map((a) => ({ ville: a.ville, prix: a.prix, surface: a.surface, url: a.url, source: a.source, raisons: a.raisons })),
  };
  const json = JSON.stringify(data).replace(/</g, '\\u003c');
  const html = fs.readFileSync(path.join(root, 'src', 'dashboard.template.html'), 'utf8').replace('/*__DATA__*/null', json);
  const out = path.join(root, 'tableau-de-bord.html');
  fs.writeFileSync(out, html);
  return out;
}

const pick = (a) => ({
  ville: a.ville, cp: a.cp, prix: a.prix, surface: a.surface, chambres: a.chambres, pieces: a.pieces,
  titre: a.titre, description: (a.description || '').slice(0, 1200), photo: a.photo,
  photos: (a.photos?.length ? a.photos : [a.photo]).filter(Boolean).slice(0, 40), datePublication: a.datePublication,
});

function lienLeboncoin(communes, c) {
  const locs = communes.map((x) => `${x.name}_${x.cp}`).join(',');
  const q = new URLSearchParams({ category: '9', real_estate_type: '1', price: `min-${c.prixMax}`, square: `${c.surfaceMin}-max`, bedrooms: `${c.chambresMin}-max`, locations: locs });
  return 'https://www.leboncoin.fr/recherche?' + q.toString();
}
