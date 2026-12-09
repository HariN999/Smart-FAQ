"""
Database Module - MongoDB Connection Setup
Establishes connection to MongoDB and provides access to collections.
"""

import os

from pymongo import MongoClient

client = MongoClient(os.environ.get("MONGODB_URI", "mongodb://localhost:27017"))
db = client.get_default_database("smartfaq")

faq_collection = db["faqs"]
project_collection = db["projects"]
unanswered_questions = db["unanswered_questions"]

# Example FAQ document structure in this collection:
# {
#     "_id": ObjectId("..."),           # MongoDB auto-generated unique ID
#     "question": "What is your name?", # The FAQ question text
#     "answer": "I am SmartFAQ bot."    # The FAQ answer text
# }