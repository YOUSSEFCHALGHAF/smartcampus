# SMARTC-6 [BF-CPT-01] S'inscrire avec un e-mail universitaire : plan de test

> En tant que visiteur, je veux créer un compte avec mon adresse e-mail universitaire afin d'accéder aux services SmartCampus.

Épique EPIC-0 · 3 points · Must · règle RG-01 · Responsable : Abdrrahmen Benkhaled (AB)

## Ce qui a été fait

| Élément | Fichier |
|---|---|
| Champs `emailVerifie`, `verificationTokenHash`, `verificationExpireLe`, `consentementRgpdLe` | `src/models/User.js` |
| Inscription, vérification du lien, renvoi du lien | `src/services/inscriptionService.js`, `src/controllers/inscriptionController.js` |
| Routes `POST /api/auth/inscription`, `/verifier-email`, `/renvoyer-verification` | `src/routes/authRoutes.js` |
| Connexion refusée (403) tant que l'e-mail n'est pas vérifié | `src/services/authService.js` |
| Pages `inscription.html`, `verifier.html`, lien « Créer un compte » et bouton « Renvoyer le lien » sur la connexion | `public/` |
| 24 tests automatiques | `tests/inscription.test.js` |

## Traçabilité des critères d'acceptation

| Critère | Test automatique | Test manuel |
|---|---|---|
| **CA1** Adresse de l'université + mot de passe valide + consentement → e-mail de vérification envoyé | `CA1 - adresse universitaire valide` (3 tests) | S'inscrire avec `prenom@univ.tn` : message de confirmation, lien affiché dans la console du serveur |
| **CA2** Adresse hors domaine → inscription refusée avec un message explicite (RG-01) | `CA2 - adresse hors domaine refusée` (3 adresses) | S'inscrire avec `@gmail.com` : « Seules les adresses e-mail universitaires sont acceptées » |
| **CA3** Clic sur le lien dans les 24 h (+ mot de passe de l'inscription) → compte activé, connexion possible | `CA3 - lien de vérification valable 24 heures` (7 tests) | Se connecter avant le clic : refus ; ouvrir le lien, saisir le mot de passe ; se connecter : OK |

## Règles de sécurité vérifiées (BNF-05, RGPD)

- Mot de passe : 8 caractères minimum, une lettre et un chiffre ; stocké haché (bcrypt).
- Le jeton de vérification n'est stocké qu'en empreinte SHA-256, sert une seule fois et expire après 24 h.
- Consentement RGPD obligatoire et horodaté (`consentementRgpdLe`).
- Impossible de s'inscrire comme ADMIN.
- **Pré-détournement de compte** : quelqu'un qui inscrit l'adresse d'un autre ne peut pas lui imposer son mot de passe. Une nouvelle inscription d'une adresse non vérifiée remplace les informations et invalide l'ancien lien, et l'activation demande le lien (boîte mail) **et** le mot de passe enregistré (tests `Sécurité : pré-détournement de compte`).
- Adresse déjà inscrite et vérifiée : même réponse que pour une nouvelle adresse (on ne révèle pas qui est inscrit) ; le titulaire est prévenu par e-mail, son mot de passe n'est pas modifié.
- Limite de 20 inscriptions, activations ou renvois de lien par 15 minutes et par adresse IP.

## Tester à la main

```bash
npm install
npm run seed      # recrée la base : OBLIGATOIRE, la table users a de nouvelles colonnes
npm start
```

| # | Action | Résultat attendu | CA |
|---|---|---|---|
| 1 | http://localhost:3000 → « Créer un compte » | Formulaire d'inscription | — |
| 2 | E-mail `test@gmail.com` | « Seules les adresses e-mail universitaires sont acceptées (@univ.tn). » | CA2 |
| 3 | E-mail `test@univ.tn`, consentement non coché | Le navigateur bloque l'envoi | CA1 |
| 4 | E-mail `test@univ.tn`, mot de passe `Passw0rd1`, consentement coché | « Inscription enregistrée. Un e-mail de vérification a été envoyé… » ; le lien apparaît dans la console du serveur (`[démo] lien de vérification…`) | CA1 |
| 5 | Se connecter avec ce compte | « Votre adresse e-mail n'est pas encore vérifiée » + bouton « Renvoyer le lien » | CA3 |
| 6 | Ouvrir le lien de la console, saisir un mauvais mot de passe | « Mot de passe incorrect… », compte toujours inactif | CA3 |
| 6 bis | Saisir le bon mot de passe | « Votre adresse est vérifiée : vous pouvez vous connecter. » | CA3 |
| 7 | Se connecter | Accueil « Bienvenue » | CA3 |
| 8 | Rouvrir le même lien | « Lien de vérification invalide ou expiré » | CA3 |

## Résultat

`npm test` : **5 suites, 54 tests au vert** (30 tests existants SMARTC-7 / notifications + 24 tests SMARTC-6), couverture des lignes ≈ 97 %.

## Points à faire vérifier par le relecteur (revue croisée)

- [ ] Les comptes existants (seed, tests SMARTC-7) restent connectables : `emailVerifie` vaut `true` par défaut.
- [ ] `toJSON` ne renvoie ni le hash du mot de passe ni le jeton de vérification.
- [ ] Le domaine autorisé vient de `ALLOWED_EMAIL_DOMAINS` dans `.env` (à adapter au vrai domaine de l'université).
- [ ] Le refus 403 « non vérifié » n'arrive qu'après un mot de passe correct (pas de fuite d'information).
