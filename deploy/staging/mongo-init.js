// Runs once on a new staging volume, using the MongoDB bootstrap administrator.
db.getSiblingDB("smartfaq_staging").createUser({
  user: "smartfaq_app",
  pwd: process.env.SMARTFAQ_MONGO_APP_PASSWORD,
  roles: [{ role: "readWrite", db: "smartfaq_staging" }],
});
