// Executed only inside the disposable staging MongoDB container.
const target = db.getSiblingDB("intellifaq_staging");
if (!target.auth("intellifaq_app", process.env.INTELLIFAQ_MONGO_APP_PASSWORD)) quit(1);
const html = target.projects.findOne({name: "Disposable staging test"});
const react = target.projects.findOne({name: "Research library"});
function requireState(condition, message) { if (!condition) throw new Error(message); }
requireState(html && react && html._id !== react._id, "Missing distinct projects");
const question = "Can visitors borrow lunar telescopes?";
requireState(target.faqs.countDocuments({project_id: html._id, question, published: true}) === 1,
  "HTML published FAQ not persisted");
requireState(target.faqs.countDocuments({project_id: react._id, question, published: false}) === 1,
  "React unpublished FAQ not persisted");
for (const action of ["link", "dismiss"]) {
  requireState(target.unanswered_questions.countDocuments({
    project_id: react._id, count: 0, "last_decision.action": action
  }) === 1, "Review decision not persisted");
}
print("Disposable MongoDB publication and review state verified.");
