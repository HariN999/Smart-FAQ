import json

from database import faq_collection

with open("data/seed_faqs.json") as f:
    faqs = json.load(f)

faq_collection.insert_many(faqs)

print("✅ Database seeded successfully!")
