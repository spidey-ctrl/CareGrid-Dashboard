/**
 * CareGrid — End-to-End Multi-Patient Arbitration Simulation
 * =========================================================
 * Simulates a realistic ICU triage workflow across time:
 *   1. Multiple patient arrivals with varying SOFA, age, and comorbidities.
 *   2. Tie-break cascade resolution on equal priority scores.
 *   3. Dynamic re-ranking as time advances (quadratic wait-time curves).
 *   4. Bed freeing -> Clinical Recommendation -> Confirmation.
 *   5. Second bed freeing -> Clinical Recommendation -> Deviation with logged reason.
 *   6. Audit Trail summary.
 */

import { DomainEngine } from '../src/engine/engine';

console.log('=' .repeat(65));
console.log('   CAREGRID — END-TO-END ICU ARBITRATION SIMULATION');
console.log('=' .repeat(65));

const engine = new DomainEngine();
const startTime = engine.getCurrentTime();

// ── Step 1: Register 4 Patients ──────────────────────────────────────────────
console.log('\n[STEP 1] Patients arrive in Emergency / Triage');
console.log('-'.repeat(65));

engine.registerAndQueuePatient('PT-001', 'Alice Vance',    14, 65, 3, startTime);
engine.registerAndQueuePatient('PT-002', 'Bob Smith',      14, 68, 3, startTime + 1000); // Same SOFA/age/comorb, arrived 1s later
engine.registerAndQueuePatient('PT-003', 'Carol Danvers',  18, 52, 1, startTime + 2000); // High SOFA, young
engine.registerAndQueuePatient('PT-004', 'David Miller',   10, 80, 5, startTime + 3000); // Lower SOFA, older

printQueue(engine, 'Initial Queue State after Arrivals');

// ── Step 2: Time Advances by 6 Hours ──────────────────────────────────────────
console.log('\n[STEP 2] Fast-forwarding internal clock by 6 Hours...');
console.log('-'.repeat(65));
engine.advanceTime(6 * 60 * 60 * 1000);
printQueue(engine, 'Queue State at +6 Hours (Wait time saturating)');

// ── Step 3: ICU Bed 1 Freed -> Recommendation & Confirmation ─────────────────
console.log('\n[STEP 3] ICU Bed #1 Freed — Triggering Priority Recommendation');
console.log('-'.repeat(65));

const rec1 = engine.freeBed();
if (rec1) {
  console.log(`RECOMMENDED FOR BED #1: ${rec1.recommendedEntry.patient.name} (${rec1.recommendedEntry.patient.id})`);
  console.log(`  Priority Score: ${rec1.recommendedEntry.priorityScore.toFixed(4)}`);
  console.log(`  SOFA: ${rec1.recommendedEntry.patient.sofaScore} | Survival: ${(rec1.recommendedEntry.factors.survival * 100).toFixed(1)}%`);

  console.log('\nClinician action: CONFIRM ALLOCATION');
  const decision1 = engine.confirmAllocation();
  console.log(`Decision Logged -> ID: ${decision1?.id} | Outcome: ${decision1?.outcome.toUpperCase()}`);
}

printQueue(engine, 'Queue State after Bed #1 Allocation');

// ── Step 4: Time Advances by another 4 Hours & New Patient Arrives ─────────────
console.log('\n[STEP 4] 4 Hours Pass & High-Acuity Patient Arrives');
console.log('-'.repeat(65));
engine.advanceTime(4 * 60 * 60 * 1000);
engine.registerAndQueuePatient('PT-005', 'Eve Polastri', 20, 45, 0, engine.getCurrentTime());

printQueue(engine, 'Queue State at +10 Hours');

// ── Step 5: ICU Bed 2 Freed -> Clinical Deviation ─────────────────────────────
console.log('\n[STEP 5] ICU Bed #2 Freed — Recommendation vs Clinical Deviation');
console.log('-'.repeat(65));

const rec2 = engine.freeBed();
if (rec2) {
  console.log(`RECOMMENDED FOR BED #2: ${rec2.recommendedEntry.patient.name} (${rec2.recommendedEntry.patient.id})`);

  // Clinician decides to allocate to Carol Danvers instead due to emergency surgical contraindication
  const candidate = rec2.allCandidates.find(c => c.patient.name.includes('Carol')) ?? rec2.allCandidates[1];
  console.log(`\nClinician action: DEVIATE -> Selected ${candidate.patient.name}`);
  const reason = 'Emergency surgical stabilization override requested by attending surgeon.';
  console.log(`Reason: "${reason}"`);

  const decision2 = engine.recordDeviation(candidate.patient.id, reason);
  console.log(`Decision Logged -> ID: ${decision2?.id} | Outcome: ${decision2?.outcome.toUpperCase()}`);
}

printQueue(engine, 'Final Queue State after Bed #2 Allocation');

// ── Step 6: Summary Audit Trail ───────────────────────────────────────────────
console.log('\n[STEP 6] Complete Arbitration Audit Trail');
console.log('='.repeat(65));
const decisions = engine.getArbitrationDecisions();
decisions.forEach((d, i) => {
  console.log(`[Decision #${i + 1}] ID: ${d.id}`);
  console.log(`  Outcome:     ${d.outcome.toUpperCase()}`);
  console.log(`  Recommended: ${d.recommendedPatientId}`);
  console.log(`  Allocated:   ${d.allocatedPatientId}`);
  if (d.deviationReason) {
    console.log(`  Reason:      "${d.deviationReason}"`);
  }
  console.log(`  Timestamp:   ${new Date(d.timestamp).toISOString()}`);
  console.log('-'.repeat(65));
});

console.log('\nSimulation successfully finished.\n');


// Helper: print formatted queue table
function printQueue(eng: DomainEngine, title: string) {
  console.log(`\n>>> ${title}`);
  const q = eng.getCurrentRankedQueue();
  if (q.length === 0) {
    console.log('    (Queue is empty)');
    return;
  }
  console.table(
    q.map((item, index) => ({
      Rank: `#${index + 1}`,
      ID: item.patient.id,
      Name: item.patient.name,
      Score: item.priorityScore.toFixed(4),
      SOFA: item.patient.sofaScore,
      'Surv %': `${(item.factors.survival * 100).toFixed(1)}%`,
      'Wait %': `${(item.factors.wait * 100).toFixed(1)}%`,
      Movement: item.rankMovement,
      'TieBreak Reason': item.tieBreakReasons.length > 0 ? item.tieBreakReasons.map(r => `${r.label}:${r.outcome}`).join(', ') : 'None'
    }))
  );
}
