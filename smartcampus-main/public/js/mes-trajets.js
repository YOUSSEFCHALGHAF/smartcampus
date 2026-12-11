// Fichier : public/js/mes-trajets.js
// SMARTC-11 : demandes reçues (accepter / refuser)  +  SMARTC-10 : mes réservations
// SMARTC-15 : annuler un trajet (conducteur) ou une réservation (passager)
const zoneConduits = document.getElementById('conduits');
const listeReservations = document.getElementById('reservations');
const zoneErreur = document.getElementById('erreur');

// SMARTC-15 / RG-MOB-05 : à 2 heures ou moins du départ, l'annulation est tardive (-10 points)
const DELAI_ANNULATION_GRATUITE_MS = 2 * 60 * 60 * 1000;
const estTardive = (dateDepart) => new Date(dateDepart).getTime() - Date.now() <= DELAI_ANNULATION_GRATUITE_MS;
const estAVenir = (dateDepart) => new Date(dateDepart).getTime() > Date.now();
const AVERTISSEMENT_TARDIF =
  'Le départ est dans moins de 2 heures : cette annulation est tardive et vous perdrez 10 points verts.\n' +
  'À la 4e annulation tardive en 30 jours, votre compte est suspendu 7 jours.\n\nAnnuler quand même ?';

// confirmation (SMARTC-15) : question posée avant l'action ; si l'utilisateur répond « Annuler », rien n'est envoyé
function boutonAction(libelle, classe, url, methode = 'PATCH', confirmation = null) {
  const b = creer('button', { textContent: libelle, className: classe });
  b.addEventListener('click', async () => {
    if (confirmation && !window.confirm(confirmation)) return;
    b.disabled = true;
    zoneErreur.textContent = '';
    try {
      const resultat = await api(url, { method: methode });
      // message de réussite : en vert (classe .succes), pas en rouge comme une erreur
      zoneErreur.className = 'succes';
      if (resultat.message) zoneErreur.textContent = resultat.message;
      await charger();
    } catch (err) {
      zoneErreur.className = 'erreur';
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
    // SMARTC-15 CA3 : le conducteur peut annuler son trajet tant qu'il n'est pas parti
    const annulerTrajet = t.statut === 'OUVERT' && estAVenir(t.dateDepart)
      ? boutonAction('Annuler le trajet', 'danger', `/api/trajets/${t.id}/annuler`, 'PATCH',
        estTardive(t.dateDepart)
          ? AVERTISSEMENT_TARDIF
          : 'Annuler ce trajet ? Toutes les réservations seront annulées et les passagers prévenus.')
      : null;
    zoneConduits.append(creer('div', { style: 'margin-bottom:1rem' },
      creer('strong', { textContent: `${formaterDate(t.dateDepart)} · ${t.depart} → ${t.arrivee} ` }),
      pastilleStatut(t.statut),
      annulerTrajet,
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

/** SMARTC-20 : confirmer un trajet terminé (+15 points)  +  SMARTC-15 : annuler la réservation */
function actionsReservation(r) {
  const fin = new Date(r.trajet.dateDepart).getTime() + (r.trajet.dureeMinutes || 60) * 60000;
  const actions = [];
  if (r.statut === 'CONFIRMEE' && fin <= Date.now() && !r.trajetConfirmeLe) {
    actions.push(boutonAction('Confirmer le trajet', '', `/api/reservations/${r.id}/confirmer-trajet`, 'POST'));
  }
  // SMARTC-15 : une réservation en attente ou confirmée peut être annulée avant le départ.
  // Seule une place CONFIRMEE peut coûter des points (CA2).
  if (['EN_ATTENTE', 'CONFIRMEE'].includes(r.statut) && estAVenir(r.trajet.dateDepart)) {
    actions.push(boutonAction('Annuler', 'danger', `/api/reservations/${r.id}/annuler`, 'PATCH',
      r.statut === 'CONFIRMEE' && estTardive(r.trajet.dateDepart)
        ? AVERTISSEMENT_TARDIF
        : 'Annuler cette réservation ? Le conducteur sera prévenu.'));
  }
  return actions;
}

async function charger() {
  await Promise.all([chargerConduits(), chargerReservations()]);
}

pageProtegee().then(charger).catch(() => {});