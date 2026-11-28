// Applique les critères. Renvoie { ok, raisons (exclusion), alertes (à vérifier) }.
const norm = (s) => (s || '').toLowerCase().replace(/\s+/g, ' ');

export function evaluer(a, cfg) {
  const c = cfg.criteres;
  const raisons = [];
  const alertes = [];
  const texte = norm(a.titre + ' ' + a.description);

  if (a.prix == null || a.prix > c.prixMax) raisons.push('prix');
  if (a.surface != null && a.surface < c.surfaceMin) raisons.push('surface');
  if (a.surface == null) alertes.push('surface non indiquée');

  if (a.chambres != null) {
    if (a.chambres < c.chambresMin) raisons.push('chambres');
  } else if (a.pieces != null) {
    if (a.pieces < c.chambresMin + 1) raisons.push('pièces');
    else alertes.push('nb de chambres non indiqué');
  }

  if (a.terrainLuDansTexte) alertes.push('terrain lu dans la description');
  if (a.terrain != null) {
    if (a.terrain < c.terrainMin) raisons.push('terrain');
  } else alertes.push('terrain non indiqué');

  if (a.dpe) {
    if (!c.dpeAcceptes.includes(a.dpe)) raisons.push('DPE ' + a.dpe);
  } else alertes.push('DPE non indiqué');

  if (a.viager) raisons.push('viager');
  // Immozia garde des annonces expirées : une annonce LeBonCoin non renouvelée meurt au bout de 60 jours.
  if (a.source === 'Immozia' && a.derniereActivite) {
    const age = (Date.now() - new Date(a.derniereActivite)) / 864e5;
    const lbc = a.siteOrigine === 'leboncoin.fr';
    const max = lbc ? (c.ageMaxLeboncoin ?? 35) : (c.ageMaxAutres ?? 120);
    if (age > max) raisons.push('annonce probablement expirée (' + Math.round(age) + ' j)');
    else if (age > (lbc ? 21 : max * 0.75)) alertes.push('publiée il y a ' + Math.round(age) + ' j, lien peut-être expiré');
  }
  // Constructeurs (offres « terrain + maison à construire ») repérés par le nom de l'annonceur
  const annonceur = norm(a.agence);
  if (annonceur && (/^maisons\s|construct|\bccmi\b/.test(annonceur) ||
      (cfg.annonceursExclus || []).some((n) => annonceur.includes(norm(n))))) raisons.push('constructeur (' + a.agence + ')');
  if (a.aConstruire) raisons.push('à construire');
  if (a.neuf) raisons.push('neuf / sur plan');
  if (a.enchere) alertes.push('vente aux enchères (prix = mise à prix)');

  for (const m of cfg.motsExclus) if (texte.includes(norm(m))) { raisons.push(`« ${m} »`); break; }
  for (const m of cfg.motsAVerifier) if (texte.includes(norm(m))) alertes.push(`« ${m} »`);

  return { ok: raisons.length === 0, raisons, alertes };
}

// Doublons entre sources : même commune, surface à ±3 m², prix à ±6 %, terrain cohérent.
export function memeBien(a, b) {
  if (a.id === b.id) return false;
  if ((a.insee && b.insee && a.insee !== b.insee) || (!a.insee || !b.insee) && norm(a.ville) !== norm(b.ville)) return false;
  if (a.surface == null || b.surface == null || Math.abs(a.surface - b.surface) > 3) return false;
  if (Math.abs(a.prix - b.prix) / Math.max(a.prix, b.prix) > 0.06) return false;
  if (a.terrain && b.terrain && Math.abs(a.terrain - b.terrain) / Math.max(a.terrain, b.terrain) > 0.1) return false;
  return true;
}
