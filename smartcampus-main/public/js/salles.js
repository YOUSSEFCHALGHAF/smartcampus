// SMARTC-16 (liste), SMARTC-17 (temps réel), SMARTC-18 (réservation)
const listeSalles = document.getElementById('salles');
const champCapacite = document.getElementById('capaciteMin');
const champDate = document.getElementById('date');
const zone = document.getElementById('zone-reservation');
const formulaire = document.getElementById('form-reservation');
const zoneErreur = document.getElementById('erreur');
const zoneProposition = document.getElementById('proposition');
const zoneResultat = document.getElementById('resultat');
let salleChoisie = null;
let pastilles = new Map(); // id de salle -> pastille de statut (mise à jour en direct)

champDate.value = jourAujourdhui();
champDate.min = jourAujourdhui();

function ligneSalle(s) {
  const pastille = pastilleStatut(s.statut);
  pastilles.set(s.id, pastille);
  const equipements = creer('div', { className: 'equipements' });
  s.equipements.forEach((e, i) => {
    if (i) equipements.append(' · ');
    equipements.append(creer('span', {
      className: e.etat === 'EN_PANNE' ? 'panne' : '',
      textContent: e.etat === 'EN_PANNE' ? `${e.nom} (en panne)` : e.nom,
    }));
  });
  const bouton = creer('button', { textContent: 'Réserver' });
  bouton.addEventListener('click', () => ouvrir(s));
  return creer('li', {},
    creer('div', {},
      creer('strong', { textContent: `${s.nom} ` }), pastille,
      creer('div', { className: 'meta', textContent: `${s.batiment} · ${s.capacite} places` }),
      equipements),
    bouton);
}

async function chargerSalles() {
  const params = champCapacite.value ? `?capaciteMin=${encodeURIComponent(champCapacite.value)}` : '';
  const { salles } = await api(`/api/salles${params}`);
  pastilles = new Map();
  listeSalles.replaceChildren(...(salles.length ? salles.map(ligneSalle) : [creer('li', { className: 'vide', textContent: 'Aucune salle ne correspond.' })]));
}

// SMARTC-17 CA1 : rafraîchissement du statut toutes les 3 secondes (capteur -> écran < 5 s)
async function rafraichirStatuts() {
  try {
    const { salles } = await api(`/api/salles${champCapacite.value ? `?capaciteMin=${encodeURIComponent(champCapacite.value)}` : ''}`);
    salles.forEach((s) => {
      const p = pastilles.get(s.id);
      if (p) { p.className = `statut ${s.statut}`; p.textContent = LIBELLES_STATUT[s.statut]; }
    });
  } catch { /* on réessaie au prochain tour */ }
}

async function ouvrir(salle) {
  salleChoisie = salle;
  zone.hidden = false;
  zoneErreur.textContent = '';
  zoneProposition.replaceChildren();
  zoneResultat.replaceChildren();
  document.getElementById('titre-reservation').textContent = `Réserver la salle ${salle.nom}`;
  await chargerPlanning();
  zone.scrollIntoView({ behavior: 'smooth' });
}

// SMARTC-17 CA2 : créneaux déjà réservés de la journée
async function chargerPlanning() {
  const { creneaux } = await api(`/api/salles/${salleChoisie.id}/planning?date=${champDate.value}`);
  document.getElementById('planning').textContent = creneaux.length
    ? `Déjà réservé ce jour : ${creneaux.map((c) => `${heureLocale(c.debut)}–${heureLocale(c.fin)}`).join(', ')}`
    : 'Aucune réservation ce jour.';
}

async function reserver(debut, fin) {
  zoneErreur.textContent = '';
  zoneProposition.replaceChildren();
  try {
    const { message, reservation } = await api(`/api/salles/${salleChoisie.id}/reservations`, {
      method: 'POST',
      body: JSON.stringify({ debut: debut.toISOString(), fin: fin.toISOString() }),
    });
    // CA1 : confirmation + QR code
    zoneResultat.replaceChildren(
      creer('p', { className: 'succes', textContent: `${message} ${heureLocale(reservation.debut)}–${heureLocale(reservation.fin)}` }),
      creer('img', { className: 'qr', src: reservation.qrCode, alt: 'QR code de check-in' }),
      creer('p', { className: 'meta' }, 'Retrouvez ce QR code dans ', creer('a', { href: '/mes-salles.html', textContent: 'Mes salles' }), '.'));
    chargerPlanning().catch(() => {});
  } catch (err) {
    zoneErreur.textContent = err.message; // CA2 : limites ; CA3 : conflit
    const proches = (err.donnees && err.donnees.creneauxProches) || [];
    proches.forEach((c) => {
      const b = creer('button', { className: 'secondaire', textContent: `${heureLocale(c.debut)}–${heureLocale(c.fin)}` });
      b.style.marginRight = '.5rem';
      b.addEventListener('click', () => reserver(new Date(c.debut), new Date(c.fin)));
      zoneProposition.append(b);
    });
  }
}

formulaire.addEventListener('submit', (e) => {
  e.preventDefault();
  const debut = new Date(`${champDate.value}T${document.getElementById('heure').value}`);
  const fin = new Date(debut.getTime() + Number(document.getElementById('duree').value) * 60000);
  reserver(debut, fin);
});
document.getElementById('btn-fermer').addEventListener('click', () => { zone.hidden = true; });
champCapacite.addEventListener('change', () => chargerSalles().catch(() => {}));
champDate.addEventListener('change', () => { if (salleChoisie && !zone.hidden) ouvrir(salleChoisie).catch(() => {}); });

pageProtegee()
  .then(chargerSalles)
  .then(() => setInterval(rafraichirStatuts, 3000))
  .catch(() => {});
