// SMARTC-9 : page « Rechercher un trajet »  +  SMARTC-10 : bouton « Réserver »
const formulaire = document.getElementById('form-recherche');
const liste = document.getElementById('resultats');
const zoneSuggestion = document.getElementById('suggestion');
const boutonElargir = document.getElementById('btn-elargir');
const zoneErreur = document.getElementById('erreur');
const zoneSucces = document.getElementById('succes');
const CHAMPS = ['depart', 'arrivee', 'date', 'heure'];

async function rechercher(tolerance) {
  zoneErreur.textContent = '';
  zoneSucces.textContent = '';
  const params = new URLSearchParams();
  CHAMPS.forEach((c) => { const v = document.getElementById(c).value.trim(); if (v) params.set(c, v); });
  if (tolerance) params.set('tolerance', tolerance);

  try {
    const { trajets, suggestion } = await api(`/api/trajets?${params}`);
    afficher(trajets);
    zoneSuggestion.hidden = !suggestion;
    zoneSuggestion.textContent = suggestion ? suggestion.message : '';
    boutonElargir.hidden = !(suggestion && suggestion.tolerance); // CA2
  } catch (err) {
    zoneErreur.textContent = err.message;
  }
}

function afficher(trajets) {
  liste.replaceChildren();
  if (!trajets.length) {
    liste.append(creer('li', { className: 'vide', textContent: 'Aucun trajet.' }));
    return;
  }
  trajets.forEach((t) => {
    const bouton = creer('button', { textContent: 'Réserver' });
    bouton.addEventListener('click', async () => {
      bouton.disabled = true;
      zoneErreur.textContent = '';
      try {
        const r = await api(`/api/trajets/${t.id}/reservations`, { method: 'POST' });
        zoneSucces.textContent = r.message; // SMARTC-10 CA1
        bouton.textContent = 'Demande envoyée';
      } catch (err) {
        zoneErreur.textContent = err.message; // SMARTC-10 CA2 : créneau déjà pris
        bouton.disabled = false;
      }
    });
    liste.append(
      creer(
        'li',
        {},
        creer(
          'div',
          {},
          creer('strong', { textContent: `${formaterDate(t.dateDepart)} · ${t.depart} → ${t.arrivee}` }),
          creer('div', {
            className: 'meta',
            textContent: `Conducteur : ${t.conducteur.prenom} · ${t.placesDisponibles} place(s) restante(s) · note : ${t.conducteur.noteMoyenne ?? 'pas encore notée'}`,
          })
        ),
        bouton
      )
    );
  });
}

formulaire.addEventListener('submit', (e) => { e.preventDefault(); rechercher(); });
boutonElargir.addEventListener('click', () => rechercher(60));

// Lien reçu après un refus (SMARTC-11) : la recherche est pré-remplie
pageProtegee()
  .then(() => {
    const url = new URLSearchParams(window.location.search);
    CHAMPS.forEach((c) => { if (url.get(c)) document.getElementById(c).value = url.get(c); });
    if (url.get('depart') || url.get('arrivee')) rechercher();
  })
  .catch(() => {});
