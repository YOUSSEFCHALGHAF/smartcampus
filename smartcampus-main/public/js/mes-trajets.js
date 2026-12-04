// SMARTC-11 : demandes reçues (accepter / refuser)  +  SMARTC-10 : mes réservations
const zoneConduits = document.getElementById('conduits');
const listeReservations = document.getElementById('reservations');
const zoneErreur = document.getElementById('erreur');

function boutonAction(libelle, classe, url, methode = 'PATCH') {
  const b = creer('button', { textContent: libelle, className: classe });
  b.addEventListener('click', async () => {
    b.disabled = true;
    zoneErreur.textContent = '';
    try {
      const resultat = await api(url, { method: methode });
      if (resultat.message) zoneErreur.textContent = resultat.message;
      await charger();
    } catch (err) {
      zoneErreur.textContent = err.message;
      b.disabled = false;
    }
  });
  return b;
}

async function chargerConduits() {
  const { trajets } = await api('/api/trajets/mes');
  zoneConduits.replaceChildren();
  if (!trajets.length) {
    zoneConduits.append(creer('p', { className: 'vide' }, 'Aucun trajet proposé. ', creer('a', { href: '/publier.html', textContent: 'Proposer un trajet' })));
    return;
  }
  trajets.forEach((t) => {
    const demandes = creer('ul', { className: 'liste' });
    if (!t.reservations.length) demandes.append(creer('li', { className: 'vide meta', textContent: 'Aucune demande pour le moment.' }));
    t.reservations.forEach((r) => {
      const actions = r.statut === 'EN_ATTENTE'
        ? creer('div', { className: 'actions' },
          boutonAction('Accepter', '', `/api/reservations/${r.id}/accepter`),
          boutonAction('Refuser', 'danger', `/api/reservations/${r.id}/refuser`))
        : null;
      demandes.append(creer('li', {},
        creer('div', {},
          creer('span', { textContent: `${r.passager.prenom} ${r.passager.nom} ` }),
          pastilleStatut(r.statut),
          r.passager.telephone ? creer('div', { className: 'meta', textContent: `Téléphone : ${r.passager.telephone}` }) : null),
        actions));
    });
    zoneConduits.append(creer('div', { style: 'margin-bottom:1rem' },
      creer('strong', { textContent: `${formaterDate(t.dateDepart)} · ${t.depart} → ${t.arrivee} ` }),
      pastilleStatut(t.statut),
      creer('div', { className: 'meta', textContent: `${t.placesDisponibles} / ${t.placesTotal} place(s) libre(s)` }),
      demandes));
  });
}

async function chargerReservations() {
  const { reservations } = await api('/api/reservations/mes');
  listeReservations.replaceChildren();
  if (!reservations.length) {
    listeReservations.append(creer('li', { className: 'vide' }, 'Aucune réservation. ', creer('a', { href: '/recherche.html', textContent: 'Rechercher un trajet' })));
    return;
  }
  reservations.forEach((r) => {
    const c = r.trajet.conducteur;
    listeReservations.append(creer('li', {},
      creer('div', {},
        creer('strong', { textContent: `${formaterDate(r.trajet.dateDepart)} · ${r.trajet.depart} → ${r.trajet.arrivee}` }),
        creer('div', { className: 'meta', textContent: `Conducteur : ${c.prenom} ${c.nom}${c.telephone ? ` · ${c.telephone}` : ''}` })),
      creer('div', { className: 'actions' }, pastilleStatut(r.statut), ...actionsReservation(r))));
  });
}

/** SMARTC-20 : confirmer un trajet terminé (+15 points) */
function actionsReservation(r) {
  const fin = new Date(r.trajet.dateDepart).getTime() + (r.trajet.dureeMinutes || 60) * 60000;
  const actions = [];
  if (r.statut === 'CONFIRMEE' && fin <= Date.now() && !r.trajetConfirmeLe) {
    actions.push(boutonAction('Confirmer le trajet', '', `/api/reservations/${r.id}/confirmer-trajet`, 'POST'));
  }
  return actions;
}

async function charger() {
  await Promise.all([chargerConduits(), chargerReservations()]);
}

pageProtegee().then(charger).catch(() => {});
