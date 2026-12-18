"""Preview or explicitly delete expired managed inbox groups for one project."""
import argparse
import json
from datetime import datetime, timezone

from inbox_retention import cleanup


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--project", required=True, help="Exact project ID")
    parser.add_argument("--open-days", type=int, default=90)
    parser.add_argument("--reviewed-days", type=int, default=30)
    parser.add_argument("--apply", action="store_true", help="Permanently delete matching live groups")
    args = parser.parse_args()
    if not args.project.strip() or min(args.open_days, args.reviewed_days) < 1:
        parser.error("Provide a project ID and positive retention days")
    from pymongo.errors import PyMongoError
    try:
        from database import unanswered_questions
        result = cleanup(unanswered_questions, args.project, datetime.now(timezone.utc),
                         args.open_days, args.reviewed_days, args.apply)
    except (PyMongoError, RuntimeError):
        parser.exit(1, "Inbox cleanup failed. Check database configuration and availability.\n")
    print(json.dumps({"mode": "delete" if args.apply else "preview", "counts": result}))


if __name__ == "__main__":
    main()
