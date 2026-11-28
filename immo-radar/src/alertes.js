// Alertes Discord (webhook) et mail (SMTP, ex. Gmail avec mot de passe d'application).
import nodemailer from 'nodemailer';

const euros = (n) => (n == null ? '?' : n.toLocaleString('fr-FR') + ' €');
const ligne = (a, terrain, dpe) =>
  `${a.surface ?? '?'} m² · ${a.chambres ?? '?'} ch. · terrain ${terrain ?? a.terrain ?? '?'} m² · DPE ${dpe ?? a.dpe ?? '?'}`;

function decrireBien(b, budgetCible) {
  const a = b.principale;
  const tag = a.prix > budgetCible ? ' (à négocier)' : '';
  return {
    titre: `${a.ville} — ${euros(a.prix)}${tag}`,
    detail: ligne(a, b.terrain, b.dpe),
    liens: b.annonces.map((x) => ({ source: x.siteOrigine ? `${x.source} › ${x.siteOrigine}` : x.source, url: x.lienOrigine || x.url, prix: x.prix })),
    alertes: b.alertes,
    photo: a.photo,
  };
}

export async function envoyerAlertes({ nouveaux, baisses, erreurs, premierPassage, total }, cfg, log) {
  const budget = cfg.criteres.budgetCible;
  const items = nouveaux.map((b) => decrireBien(b, budget));
  const items2 = cfg.alertes.alerterBaissesDePrix ? baisses : [];
  if (!premierPassage && !items.length && !items2.length && !erreurs.length) { log('Rien de nouveau, pas d\'alerte.'); return; }

  // ------------------------------------------------ Discord
  const hook = cfg.alertes.discordWebhook;
  if (hook) {
    const messages = [];
    if (premierPassage) {
      messages.push({ content: `🏡 **Radar immo activé !** ${total} maisons correspondent déjà à vos critères — tout est dans le tableau de bord. Je ne vous signalerai désormais que les nouvelles annonces et les baisses de prix.` });
    } else {
      const embeds = items.map((it) => ({
        title: '🆕 ' + it.titre,
        url: it.liens[0].url,
        description: it.detail + '\n' + it.liens.map((l) => `[${l.source} · ${euros(l.prix)}](${l.url})`).join(' · ') +
          (it.alertes.length ? '\n⚠️ À vérifier : ' + it.alertes.join(', ') : ''),
        thumbnail: it.photo ? { url: it.photo } : undefined,
        color: 0x2e7d32,
      }));
      for (const { annonce: a, avant } of items2)
        embeds.push({ title: `📉 Baisse de prix — ${a.ville}`, url: a.url, color: 0xe65100,
          description: `${euros(avant)} → **${euros(a.prix)}** (${a.source})\n${ligne(a)}` });
      for (let i = 0; i < embeds.length; i += 10) messages.push({ embeds: embeds.slice(i, i + 10) });
    }
    if (erreurs.length) messages.push({ content: '⚠️ Sources en échec : ' + erreurs.join(' | ') });
    for (const m of messages) {
      const r = await fetch(hook, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'Radar Immo', ...m }) });
      if (!r.ok) log('⚠ Discord a refusé le message :', r.status, await r.text());
      await new Promise((res) => setTimeout(res, 600));
    }
    log(`Discord : ${messages.length} message(s) envoyé(s)`);
  }

  // ------------------------------------------------ Mail
  const m = cfg.alertes.mail;
  if (m?.actif && m.utilisateur && m.motDePasseApplication && m.destinataires?.length) {
    if (!items.length && !items2.length && !premierPassage) return;
    const html = `
      <div style="font-family:Arial,sans-serif;max-width:640px">
      ${premierPassage ? `<p><b>Radar immo activé !</b> ${total} maisons correspondent déjà à vos critères (voir le tableau de bord). Vous ne recevrez désormais que les nouveautés.</p>` : ''}
      ${items.map((it) => `
        <div style="border:1px solid #ddd;border-radius:8px;padding:12px;margin:12px 0;display:flex;gap:12px">
          ${it.photo ? `<img src="${it.photo}" width="140" style="border-radius:6px;object-fit:cover">` : ''}
          <div><b>🆕 ${it.titre}</b><br>${it.detail}<br>
          ${it.liens.map((l) => `<a href="${l.url}">${l.source} · ${euros(l.prix)}</a>`).join(' · ')}
          ${it.alertes.length ? `<br><span style="color:#b26a00">⚠️ À vérifier : ${it.alertes.join(', ')}</span>` : ''}</div>
        </div>`).join('')}
      ${items2.map(({ annonce: a, avant }) => `<p>📉 <b>Baisse de prix — ${a.ville}</b> : ${euros(avant)} → <b>${euros(a.prix)}</b> · <a href="${a.url}">${a.source}</a></p>`).join('')}
      </div>`;
    const t = nodemailer.createTransport({ host: m.smtpHost, port: m.smtpPort, secure: m.smtpPort === 465, auth: { user: m.utilisateur, pass: m.motDePasseApplication } });
    const sujet = premierPassage ? `🏡 Radar immo activé — ${total} maisons` : `🏡 ${items.length} nouvelle(s) maison(s)${items2.length ? ` + ${items2.length} baisse(s) de prix` : ''}`;
    try {
      await t.sendMail({ from: `Radar Immo <${m.utilisateur}>`, to: m.destinataires.join(', '), subject: sujet, html });
      log('Mail envoyé à', m.destinataires.length, 'destinataire(s)');
    } catch (e) { log('⚠ Mail en échec :', e.message); }
  }
}
