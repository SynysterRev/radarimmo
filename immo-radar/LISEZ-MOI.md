# 🏡 Radar Immo

Ce programme cherche les maisons à vendre dans vos 29 communes du nord-est de Montpellier. Il regroupe les annonces en double, garde l'historique des prix et vous prévient sur Discord ou par mail **uniquement** quand une nouvelle maison apparaît ou qu'un prix baisse.

## Ce qu'il fouille
| Source | Comment |
|---|---|
| **Bien'ici** | Automatique. Reprend la grande majorité des agences (Orpi, Century 21, IAD, Safti, Capifrance, Laforêt…) |
| **Notaires de France** | Automatique |
| **ParuVendu** | Automatique (agences + particuliers) |
| LeBonCoin, SeLoger, PAP, Figaro Immo, Ouest-France Immo | Ces sites bloquent les robots. Créez une alerte mail sur chacun (les boutons sont en bas du tableau de bord) |

Une même maison publiée sur plusieurs sites n'apparaît qu'une fois, avec un lien vers chaque annonce et son prix. C'est pratique pour repérer les écarts de prix entre agences.

## Critères appliqués (modifiables dans `config.json`)
- Maison, prix ≤ **370 000 €**. Au-dessus de 330 000 €, l'annonce est marquée « à négocier ».
- ≥ 80 m², ≥ 3 chambres, terrain ≥ 200 m², DPE A à D.
- Exclus : neuf, à construire, CCMI, viager, maison mitoyenne des deux côtés.
- Signalé « à vérifier » : DPE ou terrain non indiqué, maison de village, mention « mitoyen », etc.

Un DPE ou un terrain absent de l'annonce ne l'exclut pas : elle reste affichée, avec un ⚠️.

## Utilisation
- **`Lancer-maintenant.cmd`** (double-clic) : ouvre le tableau de bord sur http://localhost:8765. Le bouton **🔄 Relancer la recherche** met tout à jour (environ 1 minute, plus long au premier passage). Fermer la fenêtre noire arrête le tableau de bord.
- **Tableau de bord** : on peut y filtrer, trier (y compris par date de mise en ligne), faire défiler toutes les photos d'une annonce (clic sur une photo pour le plein écran, flèches du clavier), mettre des favoris ★, masquer des annonces ✕ et prendre des notes. Les favoris, annonces masquées et notes sont enregistrés dans le navigateur.
- **Automatique** : lancez une fois `installer-tache.ps1` (clic droit > Exécuter avec PowerShell). Le radar tournera toutes les 2 h tant que le PC est allumé, et rattrapera son retard au réveil.

## Version en ligne (GitHub)
Le radar tourne sur GitHub toutes les 2 h, de 6 h à 22 h, même PC éteint. Le tableau de bord est publié à l'adresse `https://<compte>.github.io/<dépôt>/`, à ouvrir sur le téléphone ou le PC.
- **Relancer à la main** : bouton 🔄 de la page, ou onglet *Actions*, *Radar Immo*, *Run workflow*. La page se met à jour environ 5 minutes après.
- **Favoris, masquées et notes** : enregistrés dans chaque navigateur, donc pas partagés entre vous deux.
- ⚠️ N'installez pas en plus la tâche Windows : vous recevriez chaque alerte deux fois.
- La page est publique, mais son adresse n'est indexée nulle part. Elle ne contient que des annonces déjà publiques.

### Déclenchement fiable (cron-job.org)
L'horloge de GitHub saute souvent des passages. Un service gratuit peut lancer le radar à heure fixe :

1. **Jeton GitHub** : sur https://github.com/settings/personal-access-tokens/new, créez un jeton *fine-grained*.
   - *Repository access* : **Only select repositories**, puis `radarimmo`.
   - *Permissions* : **Actions : Read and write**, et rien d'autre.
   - *Expiration* : 1 an. Copiez le jeton (`github_pat_…`).
2. **cron-job.org** : créez un compte, puis *Create cronjob*.
   - **URL** : `https://api.github.com/repos/SynysterRev/radarimmo/actions/workflows/radar.yml/dispatches`
   - **Planification** : toutes les heures, de 6 h à 23 h, fuseau Europe/Paris.
   - Onglet *Advanced* :
     - méthode **POST** ;
     - corps `{"ref":"main"}` ;
     - en-têtes `Authorization: Bearer github_pat_…`, `Accept: application/vnd.github+json` et `X-GitHub-Api-Version: 2022-11-28`.
   - Faites *Test run* : la réponse attendue est **204**, et un passage apparaît dans l'onglet *Actions*.

Le jeton ne peut que lancer le radar, rien d'autre. Ne le mettez jamais dans les fichiers du dépôt.

## Activer les alertes
Les secrets (webhook Discord, mot de passe mail) ne vont **jamais** dans `config.json`, qui est public sur GitHub.

- **Sur le PC** : copiez `secrets.exemple.json` en `secrets.json` et remplissez-le. Ce fichier n'est jamais envoyé sur GitHub.
- **En ligne** : sur GitHub, ouvrez *Settings*, *Secrets and variables*, *Actions*, puis *New repository secret* pour chacun :

| Nom du secret | Valeur |
|---|---|
| `DISCORD_WEBHOOK` | l'URL du webhook (Discord : paramètres du salon > Intégrations > Webhooks > Nouveau webhook) |
| `MAIL_UTILISATEUR` | l'adresse qui envoie |
| `MAIL_MOT_DE_PASSE` | son mot de passe (d'application pour Gmail, Yahoo et iCloud) |
| `MAIL_DESTINATAIRES` | les adresses séparées par des virgules |
| `MAIL_SMTP_HOST` / `MAIL_SMTP_PORT` | seulement si ce n'est pas Gmail (voir le tableau ci-dessous) |

**Serveurs mail**
N'importe quelle messagerie qui propose le SMTP fonctionne. Seuls `smtpHost` et `smtpPort` changent :

| Messagerie | smtpHost | smtpPort | Mot de passe |
|---|---|---|---|
| Gmail | smtp.gmail.com | 465 | mot de passe d'application (voir ci-dessous) |
| Orange | smtp.orange.fr | 465 | mot de passe du compte |
| SFR | smtp.sfr.fr | 465 | mot de passe du compte |
| Free | smtp.free.fr | 465 | mot de passe du compte |
| Yahoo | smtp.mail.yahoo.com | 465 | mot de passe d'application |
| iCloud | smtp.mail.me.com | 587 | mot de passe d'application |
| Nom de domaine perso (OVH, Gandi, o2switch…) | le serveur SMTP indiqué par l'hébergeur | 465 | mot de passe de la boîte |

Outlook/Hotmail : Microsoft bloque de plus en plus ce type de connexion. Si ça échoue, prenez une autre boîte ou contentez-vous de Discord.

**Gmail** : activez la validation en deux étapes, puis créez un mot de passe d'application sur https://myaccount.google.com/apppasswords.

## Fichiers
- `communes.json` : les communes et leurs identifiants Bien'ici.
- `data/etat.json` : la mémoire du radar (annonces vues, historique des prix). Supprimez-le pour repartir de zéro.
- `data/journal.txt` : le journal des passages automatiques.
