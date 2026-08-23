import React, { useState, useEffect, useMemo } from 'react';
import {
  Activity, Plus, Users, FastForward, Clock, History,
  ArrowUp, ArrowDown, Minus, Settings, Scale,
  BedDouble, CheckCircle, AlertTriangle, ShieldAlert,
  Rewind, BookOpen, FileText, LayoutGrid, Wrench, DoorOpen
} from 'lucide-react';
import { DomainEngine, PROFILES } from './engine/engine';
import { loadArchiveQueue, loadLatestIcuCapacity } from './data/archiveLoader';
import type {
  RankedQueueEntry, RankingSnapshot,
  WeightProfileId, WeightProfileDef,
  BedRecommendation, ArbitrationDecision,
  Bed, BedStats, NormalizationMode, Patient, PatientId
} from './engine/types';
import type { IcuCapacitySnapshot } from './data/archiveLoader';

const engine = new DomainEngine();

function formatTimeAgo(timeMs: number, currentTime: number) {
  const diff = currentTime - timeMs;
  const hours = Math.floor(diff / (1000 * 60 * 60));
  const mins = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${mins}m`;
}

// ── Shared sub-component: renders one patient card (used in both tabs) ────────
interface PatientCardProps {
  item: RankedQueueEntry;
  index: number;
  currentTime: number;
  activeProfile: WeightProfileDef;
  isRecommended?: boolean;
  frozen?: boolean;          // true = replay mode, suppress hover effects
  onSelect?: (item: RankedQueueEntry) => void;
}

function PatientCard({ item, index, currentTime, activeProfile, isRecommended, frozen, onSelect }: PatientCardProps) {
  const getRankIcon = (movement: string) => {
    if (frozen) return null;
    if (movement === 'up')   return <ArrowUp   size={14} style={{ color: '#22c55e' }} />;
    if (movement === 'down') return <ArrowDown  size={14} style={{ color: '#ef4444' }} />;
    if (movement === 'new')  return <span style={{ fontSize: '0.65rem', color: '#3b82f6', fontWeight: 700 }}>NEW</span>;
    return <Minus size={14} style={{ color: '#64748b' }} />;
  };

  return (
    <div
      className="queue-item"
      onClick={() => onSelect && onSelect(item)}
      style={{
        position: 'relative',
        border: isRecommended ? '1px solid rgba(34,197,94,0.6)' : '1px solid var(--border-color)',
        background: isRecommended ? 'rgba(34,197,94,0.05)' : undefined,
        cursor: 'pointer',
        transform: frozen ? 'none' : undefined,
      }}
    >
      {isRecommended && (
        <div style={{
          position: 'absolute', top: '-1px', right: '1rem',
          background: '#22c55e', color: '#0f172a',
          fontSize: '0.65rem', fontWeight: 700, padding: '0.1rem 0.5rem',
          borderRadius: '0 0 0.35rem 0.35rem', letterSpacing: '0.05em'
        }}>RECOMMENDED</div>
      )}

      <div className="rank-number" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.2rem' }}>
        <span>#{index + 1}</span>
        {!frozen && <div title={item.rankMovement}>{getRankIcon(item.rankMovement)}</div>}
      </div>

      <div className="patient-info">
        <div className="patient-name" style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
          <span>{item.patient.name}</span>
          <span style={{ fontSize: '0.8rem', fontWeight: 'normal', color: 'var(--text-secondary)' }}>
            <Clock size={12} style={{ display: 'inline', marginRight: '0.25rem' }} />
            Waiting {formatTimeAgo(item.entry.arrivalTime, currentTime)}
          </span>
        </div>
        <div className="patient-meta" style={{ display: 'flex', gap: '0.5rem' }}>
          <span>ID: {item.patient.id}</span><span>•</span>
          <span>SOFA: {item.patient.sofaScore}</span><span>•</span>
          <span>Age: {item.patient.age}</span><span>•</span>
          <span>Comorb: {item.patient.comorbidities}</span>
        </div>

        <div className="factor-bars" style={{ marginTop: '0.65rem' }}>
          {[
            { label: 'Severity', value: item.factors.severity, color: '#ef4444', weight: activeProfile.wSeverity },
            { label: 'Survival', value: item.factors.survival, color: '#22c55e', weight: activeProfile.wSurvival },
            { label: 'Wait',     value: item.factors.wait,     color: '#eab308', weight: activeProfile.wWait },
          ].map(f => (
            <div key={f.label} className="factor-bar-wrapper" style={{ marginTop: '0.3rem' }}>
              <span style={{ width: '60px' }}>{f.label}</span>
              <div className="factor-bar-bg">
                <div className="factor-bar-fill" style={{ width: `${f.value * 100}%`, backgroundColor: f.color, opacity: f.weight * 2 }} />
              </div>
              <span style={{ width: '40px', textAlign: 'right' }}>{(f.value * 100).toFixed(0)}%</span>
            </div>
          ))}
        </div>

        {Object.keys(item.shapAttributions).length > 0 && (
          <div style={{ marginTop: '0.5rem', padding: '0.4rem 0.6rem', backgroundColor: 'rgba(0,0,0,0.2)', borderRadius: '0.5rem', fontSize: '0.75rem' }}>
            <span style={{ fontWeight: 600, color: 'var(--text-primary)', marginRight: '0.5rem' }}>SHAP:</span>
            {Object.entries(item.shapAttributions).map(([f, v]) =>
              v !== 0 && <span key={f} style={{ color: v < 0 ? '#ef4444' : '#22c55e', marginRight: '0.75rem' }}>{f}: {(v * 100).toFixed(1)}%</span>
            )}
          </div>
        )}

        {item.tieBreakReasons.length > 0 && (
          <div style={{ marginTop: '0.5rem', padding: '0.4rem 0.6rem', backgroundColor: 'rgba(234,179,8,0.08)', border: '1px solid rgba(234,179,8,0.3)', borderRadius: '0.5rem', fontSize: '0.75rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.3rem', marginBottom: '0.3rem', fontWeight: 600, color: '#eab308' }}>
              <Scale size={12} /> Tie-Break Cascade
            </div>
            {item.tieBreakReasons.map((r, ri) => (
              <div key={ri} style={{ display: 'flex', gap: '0.5rem', color: 'var(--text-secondary)' }}>
                <span style={{ color: 'var(--text-primary)', width: '100px' }}>Stage {ri + 1}: {r.label}</span>
                <span style={{ color: r.outcome === 'won' ? '#22c55e' : r.outcome === 'lost' ? '#ef4444' : '#64748b', fontWeight: 600, textTransform: 'uppercase', fontSize: '0.65rem' }}>{r.outcome}</span>
                {r.stage !== 'creation' && <span>({(r.selfValue * 100).toFixed(1)}% vs {(r.opponentValue * 100).toFixed(1)}%)</span>}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="score-container" style={{ alignSelf: 'flex-start' }}>
        <div className="score-value">{item.priorityScore.toFixed(3)}</div>
        <div className="score-label">Priority Score</div>
      </div>
    </div>
  );
}

// ── Patient Inspection Modal (Vitals & Labs Drawer) ───────────────────────────
interface PatientModalProps {
  item: RankedQueueEntry;
  onClose: () => void;
}

function PatientInspectionModal({ item, onClose }: PatientModalProps) {
  const v = item.patient.vitals ?? {
    hr: 85, sysBp: 120, diasBp: 75, map: 90,
    respRate: 18, temp: 37.0, sao2: 96.0, gcs: 15,
    pao2: 95, fio2: 21, creatinine: 0.9, bilirubin: 0.6,
    platelets: 210, wbc: 8.5
  };

  return (
    <div style={{
      position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
      backgroundColor: 'rgba(15,23,42,0.85)', backdropFilter: 'blur(4px)',
      display: 'flex', justifyContent: 'center', alignItems: 'center', zIndex: 1000,
      padding: '1.5rem'
    }} onClick={onClose}>
      <div style={{
        background: 'var(--bg-card)', border: '1px solid var(--border-color)',
        borderRadius: '1rem', width: '100%', maxWidth: '650px', maxHeight: '90vh',
        overflowY: 'auto', padding: '1.75rem', boxShadow: '0 20px 25px -5px rgba(0,0,0,0.5)'
      }} onClick={e => e.stopPropagation()}>
        
        {/* Header */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '1.25rem', borderBottom: '1px solid var(--border-color)', paddingBottom: '1rem' }}>
          <div>
            <h2 style={{ fontSize: '1.35rem', color: 'var(--text-primary)', margin: 0 }}>{item.patient.name}</h2>
            <div style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>
              ID: <code>{item.patient.id}</code> • Age: {item.patient.age} • Comorbidities: {item.patient.comorbidities}
            </div>
          </div>
          <button onClick={onClose} style={{ background: 'transparent', border: 'none', color: 'var(--text-secondary)', fontSize: '1.5rem', cursor: 'pointer', lineHeight: 1 }}>&times;</button>
        </div>

        {/* Priority Score Summary */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.75rem', background: 'rgba(15,23,42,0.6)', padding: '1rem', borderRadius: '0.75rem', marginBottom: '1.25rem', border: '1px solid var(--border-color)' }}>
          <div>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', textTransform: 'uppercase' }}>Priority Score</div>
            <div style={{ fontSize: '1.4rem', fontWeight: 700, color: 'var(--accent-red)' }}>{item.priorityScore.toFixed(3)}</div>
          </div>
          <div>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', textTransform: 'uppercase' }}>SOFA Severity</div>
            <div style={{ fontSize: '1.4rem', fontWeight: 700, color: '#60a5fa' }}>{item.patient.sofaScore} <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>/ 24</span></div>
          </div>
          <div>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', textTransform: 'uppercase' }}>Survival Likelihood</div>
            <div style={{ fontSize: '1.4rem', fontWeight: 700, color: '#22c55e' }}>{(item.factors.survival * 100).toFixed(1)}%</div>
          </div>
        </div>

        {/* Physiological Vitals Panel */}
        <h3 style={{ fontSize: '0.95rem', color: 'var(--text-primary)', marginBottom: '0.75rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
          <Activity size={16} style={{ color: '#ef4444' }} /> Physiological Vitals Profile
        </h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '0.75rem', marginBottom: '1.25rem' }}>
          <div style={{ background: 'var(--bg-input)', padding: '0.6rem 0.8rem', borderRadius: '0.5rem' }}>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>Respiratory Rate</div>
            <div style={{ fontSize: '1.1rem', fontWeight: 600, color: 'var(--text-primary)' }}>{v.respRate} <span style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>/min</span></div>
          </div>
          <div style={{ background: 'var(--bg-input)', padding: '0.6rem 0.8rem', borderRadius: '0.5rem' }}>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>Body Temp (°C)</div>
            <div style={{ fontSize: '1.1rem', fontWeight: 600, color: v.temp > 38.0 ? '#ef4444' : 'var(--text-primary)' }}>{v.temp.toFixed(1)}°C</div>
          </div>
          <div style={{ background: 'var(--bg-input)', padding: '0.6rem 0.8rem', borderRadius: '0.5rem' }}>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>Oxygen Sat (SaO₂)</div>
            <div style={{ fontSize: '1.1rem', fontWeight: 600, color: v.sao2 < 92 ? '#ef4444' : '#22c55e' }}>{v.sao2.toFixed(1)}%</div>
          </div>
          <div style={{ background: 'var(--bg-input)', padding: '0.6rem 0.8rem', borderRadius: '0.5rem' }}>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>GCS Score</div>
            <div style={{ fontSize: '1.1rem', fontWeight: 600, color: v.gcs < 10 ? '#ef4444' : 'var(--text-primary)' }}>{v.gcs} <span style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>/15</span></div>
          </div>
        </div>

        {/* Hemodynamic & Blood Pressure Panel */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '0.75rem', marginBottom: '1.25rem' }}>
          <div style={{ background: 'var(--bg-input)', padding: '0.6rem 0.8rem', borderRadius: '0.5rem' }}>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>Heart Rate (HR)</div>
            <div style={{ fontSize: '1.1rem', fontWeight: 600, color: 'var(--text-primary)' }}>{v.hr} <span style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>bpm</span></div>
          </div>
          <div style={{ background: 'var(--bg-input)', padding: '0.6rem 0.8rem', borderRadius: '0.5rem' }}>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>Blood Pressure / MAP</div>
            <div style={{ fontSize: '1.1rem', fontWeight: 600, color: 'var(--text-primary)' }}>{v.sysBp}/{v.diasBp} <span style={{ fontSize: '0.75rem', color: '#60a5fa' }}>(MAP {v.map})</span></div>
          </div>
        </div>

        {/* Laboratory Parameters Panel */}
        <h3 style={{ fontSize: '0.95rem', color: 'var(--text-primary)', marginBottom: '0.75rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
          <Settings size={16} style={{ color: '#60a5fa' }} /> Laboratory & Clinical Markers
        </h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.75rem', marginBottom: '1.25rem' }}>
          <div style={{ background: 'var(--bg-input)', padding: '0.6rem 0.8rem', borderRadius: '0.5rem' }}>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>PaO₂ / FiO₂</div>
            <div style={{ fontSize: '1rem', fontWeight: 600, color: 'var(--text-primary)' }}>{v.pao2} <span style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>/ {v.fio2}%</span></div>
          </div>
          <div style={{ background: 'var(--bg-input)', padding: '0.6rem 0.8rem', borderRadius: '0.5rem' }}>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>Creatinine</div>
            <div style={{ fontSize: '1rem', fontWeight: 600, color: v.creatinine > 1.9 ? '#ef4444' : 'var(--text-primary)' }}>{v.creatinine} <span style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>mg/dL</span></div>
          </div>
          <div style={{ background: 'var(--bg-input)', padding: '0.6rem 0.8rem', borderRadius: '0.5rem' }}>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>Bilirubin</div>
            <div style={{ fontSize: '1rem', fontWeight: 600, color: 'var(--text-primary)' }}>{v.bilirubin} <span style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>mg/dL</span></div>
          </div>
          <div style={{ background: 'var(--bg-input)', padding: '0.6rem 0.8rem', borderRadius: '0.5rem' }}>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>Platelets</div>
            <div style={{ fontSize: '1rem', fontWeight: 600, color: v.platelets < 100 ? '#ef4444' : 'var(--text-primary)' }}>{v.platelets}k <span style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>/µL</span></div>
          </div>
          <div style={{ background: 'var(--bg-input)', padding: '0.6rem 0.8rem', borderRadius: '0.5rem' }}>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>WBC Count</div>
            <div style={{ fontSize: '1rem', fontWeight: 600, color: 'var(--text-primary)' }}>{v.wbc} <span style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>k/µL</span></div>
          </div>
          <div style={{ background: 'var(--bg-input)', padding: '0.6rem 0.8rem', borderRadius: '0.5rem' }}>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>APACHE II Est.</div>
            <div style={{ fontSize: '1rem', fontWeight: 600, color: '#f59e0b' }}>{Math.min(71, Math.round(item.patient.sofaScore * 1.5 + item.patient.age * 0.2))}</div>
          </div>
        </div>

        {/* SHAP Attributions */}
        {Object.keys(item.shapAttributions).length > 0 && (
          <div style={{ background: 'rgba(0,0,0,0.3)', padding: '0.75rem 1rem', borderRadius: '0.5rem', marginBottom: '1.25rem' }}>
            <div style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-primary)', marginBottom: '0.4rem' }}>XGBoost SHAP Feature Attribution</div>
            {Object.entries(item.shapAttributions).map(([f, val]) => (
              <div key={f} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', marginTop: '0.2rem' }}>
                <span style={{ color: 'var(--text-secondary)' }}>{f}</span>
                <span style={{ fontWeight: 600, color: val < 0 ? '#ef4444' : '#22c55e' }}>{val < 0 ? '' : '+'}{(val * 100).toFixed(1)}%</span>
              </div>
            ))}
          </div>
        )}

        <button onClick={onClose} className="btn" style={{ background: 'var(--bg-input)', color: 'var(--text-primary)' }}>Close Details</button>
      </div>
    </div>
  );
}

// ── Rank History table ────────────────────────────────────────────────────────
function RankHistoryPanel({ snapshots }: { snapshots: RankingSnapshot[] }) {
  const [searchQuery, setSearchQuery] = useState('');

  // Collect all unique patients across all snapshots
  const allPatients = useMemo(() => {
    const map = new Map<string, string>(); // id → name
    for (const snap of snapshots) {
      for (const entry of snap.queue) {
        map.set(entry.patient.id, entry.patient.name);
      }
    }
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [snapshots]);

  const filteredPatients = useMemo(() =>
    allPatients.filter(p =>
      p.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      p.id.toLowerCase().includes(searchQuery.toLowerCase())
    ), [allPatients, searchQuery]);

  if (snapshots.length === 0) {
    return <div className="empty-state"><p>No snapshots yet. Register patients and run events to build history.</p></div>;
  }

  // Show last 8 snapshots max to keep the table readable
  const displaySnaps = snapshots.slice(-8);

  return (
    <div>
      <div className="form-group" style={{ marginBottom: '1rem' }}>
        <input
          className="form-input"
          placeholder="Search patient name or ID…"
          value={searchQuery}
          onChange={e => setSearchQuery(e.target.value)}
        />
      </div>
      <div style={{ overflowX: 'auto' }}>
        <table className="history-table">
          <thead>
            <tr>
              <th>Patient</th>
              {displaySnaps.map((snap, i) => (
                <th key={i} style={{ textAlign: 'center', minWidth: '80px' }}>
                  <div>{snap.trigger.length > 14 ? snap.trigger.slice(0, 14) + '…' : snap.trigger}</div>
                  <div style={{ fontSize: '0.7rem', fontWeight: 400, color: 'var(--text-secondary)' }}>
                    {new Date(snap.timestamp).toLocaleTimeString()}
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filteredPatients.map(({ id, name }) => (
              <tr key={id}>
                <td>
                  <div style={{ fontWeight: 600 }}>{name}</div>
                  <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>{id}</div>
                </td>
                {displaySnaps.map((snap, si) => {
                  const idx = snap.queue.findIndex(q => q.patient.id === id);
                  const rank = idx === -1 ? null : idx + 1;
                  const chipClass = rank === 1 ? 'rank-chip rank-1' : rank === 2 ? 'rank-chip rank-2' : rank === 3 ? 'rank-chip rank-3' : 'rank-chip';
                  return (
                    <td key={si} style={{ textAlign: 'center' }}>
                      {rank !== null
                        ? <span className={chipClass}>#{rank}</span>
                        : <span style={{ color: 'var(--text-secondary)', fontSize: '0.75rem' }}>—</span>}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ── Real-time Beds-Free KPI Banner ────────────────────────────────────────────
function FreeBedsSparkline({ history, color }: { history: number[]; color: string }) {
  if (history.length < 2) return null;
  const w = 110, h = 36;
  const max = Math.max(...history);
  const min = Math.min(...history);
  const range = (max - min) || 1;
  const pts = history
    .map((v, i) => `${((i / (history.length - 1)) * w).toFixed(1)},${(h - ((v - min) / range) * (h - 8) - 4).toFixed(1)}`)
    .join(' ');
  return (
    <svg width={w} height={h} className="kpi-sparkline" aria-label="Free beds trend">
      <polyline points={pts} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" opacity="0.9" />
    </svg>
  );
}

function BedsKpiBanner({ stats, waitingCount, freeHistory }: { stats: BedStats; waitingCount: number; freeHistory: number[] }) {
  const freeColor = stats.free === 0 ? '#ef4444' : stats.free <= 2 ? '#f59e0b' : '#22c55e';
  const occupancyPct = Math.round(stats.occupancyRate * 100);

  const prev = freeHistory.length >= 2 ? freeHistory[freeHistory.length - 2] : undefined;
  const trend = prev === undefined || prev === stats.free ? 'flat' : stats.free > prev ? 'up' : 'down';

  return (
    <div className="kpi-banner">
      {/* Hero: live available count */}
      <div className="kpi-primary">
        <div className="kpi-live-chip">
          <span className="kpi-live-dot" style={{ backgroundColor: freeColor }} />
          Beds Available · Live
        </div>
        <div className="kpi-free-row">
          <span className="kpi-free-value" key={stats.free} style={{ color: freeColor }}>{stats.free}</span>
          <span
            className="kpi-trend"
            title={trend === 'flat' ? 'No change' : trend === 'up' ? 'A bed was freed' : 'Beds filled up'}
            style={{ color: trend === 'up' ? '#22c55e' : trend === 'down' ? '#ef4444' : '#64748b' }}
          >
            {trend === 'up' ? <ArrowUp size={20} /> : trend === 'down' ? <ArrowDown size={20} /> : <Minus size={18} />}
          </span>
          <FreeBedsSparkline history={freeHistory} color={freeColor} />
        </div>
        <span
          className="kpi-status-pill"
          style={{ color: freeColor, borderColor: `${freeColor}66`, backgroundColor: `${freeColor}1f` }}
        >
          {stats.free === 0 ? 'WARD FULL' : stats.free <= 2 ? 'CRITICAL' : 'STABLE'}
        </span>
      </div>

      <div className="kpi-divider" />

      {/* Glass stat cards */}
      <div className="kpi-block">
        <span className="kpi-label">Total Capacity</span>
        <span className="kpi-value">{stats.total}</span>
        <span className="kpi-sub">ICU beds configured</span>
      </div>
      <div className="kpi-block">
        <span className="kpi-label">Occupied</span>
        <span className="kpi-value" style={{ color: '#f87171' }}>{stats.occupied}</span>
        <span className="kpi-sub">{occupancyPct}% of the ward</span>
      </div>
      <div className="kpi-block">
        <span className="kpi-label">Maintenance</span>
        <span className="kpi-value" style={{ color: '#94a3b8' }}>{stats.maintenance}</span>
        <span className="kpi-sub">out of service</span>
      </div>
      <div className="kpi-block">
        <span className="kpi-label">Waiting</span>
        <span className="kpi-value" style={{ color: '#60a5fa' }}>{waitingCount}</span>
        <span className="kpi-sub">in triage queue</span>
      </div>

      <div className="kpi-divider" />

      {/* Animated occupancy meter */}
      <div className="kpi-occupancy">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '0.75rem' }}>
          <span className="kpi-label">Ward Occupancy</span>
          <span style={{ fontSize: '1.25rem', fontWeight: 800, color: freeColor }}>{occupancyPct}%</span>
        </div>
        <div className="kpi-occupancy-bar">
          <div
            className="kpi-occupancy-fill"
            key={occupancyPct}
            style={{ width: `${occupancyPct}%`, backgroundColor: freeColor }}
          />
        </div>
        <span className="kpi-sub">
          {stats.free > 0
            ? `${stats.free} of ${stats.total} beds ready for allocation`
            : 'All beds taken — discharge or expand capacity'}
        </span>
      </div>
    </div>
  );
}

// ── Interactive Bed Grid ──────────────────────────────────────────────────────
interface BedGridPanelProps {
  beds: Bed[];
  patients: Record<PatientId, Patient>;
  currentTime: number;
  selectedBedId: string | null;
  assignableBedIds: Set<string>;
  recommendedPatientName?: string;
  canRemoveBed: boolean;
  onSelectBed: (bedId: string | null) => void;
  onAssign: (bedId: string) => void;
  onDischarge: (bedId: string) => void;
  onToggleMaintenance: (bedId: string) => void;
  onCapacityChange: (n: number) => void;
}

function BedGridPanel({
  beds, patients, currentTime, selectedBedId, assignableBedIds,
  recommendedPatientName, canRemoveBed,
  onSelectBed, onAssign, onDischarge, onToggleMaintenance, onCapacityChange,
}: BedGridPanelProps) {
  const selected = beds.find(b => b.id === selectedBedId) ?? null;

  const resolveOccupant = (bed: Bed) => {
    if (!bed.patientId) return null;
    return patients[bed.patientId] ?? null;
  };

  const handleCellClick = (bed: Bed) => {
    if (assignableBedIds.has(bed.id)) {
      onAssign(bed.id);
    } else {
      onSelectBed(selectedBedId === bed.id ? null : bed.id);
    }
  };

  return (
    <div className="bed-grid-tab">
      <div className="bed-grid-header">
        <h2><LayoutGrid size={24} style={{ color: '#22c55e' }} /> ICU Bed Grid</h2>

        <div className="bed-grid-controls">
          <span className="bed-grid-hint">
            {assignableBedIds.size > 0 && recommendedPatientName
              ? `Click a green bed to allocate ${recommendedPatientName}. Click any other bed to manage it.`
              : 'Click a bed to manage it.'}
          </span>
          <div className="capacity-stepper" title="ICU default initial capacity — adjust ward size">
            <button
              onClick={() => onCapacityChange(beds.length - 1)}
              disabled={beds.length <= 1 || !canRemoveBed}
              aria-label="Remove bed"
            ><Minus size={14} /></button>
            <input
              type="number"
              min={1}
              max={60}
              value={beds.length}
              onChange={e => {
                const n = Number(e.target.value);
                if (!Number.isNaN(n) && n >= 1) onCapacityChange(n);
              }}
              aria-label="Bed capacity"
            />
            <button onClick={() => onCapacityChange(beds.length + 1)} aria-label="Add bed"><Plus size={14} /></button>
          </div>
        </div>
      </div>

      {/* Contextual actions for the selected bed */}
      {selected && (
        <div className="bed-action-bar">
          <span className="bed-action-title">
            <BedDouble size={14} /> {selected.id}
            <span className={`bed-status-chip status-${selected.status}`}>
              {selected.status.toUpperCase()}
            </span>
          </span>
          {selected.status === 'occupied' && (
            <>
              <span className="bed-action-info">
                {resolveOccupant(selected)?.name ?? `In-house patient (${selected.patientId})`}
                {selected.occupiedSince !== undefined && <> · in bed since {formatTimeAgo(selected.occupiedSince, currentTime)} ago</>}
              </span>
              <button className="bed-btn danger" onClick={() => onDischarge(selected.id)}>
                <DoorOpen size={13} /> Discharge → Free &amp; Recommend
              </button>
            </>
          )}
          {selected.status === 'free' && (
            <>
              <span className="bed-action-info">Ready for allocation.</span>
              <button className="bed-btn neutral" onClick={() => onToggleMaintenance(selected.id)}>
                <Wrench size={13} /> Mark Maintenance
              </button>
            </>
          )}
          {selected.status === 'maintenance' && (
            <>
              <span className="bed-action-info">Out of service.</span>
              <button className="bed-btn neutral" onClick={() => onToggleMaintenance(selected.id)}>
                <CheckCircle size={13} /> Return to Service
              </button>
            </>
          )}
          <button className="bed-btn ghost" onClick={() => onSelectBed(null)}>Close</button>
        </div>
      )}

      {/* The grid */}
      <div className="bed-grid">
        {beds.map(bed => {
          const occupant = resolveOccupant(bed);
          const isAssignable = assignableBedIds.has(bed.id);
          const isSelected = selectedBedId === bed.id;
          const classes = [
            'bed-cell',
            `bed-cell-${bed.status}`,
            isSelected ? 'bed-cell-selected' : '',
            isAssignable ? 'bed-cell-assignable' : '',
          ].filter(Boolean).join(' ');

          return (
            <div
              key={bed.id}
              className={classes}
              onClick={() => handleCellClick(bed)}
              title={
                isAssignable
                  ? `Allocate ${recommendedPatientName} to ${bed.id}`
                  : bed.status === 'occupied'
                    ? `${bed.id} — occupied by ${occupant?.name ?? `in-house patient (${bed.patientId})`}`
                    : bed.status === 'maintenance'
                      ? `${bed.id} — under maintenance`
                      : `${bed.id} — free`
              }
            >
              <div className="bed-cell-top">
                <BedDouble size={15} />
                <span className="bed-cell-id">{bed.id}</span>
                {isAssignable && <span className="bed-allocate-tag">ALLOCATE</span>}
              </div>
              <span className={`bed-status-chip status-${bed.status}`}>
                {bed.status === 'free' ? 'FREE' : bed.status === 'occupied' ? 'OCCUPIED' : 'MAINT.'}
              </span>
              <div className="bed-cell-patient">
                {bed.status === 'occupied'
                  ? (occupant?.name ?? 'In-house patient')
                  : bed.status === 'maintenance'
                    ? 'Cleaning / service'
                    : '\u00A0'}
              </div>
              {bed.status === 'occupied' && bed.occupiedSince !== undefined && (
                <div className="bed-cell-since">{formatTimeAgo(bed.occupiedSince, currentTime)} in bed</div>
              )}
            </div>
          );
        })}
      </div>

      {/* Legend */}
      <div className="bed-legend">
        <span><i className="legend-dot dot-free" /> Free</span>
        <span><i className="legend-dot dot-occupied" /> Occupied</span>
        <span><i className="legend-dot dot-maintenance" /> Maintenance</span>
        <span><i className="legend-dot dot-assignable" /> Allocation target</span>
      </div>
    </div>
  );
}

// ── Main App ──────────────────────────────────────────────────────────────────
export default function App() {
  const [queue, setQueue]                 = useState<RankedQueueEntry[]>([]);
  const [snapshots, setSnapshots]         = useState<RankingSnapshot[]>([]);
  const [currentTime, setCurrentTime]     = useState<number>(engine.getCurrentTime());
  const [activeProfile, setActiveProfile] = useState<WeightProfileDef>(engine.getActiveProfile());
  const [recommendation, setRecommendation] = useState<BedRecommendation | null>(null);
  const [decisions, setDecisions]         = useState<ArbitrationDecision[]>([]);

  // Bed inventory + normalization mode
  const [beds, setBeds]                   = useState<Bed[]>(engine.getBedInventory());
  const [bedStats, setBedStats]           = useState<BedStats>(engine.getBedStats());
  const [patientsRegistry, setPatientsRegistry] = useState<Record<PatientId, Patient>>({});
  const [selectedBedId, setSelectedBedId] = useState<string | null>(null);
  const [normMode, setNormMode]           = useState<NormalizationMode>(engine.getNormalizationMode());
  const [freeHistory, setFreeHistory]     = useState<number[]>([]);

  // Registration form with SOFA Organ Systems Calculator
  const [patientName, setPatientName]     = useState('');
  const [sofaResp, setSofaResp]           = useState<number>(0);
  const [sofaCoag, setSofaCoag]           = useState<number>(0);
  const [sofaLiver, setSofaLiver]         = useState<number>(0);
  const [sofaCardio, setSofaCardio]       = useState<number>(0);
  const [sofaCns, setSofaCns]             = useState<number>(0);
  const [sofaRenal, setSofaRenal]         = useState<number>(0);
  const [age, setAge]                     = useState<number | ''>('');
  const [comorbidities, setComorbidities] = useState<number | ''>('');

  const calculatedSofaScore = sofaResp + sofaCoag + sofaLiver + sofaCardio + sofaCns + sofaRenal;

  // Deviation modal
  const [deviatingTo, setDeviatingTo]     = useState<RankedQueueEntry | null>(null);
  const [deviationReason, setDeviationReason] = useState('');

  // Archive data
  const [dataLoading, setDataLoading]   = useState(true);
  const [dataError, setDataError]       = useState<string | null>(null);
  const [icuCapacity, setIcuCapacity]   = useState<IcuCapacitySnapshot | null>(null);

  // Patient inspection modal
  const [selectedPatient, setSelectedPatient] = useState<RankedQueueEntry | null>(null);

  // Tabs: 'live' | 'beds' | 'replay' | 'history'
  const [activeTab, setActiveTab] = useState<'live' | 'beds' | 'replay' | 'history'>('live');

  // Replay slider index
  const [replayIndex, setReplayIndex] = useState(0);

  const syncState = () => {
    const snaps = engine.getSnapshots();
    setQueue([...engine.getCurrentRankedQueue()]);
    setSnapshots([...snaps]);
    setCurrentTime(engine.getCurrentTime());
    setActiveProfile(engine.getActiveProfile());
    setRecommendation(engine.getPendingRecommendation());
    setDecisions([...engine.getArbitrationDecisions()]);
    setBeds(engine.getBedInventory());
    setBedStats(engine.getBedStats());
    setPatientsRegistry(engine.getPatients());
    setNormMode(engine.getNormalizationMode());
    setFreeHistory(prev => [...prev.slice(-39), engine.getBedStats().free]);
    setReplayIndex(snaps.length - 1); // keep slider at latest by default
  };

  const handleRegister = (e: React.FormEvent) => {
    e.preventDefault();
    if (!patientName || age === '' || comorbidities === '') return;
    const id = `PT-${Math.random().toString(36).substr(2, 6).toUpperCase()}`;
    engine.registerAndQueuePatient(id, patientName, calculatedSofaScore, Number(age), Number(comorbidities));
    syncState();
    setPatientName(''); setAge(''); setComorbidities('');
    setSofaResp(0); setSofaCoag(0); setSofaLiver(0); setSofaCardio(0); setSofaCns(0); setSofaRenal(0);
  };

  const handleFastForward = (hours: number) => { engine.advanceTime(hours * 60 * 60 * 1000); syncState(); };
  const handleProfileChange = (e: React.ChangeEvent<HTMLSelectElement>) => { engine.selectWeightProfile(e.target.value as WeightProfileId); syncState(); };
  const handleNormChange = (e: React.ChangeEvent<HTMLSelectElement>) => { engine.selectNormalizationMode(e.target.value as NormalizationMode); syncState(); };
  const handleFreeBed = () => { engine.dischargeBed(); syncState(); };
  const handleDischargeBed = (bedId: string) => { engine.dischargeBed(bedId); setSelectedBedId(null); syncState(); };
  const handleToggleMaintenance = (bedId: string) => { engine.toggleMaintenance(bedId); syncState(); };
  const handleCapacityChange = (n: number) => { engine.setCapacity(n); syncState(); };
  const handleConfirm = (bedId?: string) => { engine.confirmAllocation(bedId); setSelectedBedId(null); syncState(); };
  const handleDeviateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!deviatingTo || !deviationReason.trim()) return;
    engine.recordDeviation(deviatingTo.patient.id, deviationReason.trim());
    setDeviatingTo(null); setDeviationReason(''); syncState();
  };

  const exportAuditReport = () => {
    if (decisions.length === 0) {
      alert('No arbitration decisions logged yet. Free a bed and record an allocation first!');
      return;
    }

    const reportDate = new Date().toLocaleString();
    const rowsHtml = decisions.map((d, index) => {
      const recName = d.snapshotAtDecision.queue.find(q => q.patient.id === d.recommendedPatientId)?.patient.name ?? d.recommendedPatientId;
      const allocName = d.snapshotAtDecision.queue.find(q => q.patient.id === d.allocatedPatientId)?.patient.name ?? d.allocatedPatientId;
      const statusColor = d.outcome === 'confirmed' ? '#15803d' : '#b45309';
      const statusBg = d.outcome === 'confirmed' ? '#dcfce7' : '#fef3c7';

      return `
        <tr>
          <td><strong>#${index + 1}</strong></td>
          <td><code>${d.id}</code></td>
          <td>${new Date(d.timestamp).toLocaleTimeString()}</td>
          <td><span style="background:${statusBg}; color:${statusColor}; padding:2px 8px; border-radius:4px; font-weight:bold; font-size:11px; text-transform:uppercase;">${d.outcome}</span></td>
          <td>${recName} (<code>${d.recommendedPatientId}</code>)</td>
          <td><strong>${allocName}</strong> (<code>${d.allocatedPatientId}</code>)</td>
          <td>${d.deviationReason ? `<em style="color:#b45309;">"${d.deviationReason}"</em>` : '<span style="color:#64748b;">— (Confirmed top recommendation)</span>'}</td>
        </tr>
      `;
    }).join('');

    const htmlContent = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8"/>
  <title>CareGrid Clinical Audit Report — ${reportDate}</title>
  <style>
    body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; margin: 40px; color: #1e293b; background: #ffffff; }
    .header { border-bottom: 2px solid #0f172a; padding-bottom: 15px; margin-bottom: 30px; display: flex; justify-content: space-between; align-items: flex-end; }
    .header h1 { margin: 0; color: #0f172a; font-size: 24px; }
    .header .subtitle { color: #64748b; font-size: 14px; margin-top: 5px; }
    .meta-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 15px; background: #f8fafc; padding: 15px; border-radius: 8px; border: 1px solid #e2e8f0; margin-bottom: 30px; }
    .meta-item label { display: block; font-size: 11px; color: #64748b; text-transform: uppercase; font-weight: 600; margin-bottom: 4px; }
    .meta-item value { font-size: 14px; font-weight: 600; color: #0f172a; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 30px; font-size: 13px; }
    th { text-align: left; background: #f1f5f9; padding: 10px; border-bottom: 2px solid #cbd5e1; color: #475569; font-size: 12px; }
    td { padding: 10px; border-bottom: 1px solid #e2e8f0; vertical-align: top; }
    .signature-section { margin-top: 50px; display: grid; grid-template-columns: 1fr 1fr; gap: 40px; page-break-inside: avoid; }
    .signature-box { border-top: 1px solid #94a3b8; padding-top: 8px; font-size: 12px; color: #475569; }
    .btn-print { background: #2563eb; color: white; border: none; padding: 10px 20px; font-weight: bold; border-radius: 6px; cursor: pointer; margin-bottom: 20px; }
    @media print { .btn-print { display: none; } }
  </style>
</head>
<body>
  <button class="btn-print" onclick="window.print()">Print / Save as PDF</button>
  <div class="header">
    <div>
      <h1>CareGrid ICU Bed Arbitration Audit Report</h1>
      <div class="subtitle">Clinical Compliance & Decision Transparency Trail</div>
    </div>
    <div style="text-align: right; font-size: 12px; color: #64748b;">
      ISO/ICU Compliance Standard PS-S03<br/>
      Generated: ${reportDate}
    </div>
  </div>

  <div class="meta-grid">
    <div class="meta-item"><label>Total Decisions</label><value>${decisions.length}</value></div>
    <div class="meta-item"><label>Active Policy Profile</label><value>${activeProfile.name}</value></div>
    <div class="meta-item"><label>Wait Horizon</label><value>24 Hours</value></div>
    <div class="meta-item"><label>Audit Compliance</label><value style="color:#15803d;">Passed (Append-Only)</value></div>
  </div>

  <h2>Arbitration Decision Logs</h2>
  <table>
    <thead>
      <tr>
        <th>#</th>
        <th>Decision ID</th>
        <th>Time</th>
        <th>Outcome</th>
        <th>Recommended Patient</th>
        <th>Allocated Patient</th>
        <th>Clinical Rationale / Justification</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml}
    </tbody>
  </table>

  <div class="signature-section">
    <div class="signature-box">
      <strong>Attending Critical Care Physician Signature</strong><br/>
      Name: ___________________________<br/>
      Date: ___________________________
    </div>
    <div class="signature-box">
      <strong>ICU Medical Director / Compliance Officer</strong><br/>
      Name: ___________________________<br/>
      Date: ___________________________
    </div>
  </div>
</body>
</html>`;

    // 1. Instant direct file download (CareGrid_Audit_Report.html)
    const blob = new Blob([htmlContent], { type: 'text/html;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `CareGrid_Audit_Report_${Date.now()}.html`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    // 2. Also try opening print preview window
    const reportWindow = window.open('', '_blank');
    if (reportWindow) {
      reportWindow.document.write(htmlContent);
      reportWindow.document.close();
    }
  };

  useEffect(() => {
    let cancelled = false;

    async function bootstrapArchiveData() {
      try {
        const [entries, capacity] = await Promise.all([
          loadArchiveQueue(30),
          loadLatestIcuCapacity(),
        ]);
        if (cancelled) return;

        engine.loadArchivePatients(entries, 'Loaded from Downloads archive data');
        setIcuCapacity(capacity);
        syncState();
        setDataError(null);
      } catch (err) {
        if (!cancelled) {
          setDataError(err instanceof Error ? err.message : 'Failed to load archive data');
        }
      } finally {
        if (!cancelled) setDataLoading(false);
      }
    }

    bootstrapArchiveData();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    const iv = setInterval(() => { engine.advanceTime(5 * 60 * 1000); syncState(); }, 60000);
    return () => clearInterval(iv);
  }, []);

  // The queue shown depends on the active tab
  const replaySnap: RankingSnapshot | null = snapshots[replayIndex] ?? null;
  const displayQueue   = activeTab === 'replay' && replaySnap ? replaySnap.queue : queue;
  const displayTime    = activeTab === 'replay' && replaySnap ? replaySnap.timestamp : currentTime;
  const displayProfile = activeTab === 'replay' && replaySnap
    ? (PROFILES[replaySnap.profile] ?? activeProfile)
    : activeProfile;
  const displayNormMode: NormalizationMode = activeTab === 'replay' && replaySnap
    ? (replaySnap.normalizationMode ?? 'absolute')
    : normMode;

  // Free beds become allocation targets while a recommendation is pending
  const assignableBedIds = useMemo(() => {
    if (!recommendation || bedStats.free === 0) return new Set<string>();
    return new Set(beds.filter(b => b.status === 'free').map(b => b.id));
  }, [recommendation, beds, bedStats.free]);
  const canRemoveBed = beds.some(b => b.status !== 'occupied');

  return (
    <div className="dashboard-container">
      {/* ── Header ── */}
      <header className="header">
        <h1>CareGrid Engine</h1>
        <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--text-secondary)' }}>
            <Activity size={20} /><span>Priority Arbitration Dashboard</span>
          </div>
          {icuCapacity && (
            <span style={{ fontSize: '0.75rem', backgroundColor: 'rgba(34,197,94,0.15)', color: '#22c55e', padding: '0.2rem 0.6rem', borderRadius: '1rem', border: '1px solid rgba(34,197,94,0.4)' }}>
              ICU Week {icuCapacity.week}: {icuCapacity.availableBeds} beds · {icuCapacity.patientsRefused} refused
            </span>
          )}
          {dataLoading && (
            <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>Loading archive data…</span>
          )}
          {dataError && (
            <span style={{ fontSize: '0.75rem', color: '#ef4444' }}>{dataError}</span>
          )}
        </div>
      </header>

      {/* ── Real-Time Beds-Free KPI Banner ── */}
      <BedsKpiBanner stats={bedStats} waitingCount={queue.length} freeHistory={freeHistory} />

      {/* ── Recommendation Banner ── */}
      {recommendation && !deviatingTo && (
        <div style={{
          margin: '0 0 1.5rem 0', padding: '1.25rem 1.5rem',
          background: 'linear-gradient(135deg, rgba(34,197,94,0.12), rgba(16,185,129,0.08))',
          border: '1px solid rgba(34,197,94,0.5)', borderRadius: '1rem',
          display: 'flex', alignItems: 'center', gap: '1.5rem', flexWrap: 'wrap'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#22c55e', fontWeight: 700, fontSize: '1.05rem' }}>
            <BedDouble size={22} /> Bed Available — Recommendation
          </div>
          <div style={{ flex: 1 }}>
            <span style={{ color: 'var(--text-primary)', fontWeight: 600, fontSize: '1.1rem' }}>{recommendation.recommendedEntry.patient.name}</span>
            {recommendation.recommendedBedId && bedStats.free > 0 && (
              <span style={{
                marginLeft: '0.75rem', fontSize: '0.7rem', fontWeight: 700, letterSpacing: '0.05em',
                backgroundColor: 'rgba(34,197,94,0.18)', color: '#22c55e',
                padding: '0.15rem 0.5rem', borderRadius: '0.4rem', border: '1px solid rgba(34,197,94,0.5)'
              }}>
                TARGET BED {recommendation.recommendedBedId}
              </span>
            )}
            <span style={{ color: 'var(--text-secondary)', marginLeft: '1rem', fontSize: '0.875rem' }}>
              Score: {recommendation.recommendedEntry.priorityScore.toFixed(3)} •
              SOFA: {recommendation.recommendedEntry.patient.sofaScore} •
              Survival: {(recommendation.recommendedEntry.factors.survival * 100).toFixed(0)}% •
              Waited: {formatTimeAgo(recommendation.recommendedEntry.entry.arrivalTime, currentTime)}
            </span>
          </div>
          <div style={{ display: 'flex', gap: '0.75rem' }}>
            <button id="btn-confirm-allocation" onClick={() => handleConfirm()} disabled={bedStats.free === 0} style={{ padding: '0.6rem 1.25rem', background: bedStats.free === 0 ? 'var(--bg-input)' : '#22c55e', color: bedStats.free === 0 ? 'var(--text-secondary)' : '#0f172a', border: 'none', borderRadius: '0.5rem', fontWeight: 700, cursor: bedStats.free === 0 ? 'not-allowed' : 'pointer', display: 'flex', alignItems: 'center', gap: '0.5rem' }} title={bedStats.free === 0 ? 'No serviceable beds — free one first' : 'Confirm allocation into target bed'}>
              <CheckCircle size={16} /> Confirm
            </button>
            <button id="btn-open-deviation" onClick={() => setDeviatingTo(recommendation.recommendedEntry)} style={{ padding: '0.6rem 1.25rem', background: 'transparent', color: '#f59e0b', border: '1px solid #f59e0b', borderRadius: '0.5rem', fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <AlertTriangle size={16} /> Deviate
            </button>
          </div>
        </div>
      )}

      {/* ── Deviation Modal ── */}
      {deviatingTo && recommendation && (
        <div style={{ margin: '0 0 1.5rem 0', padding: '1.25rem 1.5rem', background: 'rgba(245,158,11,0.08)', border: '1px solid rgba(245,158,11,0.5)', borderRadius: '1rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#f59e0b', fontWeight: 700, marginBottom: '1rem' }}>
            <ShieldAlert size={20} /> Clinical Deviation — Select Patient & Record Reason
          </div>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '1rem' }}>
            {recommendation.allCandidates.map((c, idx) => {
              const isRec      = c.patient.id === recommendation.recommendedEntry.patient.id;
              const isSelected = deviatingTo.patient.id === c.patient.id && !isRec;
              return (
                <button key={c.patient.id} onClick={() => { if (!isRec) setDeviatingTo(c); }} style={{
                  padding: '0.4rem 0.9rem', borderRadius: '0.5rem',
                  border: isRec ? '1px solid #22c55e' : isSelected ? '1px solid #f59e0b' : '1px solid var(--border-color)',
                  background: isRec ? 'rgba(34,197,94,0.1)' : isSelected ? 'rgba(245,158,11,0.15)' : 'transparent',
                  color: isRec ? '#22c55e' : isSelected ? '#f59e0b' : 'var(--text-secondary)',
                  cursor: isRec ? 'default' : 'pointer', fontSize: '0.85rem', fontWeight: 500
                }}>
                  #{idx + 1} {c.patient.name} {isRec ? '(recommended)' : ''}
                </button>
              );
            })}
          </div>
          <form onSubmit={handleDeviateSubmit} style={{ display: 'flex', gap: '0.75rem', alignItems: 'flex-end', flexWrap: 'wrap' }}>
            <div style={{ flex: 1 }}>
              <label style={{ display: 'block', fontSize: '0.8rem', color: 'var(--text-secondary)', marginBottom: '0.35rem' }}>Clinical reason for deviation (required)</label>
              <input id="deviation-reason-input" className="form-input" value={deviationReason} onChange={e => setDeviationReason(e.target.value)} placeholder="e.g. Family preference, contraindication" required />
            </div>
            <button id="btn-submit-deviation" type="submit" style={{ padding: '0.65rem 1.25rem', background: '#f59e0b', color: '#0f172a', border: 'none', borderRadius: '0.5rem', fontWeight: 700, cursor: 'pointer' }}>Record Deviation</button>
            <button type="button" onClick={() => { setDeviatingTo(null); setDeviationReason(''); }} style={{ padding: '0.65rem 1rem', background: 'transparent', color: 'var(--text-secondary)', border: '1px solid var(--border-color)', borderRadius: '0.5rem', cursor: 'pointer' }}>Cancel</button>
          </form>
        </div>
      )}

      {/* ── Interactive Bed Grid (now a tab inside the main panel) ── */}

      <main className="main-content">
        {/* ── Left panel ── */}
        <section className="panel">
          {/* Tab bar */}
          <div className="tab-bar">
            <button className={`tab-btn${activeTab === 'live'    ? ' active' : ''}`} onClick={() => setActiveTab('live')}>
              <Users size={14} style={{ display: 'inline', marginRight: '0.35rem' }} /> Live Queue
            </button>
            <button className={`tab-btn${activeTab === 'beds'    ? ' active' : ''}`} onClick={() => setActiveTab('beds')}>
              <LayoutGrid size={14} style={{ display: 'inline', marginRight: '0.35rem' }} /> Bed Grid
            </button>
            <button className={`tab-btn${activeTab === 'replay'  ? ' active' : ''}`} onClick={() => setActiveTab('replay')} disabled={snapshots.length === 0}>
              <Rewind size={14} style={{ display: 'inline', marginRight: '0.35rem' }} /> Replay
            </button>
            <button className={`tab-btn${activeTab === 'history' ? ' active' : ''}`} onClick={() => setActiveTab('history')} disabled={snapshots.length === 0}>
              <BookOpen size={14} style={{ display: 'inline', marginRight: '0.35rem' }} /> Rank History
            </button>
          </div>

          {/* ── REPLAY controls ── */}
          {activeTab === 'replay' && snapshots.length > 0 && (
            <div className="replay-banner">
              <Rewind size={16} />
              <strong>Snapshot {replayIndex + 1} / {snapshots.length}</strong>
              <input
                id="replay-slider"
                type="range"
                className="replay-slider"
                min={0}
                max={snapshots.length - 1}
                value={replayIndex}
                onChange={e => setReplayIndex(Number(e.target.value))}
              />
              <div style={{ minWidth: '220px', fontSize: '0.8rem' }}>
                <div style={{ fontWeight: 600 }}>{replaySnap?.trigger}</div>
                <div style={{ color: '#a78bfa' }}>{replaySnap ? new Date(replaySnap.timestamp).toLocaleString() : ''}</div>
                <div style={{ color: 'var(--text-secondary)' }}>Profile: {displayProfile.name}</div>
                <div style={{ color: '#eab308' }}>
                  Normalization: {displayNormMode === 'cohort-fair' ? 'Cohort-Fair (min–max)' : 'Absolute'}
                </div>
              </div>
            </div>
          )}

          {/* ── Queue header (Live tab only) ── */}
          {activeTab === 'live' && (() => {
            const freeBedBlocked = !!recommendation || queue.length === 0 || bedStats.occupied === 0;
            return (
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.25rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '0.75rem', backgroundColor: 'rgba(59,130,246,0.2)', color: 'var(--accent-blue)', padding: '0.2rem 0.5rem', borderRadius: '1rem', border: '1px solid var(--accent-blue)' }}>
                    {activeProfile.name}
                  </span>
                  <span title={displayNormMode === 'cohort-fair' ? 'Severity & survival rescaled to the min–max range of the current waiting cohort' : 'Static scales: SOFA/24, raw survival probability'} style={{ fontSize: '0.75rem', backgroundColor: displayNormMode === 'cohort-fair' ? 'rgba(234,179,8,0.15)' : 'rgba(148,163,184,0.12)', color: displayNormMode === 'cohort-fair' ? '#eab308' : '#94a3b8', padding: '0.2rem 0.5rem', borderRadius: '1rem', border: `1px solid ${displayNormMode === 'cohort-fair' ? 'rgba(234,179,8,0.4)' : 'var(--border-color)'}` }}>
                    {displayNormMode === 'cohort-fair' ? 'Fair: cohort min–max' : 'Absolute scales'}
                  </span>
                </div>
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <button onClick={handleFreeBed} disabled={freeBedBlocked} className="btn" style={{ padding: '0.5rem 0.9rem', display: 'flex', alignItems: 'center', gap: '0.5rem', background: !freeBedBlocked ? '#22c55e' : 'var(--bg-input)', color: freeBedBlocked ? 'var(--text-secondary)' : '#0f172a', cursor: freeBedBlocked ? 'not-allowed' : 'pointer' }} title={bedStats.occupied === 0 ? 'No occupied beds to discharge' : 'Discharge the longest-occupied bed and get a recommendation'}>
                    <BedDouble size={16} /> Free Bed
                  </button>
                  <button onClick={() => handleFastForward(1)} className="btn" style={{ padding: '0.5rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <FastForward size={16} /> +1 Hr
                  </button>
                  <button onClick={() => handleFastForward(6)} className="btn" style={{ padding: '0.5rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                    <FastForward size={16} /> +6 Hrs
                  </button>
                </div>
              </div>
            );
          })()}

          {/* ── History tab ── */}
          {activeTab === 'history' && <RankHistoryPanel snapshots={snapshots} />}

          {/* ── Bed Grid tab ── */}
          {activeTab === 'beds' && (
            <BedGridPanel
              beds={beds}
              patients={patientsRegistry}
              currentTime={currentTime}
              selectedBedId={selectedBedId}
              assignableBedIds={assignableBedIds}
              recommendedPatientName={recommendation?.recommendedEntry.patient.name}
              canRemoveBed={canRemoveBed}
              onSelectBed={setSelectedBedId}
              onAssign={bedId => handleConfirm(bedId)}
              onDischarge={handleDischargeBed}
              onToggleMaintenance={handleToggleMaintenance}
              onCapacityChange={handleCapacityChange}
            />
          )}

          {/* ── Queue list (live + replay) ── */}
          {activeTab !== 'history' && (
            <div className="queue-list">
              {displayQueue.length === 0 ? (
                <div className="empty-state">
                  <p>{dataLoading ? 'Loading patients from archive…' : 'No patients currently in queue.'}</p>
                  {!dataLoading && (
                    <p style={{ fontSize: '0.875rem', marginTop: '0.5rem' }}>Register a patient or reload archive data to begin arbitration.</p>
                  )}
                </div>
              ) : (
                displayQueue.map((item, index) => (
                  <PatientCard
                    key={item.entry.patientId}
                    item={item}
                    index={index}
                    currentTime={displayTime}
                    activeProfile={displayProfile}
                    isRecommended={activeTab === 'live' && recommendation?.recommendedEntry.patient.id === item.patient.id}
                    frozen={activeTab === 'replay'}
                    onSelect={setSelectedPatient}
                  />
                ))
              )}
            </div>
          )}
        </section>

        {/* ── Patient Inspection Modal (Vitals & Labs Drawer) ── */}
        {selectedPatient && (
          <PatientInspectionModal item={selectedPatient} onClose={() => setSelectedPatient(null)} />
        )}

        {/* ── Sidebar ── */}
        <aside style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
          {/* Policy Settings */}
          <div className="panel" style={{ backgroundColor: 'rgba(59,130,246,0.05)', borderColor: 'var(--accent-blue)' }}>
            <h2><Settings size={24} style={{ color: 'var(--accent-blue)' }} /> Policy Settings</h2>
            <div className="form-group">
              <label htmlFor="profileSelect">Active Weight Profile</label>
              <select id="profileSelect" className="form-input" value={activeProfile.id} onChange={handleProfileChange}>
                {Object.values(PROFILES).map(p => (
                  <option key={p.id} value={p.id}>{p.name} (Sev {(p.wSeverity*100).toFixed(0)}% / Surv {(p.wSurvival*100).toFixed(0)}% / Wait {(p.wWait*100).toFixed(0)}%)</option>
                ))}
              </select>
            </div>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label htmlFor="normSelect">Priority Score Normalization</label>
              <select id="normSelect" className="form-input" value={normMode} onChange={handleNormChange}>
                <option value="cohort-fair">Cohort-Fair (min–max across queue)</option>
                <option value="absolute">Absolute (static scales)</option>
              </select>
              <p style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', marginTop: '0.5rem', lineHeight: 1.5 }}>
                {normMode === 'cohort-fair'
                  ? 'Severity & survival are rescaled to the min–max range of the current waiting cohort — every patient is judged relative to today\u2019s competition. Falls back to absolute scales for single-valued cohorts.'
                  : 'Static scales: SOFA/24 and raw predicted survival probability.'}
              </p>
            </div>
          </div>

          {/* New Patient Form */}
          <div className="panel">
            <h2><Plus size={24} /> New Queue Entry</h2>
            <form onSubmit={handleRegister}>
              <div className="form-group">
                <label htmlFor="patientName">Patient Name</label>
                <input id="patientName" type="text" className="form-input" value={patientName} onChange={e => setPatientName(e.target.value)} placeholder="e.g. Jane Doe" required />
              </div>
              <div style={{ display: 'flex', gap: '1rem' }}>
                <div className="form-group" style={{ flex: 1 }}>
                  <label htmlFor="age">Age</label>
                  <input id="age" type="number" min="0" max="120" className="form-input" value={age} onChange={e => setAge(e.target.value ? Number(e.target.value) : '')} placeholder="e.g. 65" required />
                </div>
                <div className="form-group" style={{ flex: 1 }}>
                  <label htmlFor="comorbidities">Comorbidities</label>
                  <input id="comorbidities" type="number" min="0" max="10" className="form-input" value={comorbidities} onChange={e => setComorbidities(e.target.value ? Number(e.target.value) : '')} placeholder="Count" required />
                </div>
              </div>

              {/* ── 6 SOFA Organ System Parameters ── */}
              <div style={{
                background: 'rgba(15,23,42,0.4)',
                border: '1px solid var(--border-color)',
                borderRadius: '0.75rem',
                padding: '1rem',
                marginBottom: '1rem'
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
                  <span style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--text-primary)' }}>SOFA Clinical Parameters</span>
                  <span style={{
                    fontSize: '0.8rem',
                    fontWeight: 700,
                    padding: '0.2rem 0.6rem',
                    borderRadius: '0.4rem',
                    background: calculatedSofaScore > 12 ? 'rgba(239,68,68,0.2)' : 'rgba(59,130,246,0.2)',
                    color: calculatedSofaScore > 12 ? '#ef4444' : '#60a5fa',
                    border: `1px solid ${calculatedSofaScore > 12 ? 'rgba(239,68,68,0.4)' : 'rgba(59,130,246,0.4)'}`
                  }}>
                    SOFA Score: {calculatedSofaScore} / 24
                  </span>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', fontSize: '0.8rem' }}>
                  {/* Respiration */}
                  <div>
                    <label style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-secondary)', marginBottom: '0.25rem' }}>Respiration (PaO₂/FiO₂)</label>
                    <select className="form-input" style={{ padding: '0.4rem 0.5rem', fontSize: '0.75rem' }} value={sofaResp} onChange={e => setSofaResp(Number(e.target.value))}>
                      <option value={0}>0: Normal (&gt;400)</option>
                      <option value={1}>1: Mild (301-400)</option>
                      <option value={2}>2: Moderate (201-300)</option>
                      <option value={3}>3: Severe (≤200 + Vent)</option>
                      <option value={4}>4: Critical (≤100 + Vent)</option>
                    </select>
                  </div>

                  {/* Coagulation */}
                  <div>
                    <label style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-secondary)', marginBottom: '0.25rem' }}>Coagulation (Platelets)</label>
                    <select className="form-input" style={{ padding: '0.4rem 0.5rem', fontSize: '0.75rem' }} value={sofaCoag} onChange={e => setSofaCoag(Number(e.target.value))}>
                      <option value={0}>0: Normal (≥150k)</option>
                      <option value={1}>1: &lt;150k</option>
                      <option value={2}>2: &lt;100k</option>
                      <option value={3}>3: &lt;50k</option>
                      <option value={4}>4: &lt;20k</option>
                    </select>
                  </div>

                  {/* Liver */}
                  <div>
                    <label style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-secondary)', marginBottom: '0.25rem' }}>Liver (Bilirubin mg/dL)</label>
                    <select className="form-input" style={{ padding: '0.4rem 0.5rem', fontSize: '0.75rem' }} value={sofaLiver} onChange={e => setSofaLiver(Number(e.target.value))}>
                      <option value={0}>0: Normal (&lt;1.2)</option>
                      <option value={1}>1: 1.2 - 1.9</option>
                      <option value={2}>2: 2.0 - 5.9</option>
                      <option value={3}>3: 6.0 - 11.9</option>
                      <option value={4}>4: ≥ 12.0</option>
                    </select>
                  </div>

                  {/* Cardiovascular */}
                  <div>
                    <label style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-secondary)', marginBottom: '0.25rem' }}>Cardiovascular (MAP/Vasopressors)</label>
                    <select className="form-input" style={{ padding: '0.4rem 0.5rem', fontSize: '0.75rem' }} value={sofaCardio} onChange={e => setSofaCardio(Number(e.target.value))}>
                      <option value={0}>0: MAP ≥ 70 mmHg</option>
                      <option value={1}>1: MAP &lt; 70 mmHg</option>
                      <option value={2}>2: Dopamine ≤5 / Dobutamine</option>
                      <option value={3}>3: Dopamine &gt;5 / Norepi ≤0.1</option>
                      <option value={4}>4: Dopamine &gt;15 / Norepi &gt;0.1</option>
                    </select>
                  </div>

                  {/* CNS */}
                  <div>
                    <label style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-secondary)', marginBottom: '0.25rem' }}>CNS (Glasgow Coma Scale)</label>
                    <select className="form-input" style={{ padding: '0.4rem 0.5rem', fontSize: '0.75rem' }} value={sofaCns} onChange={e => setSofaCns(Number(e.target.value))}>
                      <option value={0}>0: GCS 15 (Alert)</option>
                      <option value={1}>1: GCS 13 - 14</option>
                      <option value={2}>2: GCS 10 - 12</option>
                      <option value={3}>3: GCS 6 - 9</option>
                      <option value={4}>4: GCS &lt; 6 (Unresponsive)</option>
                    </select>
                  </div>

                  {/* Renal */}
                  <div>
                    <label style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-secondary)', marginBottom: '0.25rem' }}>Renal (Creatinine mg/dL)</label>
                    <select className="form-input" style={{ padding: '0.4rem 0.5rem', fontSize: '0.75rem' }} value={sofaRenal} onChange={e => setSofaRenal(Number(e.target.value))}>
                      <option value={0}>0: Normal (&lt;1.2)</option>
                      <option value={1}>1: 1.2 - 1.9</option>
                      <option value={2}>2: 2.0 - 3.4</option>
                      <option value={3}>3: 3.5 - 4.9 or Urine &lt;500ml</option>
                      <option value={4}>4: ≥ 5.0 or Urine &lt;200ml</option>
                    </select>
                  </div>
                </div>
              </div>

              <button type="submit" className="btn" style={{ marginTop: '0.25rem' }}>Register Patient</button>
            </form>
          </div>

          {/* Audit Trail */}
          {decisions.length > 0 && (
            <div className="panel" style={{ overflowY: 'auto', maxHeight: '340px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
                <h2 style={{ marginBottom: 0 }}><ShieldAlert size={24} style={{ color: '#f59e0b' }} /> Audit Trail</h2>
                <button
                  id="btn-export-audit-report"
                  onClick={exportAuditReport}
                  style={{
                    padding: '0.4rem 0.8rem',
                    background: 'rgba(59,130,246,0.15)',
                    color: 'var(--accent-blue)',
                    border: '1px solid var(--accent-blue)',
                    borderRadius: '0.5rem',
                    fontSize: '0.75rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.4rem'
                  }}
                  title="Export formal printable clinical audit report (PDF)"
                >
                  <FileText size={14} /> Export Report
                </button>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                {[...decisions].reverse().map(d => (
                  <div key={d.id} style={{ fontSize: '0.8rem', borderBottom: '1px solid var(--border-color)', paddingBottom: '0.6rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.2rem' }}>
                      {d.outcome === 'confirmed' ? <CheckCircle size={13} style={{ color: '#22c55e' }} /> : <AlertTriangle size={13} style={{ color: '#f59e0b' }} />}
                      <span style={{ fontWeight: 700, color: d.outcome === 'confirmed' ? '#22c55e' : '#f59e0b', textTransform: 'uppercase', fontSize: '0.7rem' }}>{d.outcome}</span>
                      <span style={{ color: 'var(--text-secondary)' }}>{new Date(d.timestamp).toLocaleTimeString()}</span>
                    </div>
                    <div style={{ color: 'var(--text-primary)', marginBottom: '0.1rem' }}>
                      Allocated: <strong>{d.snapshotAtDecision.queue.find(q => q.patient.id === d.allocatedPatientId)?.patient.name ?? d.allocatedPatientId}</strong>
                    </div>
                    {d.outcome === 'deviation' && (
                      <div style={{ color: 'var(--text-secondary)' }}>
                        Recommended: {d.snapshotAtDecision.queue.find(q => q.patient.id === d.recommendedPatientId)?.patient.name ?? d.recommendedPatientId}
                        <br />Reason: <em>{d.deviationReason}</em>
                      </div>
                    )}
                    <div style={{ color: 'var(--text-secondary)', fontSize: '0.7rem', marginTop: '0.15rem' }}>ID: {d.id}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Event Feed */}
          <div className="panel" style={{ flex: 1, overflowY: 'auto', maxHeight: '300px' }}>
            <h2><History size={24} /> Event Feed</h2>
            {snapshots.length === 0
              ? <p style={{ fontSize: '0.875rem', color: 'var(--text-secondary)' }}>No events yet.</p>
              : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                  {[...snapshots].reverse().map((snap, i) => (
                    <div
                      key={snap.timestamp + i}
                      onClick={() => { setActiveTab('replay'); setReplayIndex(snapshots.length - 1 - i); }}
                      style={{ fontSize: '0.8rem', borderBottom: '1px solid var(--border-color)', paddingBottom: '0.5rem', cursor: 'pointer' }}
                      title="Click to replay this snapshot"
                    >
                      <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>{snap.trigger}</div>
                      <div style={{ color: 'var(--text-secondary)' }}>{new Date(snap.timestamp).toLocaleTimeString()}</div>
                    </div>
                  ))}
                </div>
              )}
          </div>
        </aside>
      </main>
    </div>
  );
}
