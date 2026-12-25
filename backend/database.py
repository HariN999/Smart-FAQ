"""
Database Module - MongoDB Connection Setup
Establishes connection to MongoDB and provides access to collections.
"""

from settings import config

from pymongo import MongoClient
from pymongo.errors import PyMongoError

try:
    client = MongoClient(config("MONGODB_URI", default="mongodb://localhost:27017"))
    db = client.get_default_database("intellifaq")
except (PyMongoError, ValueError):
    raise RuntimeError("Invalid MongoDB configuration") from None

faq_collection = db["faqs"]
project_collection = db["projects"]
unanswered_questions = db["unanswered_questions"]
system_settings_collection = db["system_settings"]

# Example FAQ document structure in this collection:
# {
#     "_id": ObjectId("..."),           # MongoDB auto-generated unique ID
#     "question": "What is your name?", # The FAQ question text
#     "answer": "I am IntelliFAQ bot."    # The FAQ answer text
# }