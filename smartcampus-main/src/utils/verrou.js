// Verrou en mémoire : les actions qui portent la même clé s'exécutent l'une après l'autre.
// Utilisé là où « vérifier puis écrire » ne doit jamais être entrelacé (quotas, soldes, créneaux).
// Suffisant pour un serveur Node unique ; avec plusieurs serveurs, il faudrait un verrou en base.
const verrous = new Map();

function avecVerrou(cle, action) {
  const precedent = verrous.get(cle) || Promise.resolve();
  const suivant = precedent.catch(() => {}).then(action);
  verrous.set(cle, suivant);
  suivant
    .finally(() => {
      if (verrous.get(cle) === suivant) verrous.delete(cle);
    })
    .catch(() => {});
  return suivant;
}

module.exports = { avecVerrou };
