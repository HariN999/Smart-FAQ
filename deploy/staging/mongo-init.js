// Runs once on a new staging volume, using the MongoDB bootstrap administrator.
db.getSiblingDB("intellifaq_staging").createUser({
  user: "intellifaq_app",
  pwd: process.env.INTELLIFAQ_MONGO_APP_PASSWORD,
  roles: [{ role: "readWrite", db: "intellifaq_staging" }],
});
