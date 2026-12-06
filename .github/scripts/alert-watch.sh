#!/usr/bin/env bash
# alert-watch: open one GitHub issue for every open code-scanning, Dependabot and secret-scanning alert that has no issue yet.
# Docs: docs/alert-watch.md. Run by .github/workflows/alert-watch.yml; DRY_RUN=1 prints the issues it would create and writes nothing.
# Needs: bash, jq, gh; env REPO (owner/name) and GH_TOKEN (or a logged-in gh); optional ALERT_TOKEN, used only to read Dependabot and secret-scanning alerts (falls back to GH_TOKEN). No limit of any kind: every page of every list is read.
set -euo pipefail

: "${REPO:?REPO (owner/name) is required}"
DRY_RUN="${DRY_RUN:-}"
failed=0
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

# Code-scanning alerts and all issue writes use GH_TOKEN; the Dependabot and secret-scanning lists need the App token when one is given.
tok_for() { if [ "$1" = code-scanning ]; then printf '%s' "${GH_TOKEN:-}"; else printf '%s' "${ALERT_TOKEN:-${GH_TOKEN:-}}"; fi; }

note() { printf '%s\n' "$*"; }
warn() { printf '::warning::%s\n' "$*"; }

# ---------- what already exists (open AND closed issues; pull requests are returned by this endpoint too and are skipped) ----------
# Key "kind:number" comes from the hidden marker `<!-- alert-watch:KIND:NUMBER -->` in the issue body.
gh api --paginate "repos/$REPO/issues?state=all&per_page=100" \
  --jq '.[] | select(.pull_request == null) | {number, state, body: (.body // "")}' > "$work/issues.ndjson"
jq -s '
  reduce (.[] | . as $i | ($i.body | [scan("<!-- alert-watch:([a-z-]+):([0-9]+) -->")][]) as $m
          | {key: "\($m[0]):\($m[1])", value: {number: $i.number, state: $i.state}}) as $e
    ({}; if has($e.key) then . else . + {($e.key): $e.value} end)' "$work/issues.ndjson" > "$work/index.json"

gh api --paginate "repos/$REPO/labels?per_page=100" --jq '.[].name' > "$work/labels.txt"

# A missing label never fails the run: create it if possible, otherwise the issue is created without it.
ensure_label() { # name color description
  grep -Fxq -- "$1" "$work/labels.txt" && return 0
  if [ -n "$DRY_RUN" ]; then note "(dry run) label '$1' does not exist and would be created"; return 1; fi
  if gh label create "$1" --repo "$REPO" --color "$2" --description "$3" >/dev/null; then printf '%s\n' "$1" >> "$work/labels.txt"; return 0; fi
  warn "label '$1' could not be created; issues are created without it"; return 1
}

create_issue() { # key title labels(space separated) body
  local key=$1 title=$2 labels=$3 body=$4 l
  local -a args=()
  for l in $labels; do
    case "$l" in
      alert-watch) ensure_label "$l" ededed "Opened by the alert-watch workflow for a code-scanning or Dependabot alert" && args+=(--label "$l") ;;
      security) ensure_label "$l" d73a4a "Security finding" && args+=(--label "$l") ;;
      code-quality) ensure_label "$l" fbca04 "Code quality finding" && args+=(--label "$l") ;;
      *) ensure_label "$l" ededed "" && args+=(--label "$l") ;;
    esac
  done
  if [ -n "$DRY_RUN" ]; then
    printf '=== WOULD CREATE [%s]\nTITLE: %s\nLABELS: %s\nBODY:\n%s\n\n' "$key" "$title" "$(printf '%s ' ${args[@]+"${args[@]}"} | sed 's/--label //g')" "$body"
    return 0
  fi
  gh issue create --repo "$REPO" --title "$title" --body "$body" ${args[@]+"${args[@]}"}
}

# ---------- renderers (jq). Free text from the alert has @ neutralised so it cannot notify anyone. ----------
read -r -d '' CS_TITLE <<'JQ' || true
"Code scanning #\(.number) (\(.rule.security_severity_level // .rule.severity // "unrated")): \(.rule.id // "unknown rule") in \(.most_recent_instance.location.path // "unknown file")"
JQ
read -r -d '' CS_BODY <<'JQ' || true
def clean: if . == null then "" else tostring | gsub("@"; "@​") end;
def kind: if (.rule.security_severity_level != null) or ((.rule.tags // []) | index("security")) then "security" else "quality" end;
"<!-- alert-watch:code-scanning:\(.number) -->\n"
+ "Code scanning alert [#\(.number)](\(.html_url)) is open and had no issue. Opened by the alert-watch workflow (docs/alert-watch.md). "
+ "When the alert is fixed or dismissed a comment is added here; a person closes this issue.\n\n"
+ "- Alert: \(.html_url)\n"
+ "- Rule: `\(.rule.id // "unknown")` (\(.rule.name | clean)), \(kind) rule\n"
+ "- Severity: security severity `\(.rule.security_severity_level // "none")`, rule severity `\(.rule.severity // "none")`\n"
+ "- Tool: \(.tool.name | clean) \(.tool.version // "")\n"
+ "- Location: `\(.most_recent_instance.location.path // "unknown"):\(.most_recent_instance.location.start_line // "?")`\n"
+ "- Ref: `\(.most_recent_instance.ref // "unknown")` at commit `\(.most_recent_instance.commit_sha // "unknown")`\n"
+ "- Alert created: \(.created_at)\n"
+ "- Rule tags: \((.rule.tags // []) | map(clean) | join(", "))\n\n"
+ "Rule description: \(.rule.description | clean)\n\n"
+ "Alert message: \(.most_recent_instance.message.text | clean)\n"
JQ
read -r -d '' DB_TITLE <<'JQ' || true
"Dependabot #\(.number) (\(.security_advisory.severity // "unrated")): \(.security_vulnerability.package.name // "unknown package") (\(.security_advisory.ghsa_id // "no advisory"))"
JQ
read -r -d '' DB_BODY <<'JQ' || true
def clean: if . == null then "" else tostring | gsub("@"; "@​") end;
"<!-- alert-watch:dependabot:\(.number) -->\n"
+ "Dependabot alert [#\(.number)](\(.html_url)) is open and had no issue. Opened by the alert-watch workflow (docs/alert-watch.md). "
+ "When the alert is fixed or dismissed a comment is added here; a person closes this issue.\n\n"
+ "- Alert: \(.html_url)\n"
+ "- Advisory: \(.security_advisory.ghsa_id // "none") \(.security_advisory.cve_id // "")\n"
+ "- Severity: `\(.security_advisory.severity // "unknown")`\n"
+ "- Package: `\(.security_vulnerability.package.name // "unknown")` (\(.security_vulnerability.package.ecosystem // "unknown"))\n"
+ "- Vulnerable range: `\(.security_vulnerability.vulnerable_version_range // "unknown")`; first patched: `\(.security_vulnerability.first_patched_version.identifier // "none yet")`\n"
+ "- Manifest: `\(.dependency.manifest_path // "unknown")` (scope \(.dependency.scope // "unknown"))\n"
+ "- Ref: default branch\n"
+ "- Alert created: \(.created_at)\n\n"
+ "Advisory summary: \(.security_advisory.summary | clean)\n"
JQ

read -r -d '' SS_TITLE <<'JQ' || true
"Secret scanning #\(.number): \(.secret_type_display_name // .secret_type // "unknown secret type")"
JQ
read -r -d '' SS_BODY <<'JQ' || true
def clean: if . == null then "" else tostring | gsub("@"; "@​") end;
"<!-- alert-watch:secret-scanning:\(.number) -->\n"
+ "Secret scanning alert [#\(.number)](\(.html_url)) is open and had no issue. Opened by the alert-watch workflow (docs/alert-watch.md). "
+ "The secret value is deliberately not copied here. Revoke the credential first, then resolve the alert. "
+ "When the alert is resolved a comment is added here; a person closes this issue.\n\n"
+ "- Alert: \(.html_url)\n"
+ "- Secret type: `\(.secret_type // "unknown")` (\(.secret_type_display_name | clean))\n"
+ "- Validity: `\(.validity // "unknown")`\n"
+ "- Publicly leaked: \(if .publicly_leaked == null then "unknown" else .publicly_leaked | tostring end)\n"
+ "- Alert created: \(.created_at)\n"
JQ

# ---------- one kind at a time. A kind that cannot be listed is reported and fails the run at the end; it never causes comments or issues for other kinds to be skipped. ----------
process_kind() { # kind api-list-path title-filter body-filter labels-filter
  local kind=$1 path=$2 tf=$3 bf=$4 lf=$5 file="$work/$1.ndjson" alert key num title body labels created=0 existing=0 state marker msg anum inum comments
  if ! GH_TOKEN="$(tok_for "$kind")" gh api --paginate "$path" --jq '.[]' > "$file"; then
    printf '::error::could not list %s alerts (%s). Check the token permissions in docs/alert-watch.md.\n' "$kind" "$path"
    failed=1; return 0
  fi
  while IFS= read -r alert; do
    num=$(jq -r .number <<<"$alert"); key="$kind:$num"
    if jq -e --arg k "$key" 'has($k)' "$work/index.json" >/dev/null; then existing=$((existing + 1)); continue; fi
    title=$(jq -r "$tf" <<<"$alert"); body=$(jq -r "$bf" <<<"$alert"); labels=$(jq -r "$lf" <<<"$alert")
    if create_issue "$key" "$title" "$labels" "$body"; then created=$((created + 1)); else warn "issue for $key could not be created"; failed=1; fi
  done < "$file"
  note "$kind: $(jq -s length "$file") open alert(s), $existing already had an issue, $created issue(s) created${DRY_RUN:+ (dry run: nothing written)}"

  # Alerts that are no longer open: comment once on the issue (never close it; a person does that).
  jq -r '.number' "$file" | sort -u > "$work/$kind.open"
  while read -r anum inum; do
    grep -Fxq -- "$anum" "$work/$kind.open" && continue
    if ! state=$(GH_TOKEN="$(tok_for "$kind")" gh api "repos/$REPO/$apipart/$anum" --jq '.state' 2>/dev/null); then warn "$kind alert #$anum (issue #$inum) is not in the open list and could not be read"; continue; fi
    [ "$state" = open ] && continue
    marker="<!-- alert-watch-resolved:$kind:$anum -->"
    # Captured first: `gh | grep -q` would make gh die on SIGPIPE and read as "no marker", posting the comment twice.
    if ! comments=$(gh api --paginate "repos/$REPO/issues/$inum/comments?per_page=100" --jq '.[].body'); then warn "could not read comments of issue #$inum"; failed=1; continue; fi
    if grep -Fq -- "$marker" <<<"$comments"; then continue; fi
    msg="$marker
The $kind alert #$anum is no longer open (state: \`$state\`). This issue is left open for a person to review and close."
    if [ -n "$DRY_RUN" ]; then note "(dry run) would comment on issue #$inum: alert #$anum is now $state"
    else gh issue comment "$inum" --repo "$REPO" --body "$msg" >/dev/null || { warn "could not comment on issue #$inum"; failed=1; }; fi
  done < <(jq -r --arg kind "$kind" 'to_entries[] | select(.key | startswith($kind + ":")) | select(.value.state == "open") | "\(.key | ltrimstr($kind + ":")) \(.value.number)"' "$work/index.json")
}

apipart=code-scanning/alerts
process_kind code-scanning "repos/$REPO/code-scanning/alerts?state=open&per_page=100" "$CS_TITLE" "$CS_BODY" \
  'if (.rule.security_severity_level != null) or ((.rule.tags // []) | index("security")) then "alert-watch security" else "alert-watch code-quality" end'
apipart=dependabot/alerts
process_kind dependabot "repos/$REPO/dependabot/alerts?state=open&per_page=100" "$DB_TITLE" "$DB_BODY" '"alert-watch security dependencies"'

apipart=secret-scanning/alerts
process_kind secret-scanning "repos/$REPO/secret-scanning/alerts?state=open&per_page=100" "$SS_TITLE" "$SS_BODY" '"alert-watch security secrets"'
exit "$failed"
