import type { Patient } from './types';

export interface SurvivalPrediction {
    probability: number;
    shapAttribution: Record<string, number>;
}

export class SurvivalAdapter {
    // A deterministic fake model for Ticket 3
    public predictSurvival(patient: Patient): SurvivalPrediction {
        // Base survival
        let probability = 0.95;
        const shap: Record<string, number> = {};

        // Age factor: penalty for age > 50
        const agePenalty = patient.age > 50 ? (patient.age - 50) * 0.005 : 0;
        probability -= agePenalty;
        shap['Age'] = -agePenalty;

        // Comorbidity factor: penalty
        const comorbPenalty = patient.comorbidities * 0.05;
        probability -= comorbPenalty;
        shap['Comorbidities'] = -comorbPenalty;

        // SOFA factor: penalty
        const sofaPenalty = patient.sofaScore * 0.02;
        probability -= sofaPenalty;
        shap['SOFA Score'] = -sofaPenalty;

        // Ensure bounds
        probability = Math.max(0.01, Math.min(0.99, probability));

        // Add base value to SHAP just for visualization if needed, but usually SHAP is centered.
        // We'll just return the penalties as the top features
        return {
            probability,
            shapAttribution: shap
        };
    }
}
