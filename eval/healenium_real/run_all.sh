#!/usr/bin/env bash
# Runs every scenario in its own JVM against a freshly emptied hlm-backend database,
# then stores Healenium's own heal score from healing_result next to the run record.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")" && pwd)
CHROMEDRIVER=${CHROMEDRIVER:-/tmp/claude-0/cd/chromedriver-linux64/chromedriver}
PSQL="docker exec postgres-db psql -U healenium_user -d healenium -tA"
mkdir -p "$ROOT/raw/per_scenario"
(cd "$ROOT/harness" && mvn -q -B compile)
for id in $(python3 -c "import json;print(' '.join(s['id'] for s in json.load(open('$ROOT/scenarios.json'))))"); do
  $PSQL -c "TRUNCATE healenium.healing_result, healenium.healing, healenium.report, healenium.selector CASCADE" >/dev/null
  (cd "$ROOT/harness" && mvn -q -B exec:java -Dwebdriver.chrome.driver="$CHROMEDRIVER" \
     -Dexec.args="$ROOT http://127.0.0.1:8099 $ROOT/raw/per_scenario/$id.json $id" 2>&1 | grep -E "RESULT|ERROR|Exception" || true)
  $PSQL -c "select json_agg(json_build_object('score',score,'success_healing',success_healing,'healed_locator',locator)) from healenium.healing_result" > "$ROOT/raw/per_scenario/$id.hlm_db.json"
done
python3 - "$ROOT" <<'PY'
import json, sys, os
root = sys.argv[1]; out = []
for s in json.load(open(f"{root}/scenarios.json")):
    r = json.load(open(f"{root}/raw/per_scenario/{s['id']}.json"))[0]
    db = open(f"{root}/raw/per_scenario/{s['id']}.hlm_db.json").read().strip()
    r["hlm_healing_result"] = json.loads(db) if db else None
    out.append(r)
json.dump(out, open(f"{root}/raw/healenium_run.json", "w"), indent=2)
print("wrote", len(out))
PY
