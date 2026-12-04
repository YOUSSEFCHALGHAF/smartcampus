# Sprint 1 – Module Mobilité Verte : plan de test

Tickets : **SMARTC-12** profil et véhicule · **SMARTC-8** publier un trajet · **SMARTC-9** rechercher un trajet · **SMARTC-10** réserver une place · **SMARTC-11** accepter ou refuser une demande.

Résultat : `npm test` → **9 suites, 108 tests au vert**, couverture des lignes ≈ 98 %.

## API ajoutée (toutes les routes demandent le jeton)

| Méthode | URL | Ticket | Rôle |
|---|---|---|---|
| GET / PUT | `/api/profil` | SMARTC-12 | Lire / modifier son profil (nom, prénom, téléphone, photo, préférences) |
| PUT | `/api/profil/vehicule` | SMARTC-12 | Enregistrer son véhicule (marque, couleur, immatriculation obligatoires) |
| GET | `/api/profil/utilisateurs/:id` | SMARTC-12 | Profil public (téléphone seulement après un trajet confirmé) |
| POST | `/api/trajets` | SMARTC-8 | Publier un trajet ponctuel ou régulier |
| GET | `/api/trajets?depart=&arrivee=&date=&heure=&tolerance=` | SMARTC-9 | Rechercher |
| GET | `/api/trajets/mes` · `/api/trajets/:id` | SMARTC-8 | Mes trajets (avec les demandes reçues) · détail |
| POST | `/api/trajets/:id/reservations` | SMARTC-10 | Demander une place |
| GET | `/api/reservations/mes` | SMARTC-10 | Mes réservations |
| PATCH | `/api/reservations/:id/accepter` · `/refuser` | SMARTC-11 | Réponse du conducteur |

Pages : `profil.html`, `publier.html`, `recherche.html`, `mes-trajets.html` (liens depuis l'accueil).

## Traçabilité des critères d'acceptation

| Ticket | Critère | Tests automatiques |
|---|---|---|
| SMARTC-12 | CA1 véhicule renseigné → publication possible (RG-MOB-01) | `profil.test.js` › CA1 (3 tests) |
| | CA2 téléphone visible seulement après un trajet confirmé | `profil.test.js` › CA2 (3) + `reservations.test.js` |
| | CA3 champ obligatoire vide → bloqué et signalé | `profil.test.js` › CA3 (2) |
| SMARTC-8 | CA1 trajet « Ouvert », visible dans la recherche | `trajets.publication.test.js` › CA1 (2) |
| | CA2 places hors 1-4 ou départ < 1 h → refus (RG-MOB-02/03) | › CA2 (6) |
| | CA3 trajet régulier → une occurrence par jour choisi sur 4 semaines | › CA3 (3) |
| SMARTC-9 | CA1 trajets ouverts avec places, triés par heure | `trajets.recherche.test.js` › CA1 (4) |
| | CA2 aucun résultat → proposition d'élargir à ±1 h | › CA2 (2) |
| | CA3 réponse < 2 s (300 trajets en base) | › CA3 (1) |
| SMARTC-10 | CA1 place libre → demande envoyée, conducteur notifié | `reservations.test.js` › SMARTC-10 CA1 (2) |
| | CA2 trajet sur le même créneau → refus explicite (RG-MOB-04) | › SMARTC-10 CA2 (3) |
| | CA3 acceptation → places −1 et notification | › SMARTC-10 CA3 / SMARTC-11 CA1 (4) |
| SMARTC-11 | CA1 accepter → confirmée, place décomptée, passager notifié ; jamais de surréservation (RG-MOB-09) | › SMARTC-11 CA1 (4) |
| | CA2 refuser → passager notifié, autres trajets proposés | › SMARTC-11 CA2 (1) |
| | CA3 sans réponse 2 h avant le départ → demande expirée | › SMARTC-11 CA3 (3) |

## Choix techniques à connaître pour la revue

- **Surréservation impossible (RG-MOB-09)** : l'acceptation fait deux `UPDATE` conditionnels atomiques (« seulement si la demande est EN_ATTENTE », puis « seulement s'il reste une place »). Testé avec deux acceptations simultanées pour une seule place : une réussit, l'autre reçoit 409.
- **Chevauchement (RG-MOB-04)** : un trajet occupe `[départ, départ + durée]` (60 min par défaut). On compare avec les réservations actives du passager et les trajets qu'il conduit.
- **Expiration** : les demandes sans réponse 2 h avant le départ expirent au début de chaque action et toutes les 5 minutes (`server.js`). On ne peut plus réserver un trajet qui part dans moins de 2 h.
- **Notifications** : on réutilise `notifier()` de SMARTC-13 (DEMANDE, ACCEPTATION, ANNULATION). Une panne de notification n'annule jamais l'action.
- **Recherche** : insensible à la casse, sur une partie du nom ; les jokers `%` et `_` saisis sont retirés.

## Démonstration (5 minutes)

```bash
npm run seed   # OBLIGATOIRE : nouvelles tables (vehicules, trajets, reservations)
npm start
```

1. Se connecter avec `yasmine@univ.tn` / `Passw0rd!` → **Rechercher** « Ariana » → 1 trajet d'Amine demain 7h45 → **Réserver**.
2. Dans un autre navigateur (ou en navigation privée), se connecter avec `amine@univ.tn` → 🔔 une notification « Nouvelle demande » → **Mes trajets** → **Accepter**.
3. Retour chez Yasmine → **Mes trajets** : réservation **Confirmée** et téléphone d'Amine visible ; 🔔 « Réservation confirmée ».
4. Yasmine → **Mon profil** : enregistrer un véhicule → **Proposer un trajet** régulier lun/mer/ven → « 12 trajets publiés ».
