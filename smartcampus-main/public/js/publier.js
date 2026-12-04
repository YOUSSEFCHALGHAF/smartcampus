// SMARTC-8 : page « Proposer un trajet »
const formulaire = document.getElementById('form-publier');
const caseRegulier = document.getElementById('regulier');
const zoneJours = document.getElementById('jours');
const zoneErreur = document.getElementById('erreur');
const zoneSucces = document.getElementById('succes');
const bouton = document.getElementById('btn-publier');

caseRegulier.addEventListener('change', () => { zoneJours.hidden = !caseRegulier.checked; });

formulaire.addEventListener('submit', async (e) => {
  e.preventDefault();
  zoneErreur.textContent = '';
  zoneSucces.textContent = '';
  bouton.disabled = true;
  const v = (id) => document.getElementById(id).value;
  try {
    const resultat = await api('/api/trajets', {
      method: 'POST',
      body: JSON.stringify({
        depart: v('depart'),
        arrivee: v('arrivee'),
        // Date + heure locales -> instant précis envoyé au serveur
        dateDepart: new Date(`${v('date')}T${v('heure')}`).toISOString(),
        places: Number(v('places')),
        distanceKm: v('distanceKm') || undefined,
        regulier: caseRegulier.checked,
        jours: [...zoneJours.querySelectorAll('input:checked')].map((c) => Number(c.value)),
      }),
    });
    zoneSucces.textContent = resultat.message; // CA1 / CA3
    formulaire.reset();
    zoneJours.hidden = true;
  } catch (err) {
    zoneErreur.textContent = err.message; // CA2
    if (err.donnees && err.donnees.redirect) {
      zoneErreur.append(' ', creer('a', { href: err.donnees.redirect, textContent: 'Renseigner mon véhicule' }));
    }
  } finally {
    bouton.disabled = false;
  }
});

pageProtegee().catch(() => {});
