import type { Patient, PatientId, QueueEntry, RankedQueueEntry, RankingSnapshot, DomainEngineState, WeightProfileId, WeightProfileDef, TieBreakReason, ArbitrationDecision, BedRecommendation, Bed, BedStats, NormalizationMode } from './types';
import { SurvivalAdapter } from './realSurvivalAdapter';

export const PROFILES: Record<WeightProfileId, WeightProfileDef> = {
    'severity-dominant': { id: 'severity-dominant', name: 'Severity Dominant', wSeverity: 0.5, wSurvival: 0.3, wWait: 0.2 },
    'balanced': { id: 'balanced', name: 'Balanced', wSeverity: 0.4, wSurvival: 0.3, wWait: 0.3 },
    'severity-heavy': { id: 'severity-heavy', name: 'Severity Heavy', wSeverity: 0.6, wSurvival: 0.25, wWait: 0.15 }
};

const NORM_EPSILON = 1e-9;

export class DomainEngine {
    private state: DomainEngineState;
    private internalTime: number;
    private survivalAdapter: SurvivalAdapter;
    private activeProfileId: WeightProfileId;
    private normalizationMode: NormalizationMode;
    private nextBedSeq: number;
    public readonly WAIT_HORIZON_MS = 24 * 60 * 60 * 1000; // 24 hours
    public readonly DEFAULT_BED_CAPACITY = 20;
    public readonly MAX_BED_CAPACITY = 60;

    constructor() {
        this.internalTime = Date.now();
        this.survivalAdapter = new SurvivalAdapter();
        this.activeProfileId = 'severity-dominant';
        this.normalizationMode = 'cohort-fair';
        this.nextBedSeq = this.DEFAULT_BED_CAPACITY + 1;
        this.state = {
            patients: {},
            queue: [],
            snapshots: [],
            arbitrationDecisions: [],
            pendingRecommendation: null,
            beds: [],
        };
        this.initializeInventory();
    }

    // ── Bed inventory ──────────────────────────────────────────────────────────
    // Default ICU capacity with ~65% of beds pre-occupied by in-house patients so
    // the ward starts in a realistic mid-shift state (discharges are possible).
    private initializeInventory(): void {
        const preOccupied = Math.round(this.DEFAULT_BED_CAPACITY * 0.65);
        const beds: Bed[] = [];
        for (let i = 1; i <= this.DEFAULT_BED_CAPACITY; i++) {
            const occupied = i <= preOccupied;
            beds.push({
                id: `ICU-${String(i).padStart(2, '0')}`,
                status: occupied ? 'occupied' : 'free',
                patientId: occupied ? `INP-${String(i).padStart(2, '0')}` : undefined,
                occupiedSince: occupied ? this.internalTime - Math.min(11 * 60 * 60 * 1000, (i * 37 + 90) * 60 * 1000) : undefined,
            });
        }
        this.state.beds = beds;
        this.nextBedSeq = this.DEFAULT_BED_CAPACITY + 1;
    }

    public getBedInventory(): Bed[] {
        return [...this.state.beds];
    }

    public getPatients(): Record<PatientId, Patient> {
        return { ...this.state.patients };
    }

    public getBedStats(): BedStats {
        const total = this.state.beds.length;
        const occupied = this.state.beds.filter(b => b.status === 'occupied').length;
        const maintenance = this.state.beds.filter(b => b.status === 'maintenance').length;
        const free = total - occupied - maintenance;
        return {
            total,
            free,
            occupied,
            maintenance,
            occupancyRate: total === 0 ? 0 : (occupied / total),
        };
    }

    private makeBed(): Bed {
        const bed: Bed = { id: `ICU-${String(this.nextBedSeq).padStart(2, '0')}`, status: 'free' };
        this.nextBedSeq += 1;
        return bed;
    }

    public addBed(): Bed | null {
        if (this.state.beds.length >= this.MAX_BED_CAPACITY) return null;
        const bed = this.makeBed();
        this.state.beds.push(bed);
        return bed;
    }

    // Remove the last bed that is not occupied (occupied beds can never be dropped)
    public removeBed(): Bed | null {
        for (let i = this.state.beds.length - 1; i >= 0; i--) {
            if (this.state.beds[i].status !== 'occupied') {
                return this.state.beds.splice(i, 1)[0];
            }
        }
        return null;
    }

    public setCapacity(target: number): number {
        const clamped = Math.max(1, Math.min(this.MAX_BED_CAPACITY, Math.round(target)));
        while (this.state.beds.length < clamped) {
            if (!this.addBed()) break;
        }
        while (this.state.beds.length > clamped) {
            if (!this.removeBed()) break; // stop early if only occupied beds remain
        }
        return this.state.beds.length;
    }

    // Command: toggle a non-occupied bed between free and maintenance
    public toggleMaintenance(bedId: string): Bed | null {
        const bed = this.state.beds.find(b => b.id === bedId);
        if (!bed || bed.status === 'occupied') return null;
        bed.status = bed.status === 'maintenance' ? 'free' : 'maintenance';
        return bed;
    }

    // First free bed available for allocation (explicit pick wins when valid)
    private pickFreeBed(preferredBedId?: string): Bed | null {
        if (preferredBedId) {
            const preferred = this.state.beds.find(b => b.id === preferredBedId);
            if (preferred && preferred.status === 'free') return preferred;
        }
        return this.state.beds.find(b => b.status === 'free') ?? null;
    }

    // Command: discharge an occupied bed — it becomes free and the arbitration
    // loop surfaces a recommendation for the newly opened capacity.
    public dischargeBed(bedId?: string): BedRecommendation | null {
        let bed: Bed | undefined;
        if (bedId) {
            bed = this.state.beds.find(b => b.id === bedId && b.status === 'occupied');
        } else {
            // Longest-occupied bed first (earliest occupiedSince)
            bed = this.state.beds
                .filter(b => b.status === 'occupied')
                .sort((a, b) => (a.occupiedSince ?? this.internalTime) - (b.occupiedSince ?? this.internalTime))[0];
        }
        if (!bed) return null;

        bed.status = 'free';
        bed.patientId = undefined;
        bed.occupiedSince = undefined;

        const ranked = this.reRank(`Bed Freed: ${bed.id}`);
        if (ranked.length === 0) return null;

        const recommendation: BedRecommendation = {
            recommendedEntry: ranked[0],
            allCandidates: ranked,
            bedFreedAt: this.internalTime,
            recommendedBedId: bed.id,
        };
        this.state.pendingRecommendation = recommendation;
        return recommendation;
    }

    // Legacy alias kept for existing consumers (simulation script)
    public freeBed(): BedRecommendation | null {
        return this.dischargeBed();
    }

    // Occupy a free bed with a patient at confirmation time
    private occupyBed(bed: Bed, patientId: PatientId): void {
        bed.status = 'occupied';
        bed.patientId = patientId;
        bed.occupiedSince = this.internalTime;
    }

    public getCurrentTime(): number {
        return this.internalTime;
    }

    public getActiveProfile(): WeightProfileDef {
        return PROFILES[this.activeProfileId];
    }

    public getNormalizationMode(): NormalizationMode {
        return this.normalizationMode;
    }

    public selectNormalizationMode(mode: NormalizationMode): RankedQueueEntry[] {
        if (this.normalizationMode === mode) {
            return this.getCurrentRankedQueue();
        }
        this.normalizationMode = mode;
        const label = mode === 'cohort-fair' ? 'Cohort-Fair (min–max)' : 'Absolute';
        return this.reRank(`Normalization Switched: ${label}`);
    }

    public selectWeightProfile(profileId: WeightProfileId): RankedQueueEntry[] {
        this.activeProfileId = profileId;
        return this.reRank(`Profile Switched: ${PROFILES[profileId].name}`);
    }

    // Fast-forward time (e.g. for simulation)
    public advanceTime(ms: number): RankedQueueEntry[] {
        this.internalTime += ms;
        return this.reRank('Time Advanced / Recompute');
    }

    // Command: clinician confirms the recommended allocation
    public confirmAllocation(bedId?: string): ArbitrationDecision | null {
        const rec = this.state.pendingRecommendation;
        if (!rec) return null;

        const bed = this.pickFreeBed(bedId ?? rec.recommendedBedId);
        if (!bed) return null; // no serviceable bed — refuse before mutating state

        const snapshot = this.state.snapshots[this.state.snapshots.length - 1];
        const decision: ArbitrationDecision = {
            id: `ARB-${Math.random().toString(36).substr(2, 8).toUpperCase()}`,
            timestamp: this.internalTime,
            bedFreedAt: rec.bedFreedAt,
            recommendedPatientId: rec.recommendedEntry.patient.id,
            allocatedPatientId: rec.recommendedEntry.patient.id,
            outcome: 'confirmed',
            snapshotAtDecision: snapshot,
        };

        this.state.arbitrationDecisions.push(decision);
        this.occupyBed(bed, rec.recommendedEntry.patient.id);
        // Remove the allocated patient from the queue
        this.state.queue = this.state.queue.filter(
            e => e.patientId !== rec.recommendedEntry.patient.id
        );
        this.state.pendingRecommendation = null;
        this.reRank(`Allocation Confirmed: ${rec.recommendedEntry.patient.name} → ${bed.id}`);
        return decision;
    }

    // Command: clinician deviates — picks a different patient
    public recordDeviation(patientId: PatientId, reason: string, bedId?: string): ArbitrationDecision | null {
        const rec = this.state.pendingRecommendation;
        if (!rec) return null;

        const allocatedEntry = rec.allCandidates.find(c => c.patient.id === patientId);
        if (!allocatedEntry) return null;

        const bed = this.pickFreeBed(bedId ?? rec.recommendedBedId);
        if (!bed) return null; // no serviceable bed — refuse before mutating state

        const snapshot = this.state.snapshots[this.state.snapshots.length - 1];
        const decision: ArbitrationDecision = {
            id: `ARB-${Math.random().toString(36).substr(2, 8).toUpperCase()}`,
            timestamp: this.internalTime,
            bedFreedAt: rec.bedFreedAt,
            recommendedPatientId: rec.recommendedEntry.patient.id,
            allocatedPatientId: patientId,
            outcome: 'deviation',
            deviationReason: reason,
            snapshotAtDecision: snapshot,
        };

        this.state.arbitrationDecisions.push(decision);
        this.occupyBed(bed, patientId);
        // Remove the actually-allocated patient from the queue
        this.state.queue = this.state.queue.filter(e => e.patientId !== patientId);
        this.state.pendingRecommendation = null;
        this.reRank(`Deviation: ${allocatedEntry.patient.name} → ${bed.id} (recommended: ${rec.recommendedEntry.patient.name})`);
        return decision;
    }

    public getPendingRecommendation(): BedRecommendation | null {
        return this.state.pendingRecommendation;
    }

    public getArbitrationDecisions(): ArbitrationDecision[] {
        return this.state.arbitrationDecisions;
    }

    // Command: register Patient and open a Queue Entry
    public registerAndQueuePatient(
        id: PatientId,
        name: string,
        sofaScore: number,
        age: number,
        comorbidities: number,
        arrivalTime?: number,
    ): RankedQueueEntry[] {
        const patient: Patient = { id, name, sofaScore, age, comorbidities };
        this.state.patients[id] = patient;
        
        const entry: QueueEntry = { patientId: id, arrivalTime: arrivalTime ?? this.internalTime };
        this.state.queue.push(entry);

        return this.reRank(`Patient Arrival: ${name}`);
    }

    // Command: bulk-load patients from archive CSVs (normalizes historical dates to an active 12-hour shift window)
    public loadArchivePatients(
        entries: Array<{ patient: Patient; arrivalTime: number }>,
        trigger = 'Archive Data Loaded',
    ): RankedQueueEntry[] {
        this.state.patients = {};
        this.state.queue = [];
        this.state.snapshots = [];
        this.state.arbitrationDecisions = [];
        this.state.pendingRecommendation = null;
        this.initializeInventory();

        if (entries.length === 0) return [];

        const now = Date.now();
        this.internalTime = now;

        // Scale arrival times across a realistic active ICU shift window (0 to 12 hours ago)
        const count = entries.length;
        const maxWaitMs = 12 * 60 * 60 * 1000; // 12 hours maximum initial wait

        const sorted = [...entries].sort((a, b) => a.arrivalTime - b.arrivalTime);
        sorted.forEach(({ patient }, index) => {
            const waitOffsetMs = maxWaitMs * ((count - 1 - index) / Math.max(1, count - 1));
            const arrivalTime = now - Math.round(waitOffsetMs);

            this.state.patients[patient.id] = patient;
            this.state.queue.push({ patientId: patient.id, arrivalTime });
        });

        return this.reRank(trigger);
    }

    // Query: current ranked queue
    public getCurrentRankedQueue(): RankedQueueEntry[] {
        if (this.state.snapshots.length === 0) return [];
        return this.state.snapshots[this.state.snapshots.length - 1].queue;
    }

    // Re-rank internal logic
    private reRank(trigger: string): RankedQueueEntry[] {
        // Find previous ranks
        const previousSnapshot = this.state.snapshots.length > 0 
            ? this.state.snapshots[this.state.snapshots.length - 1] 
            : null;
            
        const previousRanks = new Map<PatientId, number>();
        if (previousSnapshot) {
            previousSnapshot.queue.forEach((item, index) => {
                previousRanks.set(item.entry.patientId, index);
            });
        }

        // Compute raw (absolute) factors for every waiting patient first
        const raw = this.state.queue.map(entry => {
            const patient = this.state.patients[entry.patientId];

            const severityRaw = patient.sofaScore / 24; // linear severity normalization

            const timeWaitingMs = Math.max(0, this.internalTime - entry.arrivalTime);
            const waitRatio = Math.min(1, timeWaitingMs / this.WAIT_HORIZON_MS);
            const waitFactor = Math.pow(waitRatio, 2); // Saturating quadratic curve

            const prediction = this.survivalAdapter.predictSurvival(patient);
            const survivalRaw = prediction.probability;

            return { entry, patient, severityRaw, survivalRaw, waitFactor, prediction };
        });

        // Cohort-fair normalization: rescale severity & survival to the min–max
        // range actually present in the current waiting cohort, so nobody is
        // penalized by the absolute scale when the whole ward is (for example)
        // uniformly severe. Wait keeps its policy-anchored 24h horizon scale.
        // Degenerate cohorts (empty or single-value range) fall back to the
        // absolute normalization. The additive weighted-sum decomposition is
        // preserved either way (spec: attributable per-factor breakdown).
        let sevMin = Infinity, sevMax = -Infinity, surMin = Infinity, surMax = -Infinity;
        if (this.normalizationMode === 'cohort-fair') {
            for (const r of raw) {
                if (r.severityRaw < sevMin) sevMin = r.severityRaw;
                if (r.severityRaw > sevMax) sevMax = r.severityRaw;
                if (r.survivalRaw < surMin) surMin = r.survivalRaw;
                if (r.survivalRaw > surMax) surMax = r.survivalRaw;
            }
        }
        const fairOrAbsolute = (v: number, min: number, max: number, fallback: number): number => {
            if (this.normalizationMode !== 'cohort-fair') return fallback;
            if (max - min < NORM_EPSILON) return fallback; // single-valued cohort → absolute scale
            return (v - min) / (max - min);
        };

        const profile = PROFILES[this.activeProfileId];
        const ranked: RankedQueueEntry[] = raw.map(r => {
            const severityFactor = fairOrAbsolute(r.severityRaw, sevMin, sevMax, r.severityRaw);
            const survivalFactor = fairOrAbsolute(r.survivalRaw, surMin, surMax, r.survivalRaw);
            const priorityScore = (profile.wSeverity * severityFactor) + (profile.wSurvival * survivalFactor) + (profile.wWait * r.waitFactor);

            return {
                entry: r.entry,
                patient: r.patient,
                priorityScore,
                factors: {
                    severity: severityFactor,
                    survival: survivalFactor,
                    wait: r.waitFactor
                },
                rankMovement: 'new',
                shapAttributions: r.prediction.shapAttribution,
                tieBreakReasons: []
            };
        });

        // Sort descending by priority score (rounded to 2dp for tie detection)
        ranked.sort((a, b) => {
            const aRound = Math.round(a.priorityScore * 100) / 100;
            const bRound = Math.round(b.priorityScore * 100) / 100;
            if (aRound !== bRound) return bRound - aRound;
            // Tie-Break Cascade: severity → survival → wait → creation
            return this.tieBreak(a, b);
        });

        // Identify tie groups and attach per-entry reasoning
        this.annotateTieBreakReasons(ranked);

        // Calculate rank movement
        ranked.forEach((item, index) => {
            const prevRank = previousRanks.get(item.entry.patientId);
            if (prevRank === undefined) {
                item.rankMovement = 'new';
            } else if (index < prevRank) {
                item.rankMovement = 'up';
            } else if (index > prevRank) {
                item.rankMovement = 'down';
            } else {
                item.rankMovement = 'unchanged';
            }
        });

        const snapshot: RankingSnapshot = {
            timestamp: this.internalTime,
            trigger,
            profile: this.activeProfileId,
            normalizationMode: this.normalizationMode,
            queue: ranked
        };

        this.state.snapshots.push(snapshot);
        return ranked;
    }


    // Tie-Break Cascade comparator: returns negative if a should rank higher
    private tieBreak(a: RankedQueueEntry, b: RankedQueueEntry): number {
        // Stage 1: higher severity wins
        if (a.factors.severity !== b.factors.severity) {
            return b.factors.severity - a.factors.severity;
        }
        // Stage 2: higher survival wins
        if (a.factors.survival !== b.factors.survival) {
            return b.factors.survival - a.factors.survival;
        }
        // Stage 3: longer wait wins (bigger waitFactor = waited longer)
        if (a.factors.wait !== b.factors.wait) {
            return b.factors.wait - a.factors.wait;
        }
        // Stage 4: earlier Queue Entry creation wins (smaller arrivalTime = arrived first)
        return a.entry.arrivalTime - b.entry.arrivalTime;
    }

    // Walk the sorted ranked array; for any group of entries with the same
    // rounded score, record which cascade stages were checked and what happened.
    private annotateTieBreakReasons(ranked: RankedQueueEntry[]): void {
        let i = 0;
        while (i < ranked.length) {
            // Find the end of the tied group
            let j = i + 1;
            while (
                j < ranked.length &&
                Math.round(ranked[j].priorityScore * 100) / 100 ===
                Math.round(ranked[i].priorityScore * 100) / 100
            ) {
                j++;
            }

            if (j - i > 1) {
                // There are at least 2 entries with equal rounded score — annotate all of them
                const group = ranked.slice(i, j);
                for (const entry of group) {
                    const reasons: TieBreakReason[] = [];

                    // Compare this entry against every other entry in the group
                    // and record the cascade reasoning relative to the closest neighbour
                    // (we take the first member of the group as the reference)
                    const ref = group.find(g => g !== entry);
                    if (!ref) continue;

                    const stages: Array<{
                        stage: TieBreakReason['stage'];
                        label: string;
                        selfVal: number;
                        refVal: number;
                    }> = [
                        { stage: 'severity', label: 'Severity', selfVal: entry.factors.severity, refVal: ref.factors.severity },
                        { stage: 'survival', label: 'Survival', selfVal: entry.factors.survival, refVal: ref.factors.survival },
                        { stage: 'wait',     label: 'Wait',     selfVal: entry.factors.wait,     refVal: ref.factors.wait },
                        { stage: 'creation', label: 'Arrival Time',
                          selfVal: entry.entry.arrivalTime, refVal: ref.entry.arrivalTime },
                    ];

                    for (const s of stages) {
                        const outcome: TieBreakReason['outcome'] =
                            s.selfVal > s.refVal ? 'won' :
                            s.selfVal < s.refVal ? 'lost' : 'tied';
                        reasons.push({
                            stage: s.stage,
                            label: s.label,
                            selfValue: s.selfVal,
                            opponentValue: s.refVal,
                            outcome,
                        });
                        if (outcome !== 'tied') break; // cascade stops once a stage decides
                    }

                    entry.tieBreakReasons = reasons;
                }
            }

            i = j;
        }
    }

    public getSnapshots(): RankingSnapshot[] {

        return this.state.snapshots;
    }
}
