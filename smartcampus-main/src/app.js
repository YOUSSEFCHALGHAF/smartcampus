// Configuration de l'application Express
const path = require('path');
const express = require('express');
const authRoutes = require('./routes/authRoutes');
const notificationRoutes = require('./routes/notificationRoutes');
const mobiliteRoutes = require('./routes/mobiliteRoutes');
const errorHandler = require('./middlewares/errorHandler');

const app = express();

app.use(express.json()); // lit le JSON envoyé par le client

// Page d'accueil du site : on commence par la connexion
app.get('/', (req, res) => res.redirect('/login.html'));

// Pages HTML de démonstration (dossier public/)
app.use(express.static(path.join(__dirname, '..', 'public')));

// Routes de l'API
app.use('/api/auth', authRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/profil', mobiliteRoutes.profil); // SMARTC-12
app.use('/api/trajets', mobiliteRoutes.trajets); // SMARTC-8, 9, 10
app.use('/api/reservations', mobiliteRoutes.reservations); // SMARTC-10, 11

// Route API inconnue
app.use('/api', (req, res) => res.status(404).json({ message: 'Route introuvable.' }));

// Toujours en dernier : gestion des erreurs
app.use(errorHandler);

module.exports = app;
