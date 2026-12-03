#!/usr/bin/env bash
# Turns the key lines of a failed Gradle run ($RUNNER_TEMP/gradle.log) into one GitHub
# annotation, because job logs are not always reachable and annotations are.
errs=$(
  { grep -E '^e: |FAILED$' "$RUNNER_TEMP/gradle.log" | head -40
    awk '/What went wrong/{f=1;n=0} f&&n<40{print;n++} /^\* Try:/{f=0}' "$RUNNER_TEMP/gradle.log"
  } || true
)
msg=$(printf '%s' "$errs" | sed -e 's/%/%25/g' | sed -e ':a;N;$!ba;s/\n/%0A/g')
echo "::error title=Gradle failure::${msg}"
