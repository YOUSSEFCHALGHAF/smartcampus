// Variables d'environnement utilisées uniquement pendant les tests
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'secret_de_test';
process.env.JWT_EXPIRES_IN = '2h';
process.env.BCRYPT_ROUNDS = '4'; // tests rapides
process.env.ALLOWED_EMAIL_DOMAINS = 'univ.tn';
process.env.APP_URL = 'http://localhost:3000';
process.env.INSCRIPTION_MAX_TENTATIVES = '1000';
process.env.CAPTEUR_API_KEY = 'cle_capteur_test';
process.env.RESET_MAX_DEMANDES = '1000'; // SMARTC-14 (testée à part)
process.env.RESET_MAX_ESSAIS = '1000';