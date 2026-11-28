// Point d'entrée : node src/run.js  (option --sans-alerte pour un passage silencieux)
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { bienici, notaires, paruvendu, immozia } from './sources.js';
import { evaluer, memeBien } from './filtre.js';
import { terrainDansTexte } from './texte.js';
import { genererDashboard } from './dashboard.js';
import { envoyerAlertes } from './alertes.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const lire = (f, def) => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : def);
const cfg = lire(path.join(ROOT, 'config.json'));
// Sur le PC, les secrets sont dans secrets.json (jamais envoyé sur GitHub).
const secrets = lire(path.join(ROOT, 'secrets.json'), null);
if (secrets) {
  if (secrets.discordWebhook) cfg.alertes.discordWebhook = secrets.discordWebhook;
  if (secrets.mail) Object.assign(cfg.alertes.mail, secrets.mail);
}
// En ligne (GitHub Actions), ils viennent des « secrets » du dépôt, passés en variables d'environnement.
const env = process.env;
if (env.DISCORD_WEBHOOK) cfg.alertes.discordWebhook = env.DISCORD_WEBHOOK;
if (env.MAIL_UTILISATEUR && env.MAIL_MOT_DE_PASSE && env.MAIL_DESTINATAIRES) {
  Object.assign(cfg.alertes.mail, {
    actif: true,
    utilisateur: env.MAIL_UTILISATEUR,
    motDePasseApplication: env.MAIL_MOT_DE_PASSE,
    destinataires: env.MAIL_DESTINATAIRES.split(',').map((s) => s.trim()).filter(Boolean),
    ...(env.MAIL_SMTP_HOST && { smtpHost: env.MAIL_SMTP_HOST }),
    ...(env.MAIL_SMTP_PORT && { smtpPort: Number(env.MAIL_SMTP_PORT) }),
  });
}
cfg.depot = env.GITHUB_REPOSITORY || null;
const communes = lire(path.join(ROOT, 'communes.json'));
const FICHIER_ETAT = path.join(ROOT, 'data', 'etat.json');
fs.mkdirSync(path.dirname(FICHIER_ETAT), { recursive: true });
const etat = lire(FICHIER_ETAT, { annonces: {}, details: {}, groupesConnus: [], dernierPassage: null });
etat.debut ??= new Date().toISOString();
const sansAlerte = process.argv.includes('--sans-alerte');
const maintenant = new Date().toISOString();
const log = (...a) => console.log(new Date().toLocaleTimeString('fr-FR'), ...a);

// 1. Collecte ------------------------------------------------------------
const sources = {
  "Bien'ici": () => bienici(communes, cfg.criteres, etat.details),
  Notaires: () => notaires(communes, cfg.criteres, etat.details),
  ParuVendu: () => paruvendu(communes, cfg.criteres, etat.details),
  Immozia: () => immozia(communes, cfg.criteres, etat.details),
};
const collectees = [];
const sourcesOk = new Set();
const erreurs = [];
for (const [nom, fn] of Object.entries(sources)) {
  try {
    const r = await fn();
    collectees.push(...r);
    sourcesOk.add(nom);
    log(`${nom} : ${r.length} annonces`);
  } catch (e) {
    erreurs.push(`${nom} : ${e.message}`);
    log(`⚠ ${nom} en échec : ${e.message}`);
  }
}

// 2. Mise à jour de la mémoire -------------------------------------------
const baisses = [];
const vusCePassage = new Set();
for (const a of collectees) {
  vusCePassage.add(a.id);
  if (a.terrain == null && a.description) {
    const v = terrainDansTexte(a.description);
    if (v && v >= 50 && v < 100000) { a.terrain = v; a.terrainLuDansTexte = true; }
  }
  const ancien = etat.annonces[a.id];
  const ev = evaluer(a, cfg);
  if (!ancien) {
    etat.annonces[a.id] = { ...a, ...ev, premiereVue: maintenant, derniereVue: maintenant, actif: true, historiquePrix: [{ date: maintenant, prix: a.prix }] };
  } else {
    const hist = ancien.historiquePrix || [];
    const dernierPrix = hist.at(-1)?.prix;
    if (a.prix && dernierPrix && a.prix !== dernierPrix) {
      hist.push({ date: maintenant, prix: a.prix });
      if (a.prix < dernierPrix && ev.ok) baisses.push({ annonce: a, avant: dernierPrix });
    }
    etat.annonces[a.id] = { ...ancien, ...a, ...ev, derniereVue: maintenant, actif: true, historiquePrix: hist };
  }
}
// Les annonces disparues (seulement pour les sources qui ont répondu) passent en « retirée ».
for (const a of Object.values(etat.annonces)) {
  if (a.actif && sourcesOk.has(a.source) && !vusCePassage.has(a.id)) { a.actif = false; a.retireeLe = maintenant; }
}

// 3. Regroupement des doublons ------------------------------------------
const retenues = Object.values(etat.annonces).filter((a) => a.ok && a.actif);
// Une annonce ne rejoint un groupe que si elle ressemble à TOUTES ses annonces
// (évite les chaînes 280 k ≈ 295 k ≈ 299 k qui mélangeraient des maisons différentes).
const groupes = [];
for (const a of [...retenues].sort((x, y) => x.prix - y.prix)) {
  const g = groupes.find((grp) => grp.every((b) => memeBien(a, b)));
  if (g) g.push(a); else groupes.push([a]);
}
const biens = groupes.map((annonces) => {
  annonces.sort((x, y) => x.prix - y.prix);
  const p = annonces[0];
  const premiereVue = annonces.map((a) => a.premiereVue).sort()[0];
  return {
    cle: annonces.map((a) => a.id).sort().join('|'),
    ids: annonces.map((a) => a.id),
    principale: p,
    annonces,
    premiereVue,
    alertes: [...new Set(annonces.flatMap((a) => a.alertes))],
    terrain: annonces.find((a) => a.terrain)?.terrain ?? null,
    dpe: annonces.find((a) => a.dpe)?.dpe ?? null,
    // Vue uniquement via les copies LeBonCoin d'Immozia : souvent expirée, invérifiable (LBC bloque les robots)
    nonVerifiable: annonces.every((a) => a.source === 'Immozia' && a.siteOrigine === 'leboncoin.fr'),
  };
});

// 4. Nouveautés = bien dont aucune annonce n'avait encore été signalée --------
const dejaSignales = new Set(etat.groupesConnus);
const premierPassage = etat.dernierPassage === null;
const nouveaux = biens.filter((b) => !b.nonVerifiable && !b.ids.some((id) => dejaSignales.has(id)));
for (const b of biens) if (!b.nonVerifiable) for (const id of b.ids) dejaSignales.add(id);
etat.groupesConnus = [...dejaSignales];
etat.dernierPassage = maintenant;
for (const b of nouveaux) b.nouveau = true;

log(`${biens.filter((b) => !b.nonVerifiable).length} biens retenus + ${biens.filter((b) => b.nonVerifiable).length} LBC non vérifiés, ${biens.length} au total (${retenues.length} annonces), ${nouveaux.length} nouveaux, ${baisses.length} baisses de prix`);

// 5. Sorties --------------------------------------------------------------
fs.writeFileSync(FICHIER_ETAT, JSON.stringify(etat));
const exclues = Object.values(etat.annonces).filter((a) => !a.ok && a.actif);
const fichierDash = genererDashboard({ biens, exclues, erreurs, maintenant, debut: etat.debut, cfg }, ROOT);
log(`Tableau de bord : ${fichierDash}`);

if (!sansAlerte) {
  // Au tout premier passage, on n'inonde pas Discord : un simple récapitulatif.
  await envoyerAlertes({ nouveaux, baisses, erreurs, premierPassage, total: biens.length }, cfg, log);
}
