#!/bin/sh
# Run with the MongoDB Database Tools and mongosh (both ship in mongo:8.0).
set -eu

action=${1:-}
database=${2:-}
config=${3:-}
case "$action" in backup|restore) ;; *) echo 'Expected backup or restore' >&2; exit 2 ;; esac
case "$database" in
    ''|admin|config|local|*[!a-zA-Z0-9_-]*)
        echo 'Supply an application database name using letters, digits, underscores or hyphens.' >&2
        exit 2 ;;
esac
test -r "$config" || { echo 'A readable private tools configuration is required.' >&2; exit 2; }

# Keep the URI out of arguments and leave stdin available for the BSON archive.
check_collections() {
    INTELLIFAQ_CHECK="$1" INTELLIFAQ_DATABASE="$database" INTELLIFAQ_CONFIG="$config" \
        mongosh --nodb --quiet --norc --eval '
            const {uri} = JSON.parse(require("fs").readFileSync(process.env.INTELLIFAQ_CONFIG, "utf8"));
            if (!uri || !/^mongodb(?:\+srv)?:\/\/[^/?]+\/?(?:\?.*)?$/.test(uri)) {
                throw Error("Use a server URI without a database path and specify authSource when needed.");
            }
            const target = connect(uri).getSiblingDB(process.env.INTELLIFAQ_DATABASE);
            const empty = target.getCollectionNames().length === 0;
            if (empty !== (process.env.INTELLIFAQ_CHECK === "empty")) {
                throw Error(empty ? "Application database is empty." : "Restore requires an empty database.");
            }
        ' </dev/null >&2
}

if [ "$action" = backup ]; then
    check_collections populated
    exec mongodump --config="$config" --db="$database" --archive --gzip
fi

check_collections empty
mongorestore --config="$config" --nsInclude="$database.*" --archive --gzip --stopOnError
# A valid archive for a different database can match zero namespaces.
check_collections populated
