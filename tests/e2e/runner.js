#!/usr/bin/env node
/**
 * runner.js — Master End-to-End Test Suite Runner
 * Suite: Timeline Director Suite («La Mesa de Dirección de la Lira»)
 *
 * Runs Tiers 1-4 sequentially in isolated child processes via `node --test --test-reporter=tap`,
 * parses streaming TAP 13 output, renders colored console spec output,
 * generates `tests/e2e/reports/summary.json`, and enforces exit code discipline.
 */

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawn } = require('node:child_process');

// ANSI Color Codes
const RESET = '\x1b[0m';
const BOLD = '\x1b[1m';
const DIM = '\x1b[2m';
const RED = '\x1b[31m';
const GREEN = '\x1b[32m';
const YELLOW = '\x1b[33m';
const BLUE = '\x1b[34m';
const MAGENTA = '\x1b[35m';
const CYAN = '\x1b[36m';
const WHITE = '\x1b[37m';

// Configuration & Default Paths
const PROJECT_ROOT = path.resolve(__dirname, '../..');
const DEFAULT_REPORTS_DIR = path.join(__dirname, 'reports');

const TIERS = [
  {
    id: 1,
    key: 'tier1',
    name: 'Tier 1: Feature Coverage',
    target: 90,
    file: path.join(__dirname, 'tier1_features.test.js')
  },
  {
    id: 2,
    key: 'tier2',
    name: 'Tier 2: Boundary & Corner Cases',
    target: 90,
    file: path.join(__dirname, 'tier2_boundaries.test.js')
  },
  {
    id: 3,
    key: 'tier3',
    name: 'Tier 3: Cross-Feature Pairwise',
    target: 20,
    file: path.join(__dirname, 'tier3_pairwise.test.js')
  },
  {
    id: 4,
    key: 'tier4',
    name: 'Tier 4: Real-World Scenarios',
    target: 5,
    file: path.join(__dirname, 'tier4_scenarios.test.js')
  }
];

// CLI Argument Parsing
function parseArgs() {
  const args = process.argv.slice(2);
  const options = {
    selectedTiers: [1, 2, 3, 4],
    format: 'spec', // 'spec' | 'tap' | 'json'
    bail: false,
    timeoutMs: 60000,
    reportsDir: DEFAULT_REPORTS_DIR
  };

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--all') {
      options.selectedTiers = [1, 2, 3, 4];
    } else if (arg.startsWith('--tier=')) {
      const val = arg.slice(7);
      options.selectedTiers = val.split(',').map((t) => parseInt(t.trim(), 10)).filter(Boolean);
    } else if (arg === '-t' && i + 1 < args.length) {
      options.selectedTiers = args[++i].split(',').map((t) => parseInt(t.trim(), 10)).filter(Boolean);
    } else if (arg === '--tap') {
      options.format = 'tap';
    } else if (arg === '--json') {
      options.format = 'json';
    } else if (arg === '--spec') {
      options.format = 'spec';
    } else if (arg === '--bail') {
      options.bail = true;
    } else if (arg.startsWith('--timeout=')) {
      options.timeoutMs = parseInt(arg.slice(10), 10) || 60000;
    } else if (arg.startsWith('--reports-dir=')) {
      options.reportsDir = path.resolve(arg.slice(14));
    }
  }

  return options;
}

// Lightweight Streaming TAP 13 Parser
class TapParser {
  constructor(onTest, onSummary) {
    this.onTest = onTest;
    this.onSummary = onSummary;
    this.inYaml = false;
    this.currentTest = null;
    this.yamlBuffer = [];
  }

  feed(line) {
    const trimmed = line.trim();

    // Check summary lines at end of tier
    const testsSummary = trimmed.match(/^# tests\s+(\d+)/);
    if (testsSummary && this.onSummary) {
      this.onSummary({ total: parseInt(testsSummary[1], 10) });
      return;
    }
    const passSummary = trimmed.match(/^# pass\s+(\d+)/);
    if (passSummary && this.onSummary) {
      this.onSummary({ passed: parseInt(passSummary[1], 10) });
      return;
    }
    const failSummary = trimmed.match(/^# fail\s+(\d+)/);
    if (failSummary && this.onSummary) {
      this.onSummary({ failed: parseInt(failSummary[1], 10) });
      return;
    }
    const skipSummary = trimmed.match(/^# skipped\s+(\d+)/);
    if (skipSummary && this.onSummary) {
      this.onSummary({ skipped: parseInt(skipSummary[1], 10) });
      return;
    }

    if (this.inYaml) {
      if (trimmed === '...') {
        this.inYaml = false;
        if (this.currentTest) {
          this.parseYamlDiagnostics(this.yamlBuffer.join('\n'), this.currentTest);
          if (!this.currentTest.isSuite && this.onTest) {
            this.onTest(this.currentTest);
          }
          this.currentTest = null;
        }
        this.yamlBuffer = [];
      } else {
        this.yamlBuffer.push(line);
      }
      return;
    }

    if (trimmed === '---') {
      this.inYaml = true;
      this.yamlBuffer = [];
      return;
    }

    // Match test result line (supports indentation for subtests)
    const testMatch = trimmed.match(/^(ok|not ok)\s+(\d+)\s+-\s+(.+)$/);
    if (testMatch) {
      if (this.currentTest && !this.currentTest.isSuite && this.onTest) {
        this.onTest(this.currentTest);
      }

      const passed = testMatch[1] === 'ok';
      const testNum = parseInt(testMatch[2], 10);
      let testName = testMatch[3].trim();
      let skipped = false;

      if (testName.includes('# SKIP')) {
        skipped = true;
        testName = testName.replace(/#\s*SKIP.*/i, '').trim();
      }

      this.currentTest = {
        number: testNum,
        name: testName,
        passed,
        skipped,
        duration_ms: 0,
        isSuite: false,
        diagnostics: null
      };
      return;
    }
  }

  flush() {
    if (this.currentTest && !this.currentTest.isSuite && this.onTest) {
      this.onTest(this.currentTest);
      this.currentTest = null;
    }
  }

  parseYamlDiagnostics(yamlText, testObj) {
    if (yamlText.includes("type: 'suite'")) {
      testObj.isSuite = true;
    }
    const durMatch = yamlText.match(/duration_ms:\s*([\d.]+)/);
    if (durMatch) {
      testObj.duration_ms = parseFloat(durMatch[1]);
    }
    const errMatch = yamlText.match(/error:\s*["']?([^"'\n]+)/);
    const locMatch = yamlText.match(/at:\s*["']?([^"'\n]+)/);

    testObj.diagnostics = {
      error: errMatch ? errMatch[1] : null,
      location: locMatch ? locMatch[1] : null,
      raw: yamlText
    };
  }
}

// Executes a single test tier file in child process
function runTier(tier, options) {
  return new Promise((resolve) => {
    const tierStartTime = performance.now();
    const result = {
      tierId: tier.id,
      name: tier.name,
      target: tier.target,
      total: 0,
      passed: 0,
      failed: 0,
      skipped: 0,
      duration_ms: 0,
      tests: [],
      failures: [],
      exitCode: 0
    };

    if (!fs.existsSync(tier.file)) {
      result.exitCode = 1;
      result.failures.push({
        name: `File not found: ${tier.file}`,
        error: 'Test suite file does not exist'
      });
      result.duration_ms = performance.now() - tierStartTime;
      return resolve(result);
    }

    if (options.format === 'spec') {
      console.log(`\n${BOLD}${CYAN}▶ ${tier.name}${RESET} ${DIM}(${path.basename(tier.file)})${RESET}`);
    }

    const child = spawn(process.execPath, ['--test', '--test-reporter=tap', tier.file], {
      cwd: PROJECT_ROOT,
      env: {
        ...process.env,
        FORCE_COLOR: '1',
        NODE_ENV: 'test'
      }
    });

    const parser = new TapParser(
      (test) => {
        result.total++;
        if (test.skipped) {
          result.skipped++;
          if (options.format === 'spec') {
            console.log(`  ${YELLOW}↷${RESET} ${DIM}${test.name}${RESET} ${YELLOW}(skipped)${RESET}`);
          }
        } else if (test.passed) {
          result.passed++;
          if (options.format === 'spec') {
            const timeStr = test.duration_ms ? ` ${DIM}(${test.duration_ms.toFixed(1)}ms)${RESET}` : '';
            console.log(`  ${GREEN}✔${RESET} ${test.name}${timeStr}`);
          }
        } else {
          result.failed++;
          result.failures.push(test);
          if (options.format === 'spec') {
            console.log(`  ${RED}✖ ${test.name}${RESET}`);
            if (test.diagnostics && test.diagnostics.error) {
              console.log(`    ${RED}${test.diagnostics.error}${RESET}`);
            }
          }
        }
        result.tests.push(test);
      },
      (summary) => {
        if (summary.total !== undefined && result.total < summary.total) result.total = summary.total;
        if (summary.passed !== undefined && result.passed < summary.passed) result.passed = summary.passed;
        if (summary.failed !== undefined && result.failed < summary.failed) result.failed = summary.failed;
        if (summary.skipped !== undefined && result.skipped < summary.skipped) result.skipped = summary.skipped;
      }
    );

    let stdoutData = '';
    let stderrData = '';

    child.stdout.on('data', (chunk) => {
      const str = chunk.toString();
      stdoutData += str;
      if (options.format === 'tap') {
        process.stdout.write(str);
      } else {
        const lines = str.split('\n');
        for (const line of lines) {
          if (line.trim().length > 0) parser.feed(line);
        }
      }
    });

    child.stderr.on('data', (chunk) => {
      stderrData += chunk.toString();
    });

    // Timeout watchdog
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      result.exitCode = 124;
      result.failures.push({
        name: `${tier.name} Execution`,
        error: `Tier execution timed out after ${options.timeoutMs}ms`
      });
    }, options.timeoutMs);

    child.on('close', (code) => {
      clearTimeout(timer);
      parser.flush();
      result.duration_ms = performance.now() - tierStartTime;
      result.exitCode = code === null ? result.exitCode : code;

      // Ensure that if exitCode != 0, it counts as failure
      if (result.exitCode !== 0 && result.failed === 0) {
        result.failed = 1;
        result.failures.push({
          name: `${tier.name} Process Exit`,
          error: stderrData || `Child process exited with code ${result.exitCode}`
        });
      }

      if (options.format === 'spec') {
        const statusColor = result.failed === 0 ? GREEN : RED;
        console.log(
          `  ${statusColor}${BOLD}Summary: ${result.passed}/${result.target} passed, ${result.failed} failed, ${result.skipped} skipped${RESET} ${DIM}(${result.duration_ms.toFixed(1)}ms)${RESET}`
        );
      }

      resolve(result);
    });

    child.on('error', (err) => {
      clearTimeout(timer);
      result.exitCode = 1;
      result.failed++;
      result.failures.push({
        name: 'Process Launch Error',
        error: err.message
      });
      result.duration_ms = performance.now() - tierStartTime;
      resolve(result);
    });
  });
}

// Master Orchestration Function
async function main() {
  const options = parseArgs();
  const overallStartTime = performance.now();

  if (options.format === 'spec') {
    console.log(`${BOLD}${MAGENTA}=================================================================${RESET}`);
    console.log(`${BOLD}${MAGENTA}  LA MESA DE DIRECCIÓN DE LA LIRA — E2E TEST SUITE RUNNER       ${RESET}`);
    console.log(`${BOLD}${MAGENTA}=================================================================${RESET}`);
    console.log(`${DIM}Host:${RESET} Node ${process.version} (${process.platform} ${process.arch})`);
    console.log(`${DIM}Tiers:${RESET} ${options.selectedTiers.join(', ')}`);
    console.log(`${DIM}Reports:${RESET} ${options.reportsDir}`);
  }

  const selectedTierConfigs = TIERS.filter((t) => options.selectedTiers.includes(t.id));
  const tierResults = {};
  const allFailures = [];
  let totalTests = 0;
  let totalPassed = 0;
  let totalFailed = 0;
  let totalSkipped = 0;
  let overallSuccess = true;

  for (const tier of selectedTierConfigs) {
    const res = await runTier(tier, options);
    tierResults[tier.key] = {
      name: tier.name,
      target: tier.target,
      total: res.total,
      passed: res.passed,
      failed: res.failed,
      skipped: res.skipped,
      duration_ms: Number(res.duration_ms.toFixed(1))
    };

    totalTests += res.total;
    totalPassed += res.passed;
    totalFailed += res.failed;
    totalSkipped += res.skipped;

    if (res.failures.length > 0 || res.exitCode !== 0) {
      overallSuccess = false;
      allFailures.push(
        ...res.failures.map((f) => ({
          tier: tier.name,
          name: f.name,
          error: f.diagnostics ? f.diagnostics.error : f.error
        }))
      );
      if (options.bail) {
        if (options.format === 'spec') {
          console.log(`\n${RED}${BOLD}Execution bailed due to failure in ${tier.name}.${RESET}`);
        }
        break;
      }
    }
  }

  const overallDuration = performance.now() - overallStartTime;

  // Build Summary Object
  const summaryReport = {
    timestamp: new Date().toISOString(),
    environment: {
      nodeVersion: process.version,
      platform: process.platform,
      arch: process.arch
    },
    summary: {
      status: overallSuccess ? 'PASSED' : 'FAILED',
      total: totalTests,
      passed: totalPassed,
      failed: totalFailed,
      skipped: totalSkipped,
      duration_ms: Number(overallDuration.toFixed(1)),
      exitCode: overallSuccess ? 0 : 1
    },
    tiers: tierResults,
    failures: allFailures
  };

  // Write Report to Disk
  try {
    fs.mkdirSync(options.reportsDir, { recursive: true });
    const summaryPath = path.join(options.reportsDir, 'summary.json');
    fs.writeFileSync(summaryPath, JSON.stringify(summaryReport, null, 2), 'utf8');

    const timestampStr = new Date().toISOString().replace(/[:.]/g, '-');
    const timestampedReportPath = path.join(options.reportsDir, `report_${timestampStr}.json`);
    fs.writeFileSync(timestampedReportPath, JSON.stringify(summaryReport, null, 2), 'utf8');

    if (options.format === 'spec') {
      console.log(`\n${DIM}Wrote summary report to:${RESET} ${summaryPath}`);
    }
  } catch (err) {
    console.error(`Failed to write summary report: ${err.message}`);
  }

  // Final Output
  if (options.format === 'json') {
    console.log(JSON.stringify(summaryReport, null, 2));
  } else if (options.format === 'spec') {
    console.log(`\n${BOLD}${MAGENTA}=================================================================${RESET}`);
    if (overallSuccess) {
      console.log(`${GREEN}${BOLD}  ✔ ALL TESTS PASSED SUCCESSFULLY!${RESET}`);
    } else {
      console.log(`${RED}${BOLD}  ✖ TEST SUITE RUN COMPLETED WITH FAILURES${RESET}`);
    }
    console.log(`${BOLD}  Total:${RESET} ${totalTests} | ${GREEN}Passed:${RESET} ${totalPassed} | ${RED}Failed:${RESET} ${totalFailed} | ${YELLOW}Skipped:${RESET} ${totalSkipped}`);
    console.log(`${BOLD}  Duration:${RESET} ${overallDuration.toFixed(1)} ms`);
    console.log(`${BOLD}${MAGENTA}=================================================================${RESET}\n`);
  }

  process.exit(overallSuccess ? 0 : 1);
}

main().catch((err) => {
  console.error('Fatal runner error:', err);
  process.exit(1);
});
