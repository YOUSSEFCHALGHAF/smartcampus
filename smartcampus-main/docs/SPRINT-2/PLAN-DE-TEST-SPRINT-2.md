# Sprint 2 – « Je peux réserver une salle en temps réel » : plan de test

Tickets traités ici : **SMARTC-16** liste des salles · **SMARTC-17** disponibilité en temps réel · **SMARTC-18** réserver une salle · **SMARTC-19** modifier ou annuler une réservation de salle · **SMARTC-20** points verts · **SMARTC-21** check-in par QR code.

**SMARTC-14** (mot de passe oublié) et **SMARTC-15** (annuler un trajet ou une réservation) sont laissés à **Youssef Chalghaf** : voir « Reste à faire » en fin de document.

Résultat : `npm test` → **12 suites, 147 tests au vert** (108 du Sprint 1 + 39 du Sprint 2), couverture des lignes ≈ 98 %.

## API ajoutée

| Méthode | URL | Ticket | Rôle |
|---|---|---|---|
| POST | `/api/reservations/:id/confirmer-trajet` | SMARTC-20 | Le passager confirme le trajet terminé : points |
| GET | `/api/points` | SMARTC-20 | Solde et derniers mouvements |
| GET | `/api/salles?capaciteMin=` · `/api/salles/:id` · `/api/salles/:id/planning?date=` | SMARTC-16/17 | Liste, fiche, créneaux du jour |
| POST | `/api/capteurs/:id` (en-tête `X-Capteur-Cle`) | SMARTC-17 | Mesure d'un capteur `{ "occupee": true }` |
| POST | `/api/salles/:id/reservations` | SMARTC-18 | Réserver `{ debut, fin }` → QR code |
| GET | `/api/reservations-salles/mes` | SMARTC-18/19 | Mes réservations (avec QR code) |
| PATCH | `/api/reservations-salles/:id` · `/:id/annuler` · `/:id/liberer` | SMARTC-19 | Modifier · annuler · libérer |
| POST | `/api/reservations-salles/checkin` `{ code }` | SMARTC-21 | Check-in du QR code |

Pages : `salles.html`, `mes-salles.html`, `checkin.html` (ouverte par le QR code) ; bouton « Confirmer le trajet » dans `mes-trajets.html` ; solde de points sur l'accueil.

## Traçabilité des critères d'acceptation

| Ticket | Critère | Tests (`tests/…`) |
|---|---|---|
| SMARTC-16 | CA1 liste (nom, bâtiment, capacité, équipements) · CA2 état des équipements · CA3 salle désactivée masquée | `salles.test.js` › SMARTC-16 (4) |
| SMARTC-17 | CA1 capteur → statut mis à jour · CA2 planning du jour · CA3 sans signal 10 min → « inconnu » | › SMARTC-17 (4) |
| SMARTC-18 | CA1 créneau 30 min–4 h, QR code, < 2 s · CA2 limites étudiantes (2 actives, 7 j ; 30 j enseignant) · CA3 conflit → créneaux proches | `reservationsSalles.test.js` › SMARTC-18 (10) |
| SMARTC-19 | CA1 modifier avant le début · CA2 annuler → salle libre · CA3 commencé → libération seulement (après check-in) | › SMARTC-19 (6) |
| SMARTC-20 | CA1 +20/passager au conducteur, +15 au passager, anti-fraude · CA2 4 trajets/jour · CA3 solde jamais négatif | `points.test.js` (7) |
| SMARTC-21 | CA1 check-in dans les 15 min : +5 · CA2 sans check-in : libérée, -10 · CA3 3 no-shows en 30 j : interdiction 7 j | `reservationsSalles.test.js` › SMARTC-21 (5) |

## Choix techniques à connaître pour la revue

- **Pas de double réservation ni de dépassement du quota (RG-SPA-02/03)** : deux verrous en mémoire, toujours dans le même ordre (utilisateur puis salle) : le quota étudiant et le conflit de créneau sont vérifiés puis écrits sans entrelacement (`src/utils/verrou.js`). C'est suffisant pour un serveur unique ; avec plusieurs serveurs, il faudrait un verrou en base. Testé avec des demandes simultanées.
- **Points verts** : chaque gain ou pénalité est tracé dans `mouvements_points` (points prévus et points réellement appliqués). Le solde est modifié par une seule requête `MAX(0, solde + points)`, sous un verrou par utilisateur. L'interdiction de salles (RG-SPA-07) est calculée à partir de ce journal.
- **Revue de sécurité (corrigée)** : une double confirmation simultanée d'un trajet ne crédite qu'une fois (confirmation « prise » par un `UPDATE` conditionnel) ; « Libérer la salle » exige un check-in, sinon on pourrait échapper à la pénalité de no-show ; le quota étudiant ne peut plus être dépassé par des demandes simultanées ; au plus 2 check-ins récompensés par jour (sinon on gagnerait des points en boucle en réservant, faisant le check-in et libérant) ; 5 réservations actives au plus pour les enseignants et le personnel.
- **Rôle à l'inscription** : tout nouveau compte est ÉTUDIANT. Le rôle ENSEIGNANT ou PERSONNEL choisi dans le formulaire est gardé dans `roleDemande` et devra être validé par un administrateur (SMARTC-24). Avant, n'importe qui pouvait se déclarer enseignant et réserver 30 jours à l'avance.
- **Anti-fraude (RG-GAM-06)** : les points d'un trajet ne sont donnés que quand un passager confirme, une fois le trajet terminé, dans les 72 h.
- **Capteurs (risque R-03)** : pas de matériel réel. `npm run capteurs` simule 4 capteurs (la 5e salle reste muette pour montrer « inconnu »). L'API capteurs est protégée par la clé `CAPTEUR_API_KEY` du `.env`.
- **No-shows** : traités au début des actions et chaque minute par le serveur.

## Démonstration (5 minutes)

```bash
npm install          # nouvelle dépendance : qrcode
npm run seed         # OBLIGATOIRE : nouvelles tables (salles, réservations de salles, points)
npm start            # terminal 1
npm run capteurs     # terminal 2 : simulateur de capteurs
```

1. Connexion `yasmine@univ.tn` / `Passw0rd!` → **Salles** : les statuts Libre / Occupée changent toutes les quelques secondes ; « Labo IoT » est « Inconnu » ; « Kit visio (en panne) » en rouge.
2. **Réserver** A102 à une heure libre → QR code affiché. Réserver le même créneau avec un autre compte → conflit + 3 créneaux proches.
3. **Mes salles** → Modifier, Annuler ; ouvrir le lien de check-in au début du créneau → « +5 points verts ».
4. **Mes trajets** → après un trajet, « Confirmer le trajet » → points pour le passager et le conducteur, visibles sur l'accueil.

## Reste à faire : tickets de Youssef

| Ticket | Critères d'acceptation | Ce qui est déjà prêt pour lui |
|---|---|---|
| **SMARTC-14** Réinitialiser son mot de passe | CA1 lien valable 1 h · CA2 lien expiré → message + nouveau lien · CA3 l'ancien mot de passe ne marche plus et les autres sessions sont fermées | La règle de mot de passe et le modèle d'e-mail de l'inscription (`inscriptionService.js`) ; la liste noire des jetons de la déconnexion (SMARTC-7) |
| **SMARTC-15** Annuler un trajet ou une réservation | CA1 > 2 h : gratuit, place libérée, conducteur notifié · CA2 < 2 h : -10 points · CA3 le conducteur annule : passagers notifiés sans pénalité · CA4 4e annulation tardive en 30 j : suspension 7 j | `pointsService.appliquer(userId, 'ANNULATION_TARDIVE', ref)` (barème -10 déjà défini) ; le champ `suspenduJusquA` et la vérification RG-03 `exigerNonSuspendu()` déjà appelée à la publication et à la réservation ; `notifier()` (SMARTC-13) |
