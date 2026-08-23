export type PatientId = string;

export type WeightProfileId = 'severity-dominant' | 'balanced' | 'severity-heavy';

export type NormalizationMode = 'absolute' | 'cohort-fair';

export type BedStatus = 'free' | 'occupied' | 'maintenance';

export interface Bed {
    id: string;
    status: BedStatus;
    patientId?: PatientId;
    occupiedSince?: number;
}

export interface BedStats {
    total: number;
    free: number;
    occupied: number;
    maintenance: number;
    occupancyRate: number; // 0-1
}

export interface WeightProfileDef {
    id: WeightProfileId;
    name: string;
    wSeverity: number;
    wSurvival: number;
    wWait: number;
}

export interface ClinicalVitals {
    hr: number;           // Heart Rate (bpm)
    sysBp: number;        // Systolic BP (mmHg)
    diasBp: number;       // Diastolic BP (mmHg)
    map: number;          // Mean Arterial Pressure (mmHg)
    respRate: number;     // Respiratory Rate (breaths/min)
    temp: number;         // Temperature (°C)
    sao2: number;         // Oxygen Saturation (%)
    gcs: number;          // Glasgow Coma Scale (3-15)
    pao2: number;         // PaO2 (mmHg)
    fio2: number;         // FiO2 (%)
    creatinine: number;   // Creatinine (mg/dL)
    bilirubin: number;    // Bilirubin (mg/dL)
    platelets: number;    // Platelets (x10^3 / uL)
    wbc: number;          // White Blood Cell count (k/uL)
}

export interface Patient {
    id: PatientId;
    name: string;
    sofaScore: number; // 0-24
    age: number;
    comorbidities: number; // count
    vitals?: ClinicalVitals;
}

export interface QueueEntry {
    patientId: PatientId;
    arrivalTime: number; // timestamp
}

export interface FactorBreakdown {
    severity: number;
    survival: number;
    wait: number;
}

export interface TieBreakReason {
    stage: 'severity' | 'survival' | 'wait' | 'creation';
    label: string;
    selfValue: number;
    opponentValue: number;
    outcome: 'won' | 'lost' | 'tied';
}

export interface RankedQueueEntry {
    entry: QueueEntry;
    patient: Patient;
    priorityScore: number;
    factors: FactorBreakdown;
    rankMovement: 'up' | 'down' | 'unchanged' | 'new';
    shapAttributions: Record<string, number>;
    tieBreakReasons: TieBreakReason[];
}

export interface RankingSnapshot {
    timestamp: number;
    trigger: string;
    profile: WeightProfileId;
    normalizationMode?: NormalizationMode;
    queue: RankedQueueEntry[];
}

export type ArbitrationOutcome = 'confirmed' | 'deviation';

export interface ArbitrationDecision {
    id: string;
    timestamp: number;
    bedFreedAt: number;
    recommendedPatientId: PatientId;
    allocatedPatientId: PatientId;
    outcome: ArbitrationOutcome;
    deviationReason?: string;
    snapshotAtDecision: RankingSnapshot;
}

export interface BedRecommendation {
    recommendedEntry: RankedQueueEntry;
    allCandidates: RankedQueueEntry[];
    bedFreedAt: number;
    recommendedBedId?: string;
}

export interface DomainEngineState {
    patients: Record<PatientId, Patient>;
    queue: QueueEntry[];
    snapshots: RankingSnapshot[];
    arbitrationDecisions: ArbitrationDecision[];
    pendingRecommendation: BedRecommendation | null;
    beds: Bed[];
}
