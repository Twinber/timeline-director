#!/usr/bin/env bash
# ==============================================================================
# Timeline Director Suite — Unified Test Suite Runner (Victory Audit)
# ==============================================================================

set -uo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "${SCRIPT_DIR}"

BOLD="\033[1m"
GREEN="\033[0;32m"
RED="\033[0;31m"
CYAN="\033[0;36m"
YELLOW="\033[0;33m"
RESET="\033[0m"

echo -e "${BOLD}${CYAN}=================================================================${RESET}"
echo -e "${BOLD}${CYAN}  LA MESA DE DIRECCIÓN DE LA LIRA — UNIFIED TEST SUITE RUNNER    ${RESET}"
echo -e "${BOLD}${CYAN}=================================================================${RESET}"
echo -e "Host: $(node -v) / $(python3 --version 2>&1) ($(uname -s) $(uname -m))"
echo -e "Root: ${SCRIPT_DIR}"
echo ""

SUITES=(
  "Milestone 1 (Foundations & Playback):node test_m1.js"
  "Milestone 2 (Timeline & Score Parser):node test_m2.js"
  "Milestone 3 (Storyboard Day Zero & Cast):node test_m3.js"
  "Milestone 4 (MCP Server & Protocol):node test_m4.js"
  "MCP Python Client (17 Tool Verification Tests):python3 mcp_server/test_client.py"
  "E2E 205 Suite Runner (Tiers 1, 2, 3, 4):node tests/e2e/runner.js"
  "Voice Track & Vocal GANTT (14 Tests):node test_voice_track.js"
  "Keyboard Shortcuts (27 Shortcuts Validated):node test_shortcuts.js"
  "Video Preview Versioning & Integrity:node test_preview_versions.js"
)

TOTAL_SUITES=${#SUITES[@]}
PASSED_COUNT=0
FAILED_COUNT=0
FAILED_NAMES=()

START_TIME=$(date +%s%N)

for ITEM in "${SUITES[@]}"; do
  NAME="${ITEM%%:*}"
  CMD="${ITEM#*:}"

  echo -e "${BOLD}▶ Running: ${YELLOW}${NAME}${RESET}"
  echo -e "  Command: ${CMD}"
  
  CMD_START=$(date +%s%N)
  if eval "${CMD}"; then
    CMD_END=$(date +%s%N)
    DURATION_MS=$(( (CMD_END - CMD_START) / 1000000 ))
    echo -e "  ${GREEN}✔ PASSED${RESET} (${DURATION_MS}ms)"
    PASSED_COUNT=$((PASSED_COUNT + 1))
  else
    CMD_END=$(date +%s%N)
    DURATION_MS=$(( (CMD_END - CMD_START) / 1000000 ))
    echo -e "  ${RED}✖ FAILED${RESET} (${DURATION_MS}ms)"
    FAILED_COUNT=$((FAILED_COUNT + 1))
    FAILED_NAMES+=("${NAME}")
  fi
  echo ""
done

END_TIME=$(date +%s%N)
TOTAL_DURATION_MS=$(( (END_TIME - START_TIME) / 1000000 ))

echo -e "${BOLD}${CYAN}=================================================================${RESET}"
if [ ${FAILED_COUNT} -eq 0 ]; then
  echo -e "${BOLD}${GREEN}  ✔ TOTAL VICTORY: ALL ${TOTAL_SUITES} TEST SUITES PASSED (100%)${RESET}"
  echo -e "  Total suites: ${TOTAL_SUITES} | Passed: ${PASSED_COUNT} | Failed: 0"
  echo -e "  Total time: ${TOTAL_DURATION_MS}ms"
  echo -e "${BOLD}${CYAN}=================================================================${RESET}"
  exit 0
else
  echo -e "${BOLD}${RED}  ✖ SUITE FAILURES DETECTED: ${FAILED_COUNT} OF ${TOTAL_SUITES} FAILED${RESET}"
  echo -e "  Total suites: ${TOTAL_SUITES} | Passed: ${PASSED_COUNT} | Failed: ${FAILED_COUNT}"
  for FAILED in "${FAILED_NAMES[@]}"; do
    echo -e "    - ${RED}${FAILED}${RESET}"
  done
  echo -e "${BOLD}${CYAN}=================================================================${RESET}"
  exit 1
fi
