process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = 'postgres://fosyco_app:app_dev_pw@localhost:5432/fosyco_test';
process.env.DATABASE_OWNER_URL = 'postgres://fosyco_owner:owner_dev_pw@localhost:5432/fosyco_test';
process.env.SUPER_ADMIN_EMAIL = 'super@fosyco.test';
process.env.SUPER_ADMIN_PASSWORD = 'SuperAdmin-Test-2026';
process.env.PUBLIC_URL = 'http://localhost:5173';
// Volontairement « sale » (espaces, majuscules, « / » final) : la normalisation doit l'accepter.
process.env.ALLOWED_ORIGINS = ' HTTPS://Preprod.FoSyCo.test/ ';
process.env.OLLAMA_URL = 'http://127.0.0.1:59999'; // remplacé par un faux serveur Ollama dans les tests IA
if (process.env.TEST_SET_ROLE) {
  process.env.DATABASE_URL = process.env.DATABASE_OWNER_URL;
  process.env.DB_SET_ROLE = 'fosyco_app';
}
