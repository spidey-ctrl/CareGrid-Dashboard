import type { Patient } from '../engine/types';

export interface ArchiveQueueEntry {
  patient: Patient;
  arrivalTime: number;
}

export interface IcuCapacitySnapshot {
  week: number;
  availableBeds: number;
  patientsRequest: number;
  patientsAdmitted: number;
  patientsRefused: number;
}

function parseCsv(text: string): Record<string, string>[] {
  const lines = text.trim().split(/\r?\n/);
  if (lines.length < 2) return [];

  const headers = lines[0].split(',').map(h => h.trim());
  return lines.slice(1).map(line => {
    const values = line.split(',');
    const row: Record<string, string> = {};
    headers.forEach((header, index) => {
      row[header] = values[index]?.trim() ?? '';
    });
    return row;
  });
}

function parseDateMs(dateStr: string): number {
  const parsed = Date.parse(`${dateStr}T08:00:00`);
  return Number.isNaN(parsed) ? Date.now() : parsed;
}

/** Match each hospital ICU patient to a row from the PhysioNet training set. */
function matchClinicalRows(
  icuPatients: Record<string, string>[],
  trainingRows: Record<string, string>[],
): ArchiveQueueEntry[] {
  const sortedTraining = [...trainingRows].sort(
    (a, b) => parseFloat(a.Age) - parseFloat(b.Age),
  );

  const sortedPatients = [...icuPatients].sort(
    (a, b) => parseDateMs(a.arrival_date) - parseDateMs(b.arrival_date),
  );

  return sortedPatients.map((row, index) => {
    const clinical = sortedTraining[index % sortedTraining.length];
    const sofa = Math.max(0, Math.min(24, Math.round(parseFloat(clinical.SOFA) || 0)));
    const age = Math.max(0, Math.min(120, Math.round(parseFloat(row.age) || parseFloat(clinical.Age) || 0)));
    const saps = parseFloat(clinical['SAPS-I']);
    const comorbidities = Number.isNaN(saps)
      ? 0
      : Math.max(0, Math.min(10, Math.round(saps / 4)));

    const vitals = {
      hr: Math.round(parseFloat(clinical.HR_median) || parseFloat(clinical.HR_first) || 85),
      sysBp: Math.round(parseFloat(clinical.SysABP_median) || parseFloat(clinical.SysABP_first) || 120),
      diasBp: Math.round(parseFloat(clinical.DiasABP_median) || parseFloat(clinical.DiasABP_first) || 75),
      map: Math.round(parseFloat(clinical.MAP_median) || parseFloat(clinical.MAP_first) || 90),
      respRate: Math.round(parseFloat(clinical.RespRate_median) || parseFloat(clinical.RespRate_first) || 18),
      temp: parseFloat((parseFloat(clinical.Temp_median) || parseFloat(clinical.Temp_first) || 37.0).toFixed(1)),
      sao2: parseFloat((parseFloat(clinical.SaO2_median) || parseFloat(clinical.SaO2_first) || 96.0).toFixed(1)),
      gcs: Math.round(parseFloat(clinical.GCS_median) || parseFloat(clinical.GCS_first) || 15),
      pao2: Math.round(parseFloat(clinical.PaO2_first) || parseFloat(clinical.PaO2_last) || 95),
      fio2: Math.round(parseFloat(clinical.FiO2_first) || parseFloat(clinical.FiO2_last) || 21),
      creatinine: parseFloat((parseFloat(clinical.Creatinine_first) || 0.9).toFixed(2)),
      bilirubin: parseFloat((parseFloat(clinical.Bilirubin_first) || 0.6).toFixed(2)),
      platelets: Math.round(parseFloat(clinical.Platelets_first) || 210),
      wbc: parseFloat((parseFloat(clinical.WBC_first) || 8.5).toFixed(1)),
    };

    return {
      patient: {
        id: row.patient_id,
        name: row.name,
        sofaScore: sofa,
        age,
        comorbidities,
        vitals,
      },
      arrivalTime: parseDateMs(row.arrival_date),
    };
  });
}

export async function loadArchiveQueue(limit = 30): Promise<ArchiveQueueEntry[]> {
  const [patientsRes, trainingRes] = await Promise.all([
    fetch('/data/archive/patients.csv'),
    fetch('/data/archive-icu/X_train_2025.csv'),
  ]);

  if (!patientsRes.ok || !trainingRes.ok) {
    throw new Error('Failed to load archive CSV files from /public/data');
  }

  const patients = parseCsv(await patientsRes.text());
  const training = parseCsv(await trainingRes.text());
  const icuPatients = patients.filter(row => row.service === 'ICU');

  return matchClinicalRows(icuPatients, training).slice(0, limit);
}

export async function loadLatestIcuCapacity(): Promise<IcuCapacitySnapshot | null> {
  const res = await fetch('/data/archive/services_weekly.csv');
  if (!res.ok) return null;

  const rows = parseCsv(await res.text()).filter(row => row.service === 'ICU');
  if (rows.length === 0) return null;

  const latest = rows.reduce((best, row) =>
    Number(row.week) > Number(best.week) ? row : best,
  );

  return {
    week: Number(latest.week),
    availableBeds: Number(latest.available_beds),
    patientsRequest: Number(latest.patients_request),
    patientsAdmitted: Number(latest.patients_admitted),
    patientsRefused: Number(latest.patients_refused),
  };
}

export async function loadAllIcuCapacityWeeks(): Promise<IcuCapacitySnapshot[]> {
  const res = await fetch('/data/archive/services_weekly.csv');
  if (!res.ok) return [];

  const rows = parseCsv(await res.text()).filter(row => row.service === 'ICU');
  return rows.map(row => ({
    week: Number(row.week),
    availableBeds: Number(row.available_beds),
    patientsRequest: Number(row.patients_request),
    patientsAdmitted: Number(row.patients_admitted),
    patientsRefused: Number(row.patients_refused),
  })).sort((a, b) => a.week - b.week);
}
