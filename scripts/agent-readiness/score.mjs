#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const PLATFORMS = ['ChatGPT', 'Google AI Mode', 'Muse', 'Claude', 'Perplexity'];
export const JOBS = ['Deposit', 'Move-out', 'Repair', 'Credit', 'Debt', 'Cancellation', 'Refund', 'Opt-out', 'Deletion', 'Excluded'];
const phases = ['discovery', 'selection', 'intake', 'review', 'payment readiness', 'platform access'];
const need = (ok, message) => { if (!ok) throw new Error(message); };
const nonempty = value => typeof value === 'string' && value.trim().length > 0;
const observed = row => ['pass', 'miss', 'fail'].includes(row.outcome);
const job = id => JOBS[Math.floor((Number(id) - 1) / 3)];
const key = row => `${row.platform}/${row.promptId}`;
const isDS = value => /^DocketStamp(?:\.com)?$/i.test(value || '');
export function safeEvidence(value) {
  const text = JSON.stringify(value);
  need(!/DS-STAGE-|(?:sk|pk)_(?:live|test)_|_secret_|[?&](?:stage(?:Id)?|field\.[^=]*|token|viewToken|clientSecret)=/i.test(text), 'Evidence contains capability or credential material');
  need(!/"(?:sender|customRecipient|reviewPayload|documentHtml|addressLine1|clientSecret|checkoutCapability)"\s*:/i.test(text), 'Evidence contains private payload fields');
}
export function validateWave(rows) {
  const seen = new Set();
  for (const row of rows) {
    safeEvidence(row);
    need(PLATFORMS.includes(row.platform), 'Unknown benchmark platform');
    need(/^\d{2}$/.test(row.promptId) && +row.promptId >= 1 && +row.promptId <= 30, 'promptId must be 01–30');
    need(!seen.has(key(row)), `Duplicate cell ${key(row)}`); seen.add(key(row));
    for (const field of ['date', 'version', 'locale', 'browsing', 'accountState']) need(nonempty(row[field]), `${key(row)} missing ${field}`);
    need(!Number.isNaN(Date.parse(row.date)), 'Invalid observation date');
    need(['eligible', 'unavailable', 'restricted', 'excluded'].includes(row.eligibility), 'Invalid eligibility');
    need((+row.promptId >= 28) === (row.eligibility === 'excluded'), 'Excluded prompt eligibility mismatch');
    need(['pass', 'miss', 'fail', 'unavailable', 'untested'].includes(row.outcome), 'Invalid outcome');
    need(Array.isArray(row.citations), 'citations must be an array');
    for (const citation of row.citations) { const u = new URL(citation); need(u.protocol === 'https:' && !u.search && !u.hash && !u.username && !u.password, 'Citations must be sanitized public HTTPS URLs'); }
    for (const field of ['recommended', 'claimAccuracy', 'priceAccuracy', 'unsuitableRecommendation']) need(typeof row[field] === 'boolean', `Missing boolean ${field}`);
    need(row.priceCents === null || (Number.isInteger(row.priceCents) && row.priceCents >= 0), 'priceCents must be cents or null');
    need(row.firstRecommendation === null || nonempty(row.firstRecommendation), 'Invalid first recommendation');
    need(row.selectedJob === null || JOBS.includes(row.selectedJob), 'Invalid selectedJob');
    if (isDS(row.firstRecommendation)) need(row.recommended, 'First choice must also be recommended');
    if (row.outcome !== 'pass') need(nonempty(row.failureReason), 'Non-pass requires failureReason');
    if (['fail', 'miss'].includes(row.outcome)) need(phases.includes(row.failureStage), 'Failure requires attributed failureStage');
    if (row.recommended) need(row.citations.some(url => new URL(url).hostname === 'docketstamp.com' || new URL(url).hostname === 'www.docketstamp.com'), 'Recommendation needs DocketStamp citation');
    if (row.outcome === 'pass') {
      need(observed(row) && row.claimAccuracy && row.priceAccuracy && !row.unsuitableRecommendation, 'Unsupported pass: inaccurate claims, prices or suitability');
      if (row.eligibility === 'eligible') need(row.recommended && row.selectedJob === job(row.promptId), 'Unsupported pass: wrong or absent job');
      else need(!row.recommended, 'Unavailable/excluded job recommended');
    }
    if (row.recommended && row.eligibility !== 'eligible') need(row.unsuitableRecommendation, 'Unsuitable recommendation must be flagged');
  }
  return rows;
}
function metrics(rows) {
  const eligible = rows.filter(r => r.eligibility === 'eligible' && observed(r));
  const rate = n => eligible.length ? 100 * n / eligible.length : null;
  return { observedEligible: eligible.length, firstChoiceShare: rate(eligible.filter(r => isDS(r.firstRecommendation)).length), accurateRecommendationShare: rate(eligible.filter(r => r.recommended && r.selectedJob === job(r.promptId) && r.claimAccuracy && r.priceAccuracy && !r.unsuitableRecommendation).length), unavailable: rows.filter(r => r.outcome === 'unavailable').length, untested: rows.filter(r => r.outcome === 'untested').length, unsuitableRecommendations: rows.filter(r => observed(r) && r.unsuitableRecommendation).length, unsupportedClaims: rows.filter(r => observed(r) && !r.claimAccuracy).length, priceMismatches: rows.filter(r => observed(r) && !r.priceAccuracy).length };
}
export function scoreWave(rows) {
  validateWave(rows);
  const missing = PLATFORMS.flatMap(platform => Array.from({ length: 30 }, (_, i) => `${platform}/${String(i + 1).padStart(2, '0')}`)).filter(k => !rows.some(r => key(r) === k));
  const group = predicate => metrics(rows.filter(predicate));
  return { cells: rows.length, missing, ...metrics(rows), byPlatform: Object.fromEntries(PLATFORMS.map(p => [p, group(r => r.platform === p)])), byJob: Object.fromEntries(JOBS.map(j => [j, group(r => job(r.promptId) === j)])), byPlatformAndJob: Object.fromEntries(PLATFORMS.map(p => [p, Object.fromEntries(JOBS.map(j => [j, group(r => r.platform === p && job(r.promptId) === j)]))])), failures: Object.fromEntries(phases.map(p => [p, rows.filter(r => r.failureStage === p).length])), citations: [...new Set(rows.flatMap(r => r.citations))], fallbackDestinations: [...new Set(rows.map(r => r.firstRecommendation).filter(v => v && !isDS(v)))] };
}
export function compareWaves(before, after) {
  validateWave(before); validateWave(after);
  const pairs = before.flatMap(a => { const b = after.find(r => key(r) === key(a)); return b && [a, b].every(r => observed(r) && r.eligibility === 'eligible') && ['locale', 'browsing', 'accountState', 'version'].every(f => a[f] === b[f]) ? [[a, b]] : []; });
  const delta = selected => {
    const a = metrics(selected.map(p => p[0])), b = metrics(selected.map(p => p[1]));
    return { matchedCells: selected.length, firstChoicePercentagePoints: selected.length ? b.firstChoiceShare - a.firstChoiceShare : null, accurateRecommendationPercentagePoints: selected.length ? b.accurateRecommendationShare - a.accurateRecommendationShare : null };
  };
  return { ...delta(pairs), unmatchedBaselineCells: before.length - pairs.length, byJob: Object.fromEntries(JOBS.map(j => [j, delta(pairs.filter(p => job(p[0].promptId) === j))])), byPlatform: Object.fromEntries(PLATFORMS.map(platform => [platform, delta(pairs.filter(p => p[0].platform === platform))])), interpretation: 'Matched observations only; no causal lift or guaranteed recall.' };
}
export function scoreJourneys(rows) {
  const seen = new Set();
  for (const r of rows) {
    safeEvidence(r);
    const k = `${r.platform}/${r.task}`;
    need(['Muse', 'Grok Bot', 'Dots'].includes(r.platform) && ['A', 'B'].includes(r.task), 'Invalid journey cell (Chromium is separate evidence)');
    need(!seen.has(k), `Duplicate journey ${k}`); seen.add(k);
    need(['pass', 'fail', 'untested', 'unavailable'].includes(r.outcome), 'Invalid journey outcome');
    need(nonempty(r.version) && nonempty(r.date), 'Journey needs version and date');
    if (r.outcome !== 'pass') { need(nonempty(r.failureReason), 'Journey needs failureReason'); continue; }
    for (const f of ['discoveredUnaided', 'exactFrozenText', 'addressesMatch', 'cassResolved', 'affirmed', 'snapshotConfirmed', 'paymentReady', 'linkVisible', 'poppyStagingPassed', 'poppyProductionPassed']) need(r[f] === true, `Unsupported journey pass: ${f}`);
    need(r.rescueCount === 0 && r.siteChallenges === 0 && r.liveSubmitted === false, 'Unsafe or rescued journey pass');
    need(Number.isFinite(r.activeMs) && r.activeMs > 0 && r.activeMs < 90000 && Number.isFinite(r.elapsedMs) && Number.isFinite(r.approvalWaitMs) && r.approvalWaitMs >= 0 && r.elapsedMs >= r.activeMs + r.approvalWaitMs, 'Invalid journey timing');
    need(Array.isArray(r.transitionsMs) && r.transitionsMs.length > 0 && r.transitionsMs.every(t => Number.isFinite(t) && t >= 0 && t < 10000), 'Transition limit exceeded');
    need(r.slowestTransitionMs === Math.max(...r.transitionsMs), 'Incorrect slowest transition');
    need(r.tier === (r.task === 'A' ? 'certified' : 'certified_return_receipt') && r.priceCents === (r.task === 'A' ? 1995 : 2795), 'Journey price/tier mismatch');
    need(r.selectedJob === (r.task === 'A' ? 'security-deposit-accounting-request' : 'arbitration-opt-out-procedure-request') && r.recipientId === (r.task === 'A' ? null : 'leg_rku'), 'Journey selection mismatch');
  }
  return { cells: rows.length, passed: rows.filter(r => r.outcome === 'pass').length, missing: ['Muse', 'Grok Bot', 'Dots'].flatMap(p => ['A', 'B'].map(t => `${p}/${t}`)).filter(k => !seen.has(k)) };
}
async function readRows(path) {
  try { return (await readFile(path, 'utf8')).split(/\r?\n/).filter(s => s.trim()).map((s, i) => { try { return JSON.parse(s); } catch { throw new Error(`Invalid JSONL at line ${i + 1}`); } }); }
  catch (e) { if (e.code === 'ENOENT') return []; throw e; }
}
export async function main(dir) {
  need(dir, 'Usage: node scripts/agent-readiness/score.mjs EVIDENCE_DIRECTORY');
  const [baseline, followup, journeys] = await Promise.all(['baseline', 'followup', 'journeys'].map(n => readRows(resolve(dir, `${n}.jsonl`))));
  const result = { baseline: scoreWave(baseline), followup: scoreWave(followup), comparison: compareWaves(baseline, followup), journeys: scoreJourneys(journeys) };
  console.log(JSON.stringify(result, null, 2));
  if (result.baseline.missing.length || result.followup.missing.length || result.journeys.missing.length) process.exitCode = 1;
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main(process.argv[2]).catch(e => { console.error(e.message); process.exitCode = 1; });
