import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { Clock } from './DayEditor';
import DateField from './DateField';
import { MonthPicker } from './Calendar';
import { planning, planningPeriod, download } from './api';
import {
  addDays,
  calculate,
  monthEnd,
  dateLabel,
  frenchDate,
  frenchMonth,
  fullName,
  hm,
  kinds,
  type Employee,
  type Hours,
} from './core';
import {
  weekOf,
  plannedMinutes,
  whatsappUrl,
  workHours,
  validPlans,
  type PlanDay,
  type WeeklyPlan,
} from './planning';
import { clearDraft, draftKey, readDraft, writeDraft, type RegisterFlush } from './drafts';
export default function WeeklyPlanner({
  employee,
  initialDate,
  onDirty,
  onBusy,
  onRegisterFlush,
  draftScope,
  onPlanSaved,
}: {
  employee: Employee;
  initialDate: string;
  onDirty: (b: boolean) => void;
  onBusy: (b: boolean) => void;
  onRegisterFlush: RegisterFlush;
  draftScope: string;
  onPlanSaved: (plans: WeeklyPlan[]) => void;
}) {
  const [mode, setMode] = useState<'week' | 'month'>('week'),
    [anchor, setAnchor] = useState(initialDate),
    [plans, setPlans] = useState<WeeklyPlan[]>([]),
    [loaded, setLoaded] = useState(false),
    [dirty, setDirty] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [format, setFormat] = useState<'pdf' | 'xlsx'>('pdf'),
    [exporting, setExporting] = useState(false),
    [copying, setCopying] = useState(false),
    [copyWeek, setCopyWeek] = useState(addDays(weekOf(initialDate), -7)),
    [reload, setReload] = useState(0),
    [staleDraft, setStaleDraft] = useState<WeeklyPlan[] | null>(null);
  const start = mode === 'week' ? weekOf(anchor) : anchor.slice(0, 7) + '-01',
    end = mode === 'week' ? addDays(start, 6) : monthEnd(anchor.slice(0, 7)),
    key = draftKey(draftScope, 'planning', employee.id + ':' + start + ':' + end);
  const latest = useRef(plans),
    dirtyRef = useRef(false),
    mounted = useRef(true),
    loading = useRef(false),
    writing = useRef<Promise<boolean> | null>(null),
    timer = useRef<ReturnType<typeof setTimeout> | null>(null),
    generation = useRef(0),
    saveRef = useRef<() => Promise<boolean>>(async () => false),
    keyRef = useRef(key);
  keyRef.current = key;
  const versionSum = (p: WeeklyPlan[]) => p.reduce((s, w) => s + w.version, 0);
  useEffect(() => {
    mounted.current = true;
    onRegisterFlush(
      async () => {
        while (writing.current || dirtyRef.current) {
          if (writing.current) {
            if (!(await writing.current)) return false;
          } else if (!(await saveRef.current())) return false;
        }
        return true;
      },
      () =>
        !dirtyRef.current || writeDraft(keyRef.current, versionSum(latest.current), latest.current),
    );
    return () => {
      mounted.current = false;
      generation.current++;
      if (timer.current) clearTimeout(timer.current);
      onRegisterFlush(null);
      onBusy(false);
    };
  }, []);
  useEffect(() => {
    const ticket = ++generation.current;
    loading.current = true;
    setBusy(true);
    onBusy(true);
    setLoaded(false);
    setError('');
    setNotice('');
    void planningPeriod('get', { employeeId: employee.id, startDate: start, endDate: end })
      .then((r) => {
        if (!mounted.current || generation.current !== ticket) return;
        if (!validPlans(r?.plans))
          throw new Error('Le planning reçu est incomplet. Réessayez le chargement.');
        const draft = readDraft<WeeklyPlan[]>(key, validPlans);
        const restore = draft && draft.version === versionSum(r.plans);
        latest.current = restore ? draft.value : r.plans;
        setPlans(latest.current);
        dirtyRef.current = !!restore;
        setDirty(!!restore);
        onDirty(!!restore);
        setLoaded(true);
        setStaleDraft(draft && !restore ? draft.value : null);
        onPlanSaved(r.plans);
        if (restore) {
          setNotice('Brouillon local récupéré.');
          schedule();
        } else if (draft)
          setError(
            'Un brouillon local plus ancien est conservé. Les horaires récents du serveur sont affichés ; rechargez ou reprenez vos modifications manuellement.',
          );
      })
      .catch((e) => {
        if (mounted.current && generation.current === ticket) setError(e.message);
      })
      .finally(() => {
        if (mounted.current && generation.current === ticket) {
          loading.current = false;
          setBusy(false);
          onBusy(false);
        }
      });
  }, [employee.id, start, end, reload]);
  function schedule() {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      if (dirtyRef.current) void saveRef.current();
    }, 800);
  }
  function change(next: WeeklyPlan[]) {
    latest.current = next;
    setPlans(next);
    dirtyRef.current = true;
    setDirty(true);
    onDirty(true);
    writeDraft(key, versionSum(next), next);
    setNotice('Modification en cours…');
    schedule();
  }
  async function save(): Promise<boolean> {
    if (timer.current) clearTimeout(timer.current);
    while (writing.current) {
      if (!(await writing.current)) return false;
    }
    if (!dirtyRef.current) {
      setNotice(
        versionSum(latest.current) > 0
          ? 'Planning déjà enregistré en ligne. Aucune note n’est nécessaire.'
          : 'Aucune modification à enregistrer. Renseignez les horaires, puis cliquez sur Enregistrer.',
      );
      return true;
    }
    if (loading.current) return false;
    const submitted = latest.current,
      ticket = generation.current,
      saveKey = key;
    try {
      for (const w of submitted) for (const d of w.days) if (d.hours) calculate(d.date, d.hours);
    } catch (e) {
      setError((e as Error).message + ' Le brouillon local est conservé.');
      return false;
    }
    setBusy(true);
    setError('');
    let operation!: Promise<boolean>;
    operation = (async () => {
      try {
        const r = await planningPeriod('save', {
          employeeId: employee.id,
          startDate: start,
          endDate: end,
          plans: submitted,
        });
        if (!mounted.current || ticket !== generation.current) {
          const parked = readDraft<WeeklyPlan[]>(saveKey, validPlans);
          if (parked && parked.version === versionSum(submitted)) {
            if (JSON.stringify(parked.value) === JSON.stringify(submitted)) clearDraft(saveKey);
            else {
              const adjusted = parked.value.map((w) => ({
                ...w,
                version:
                  r.plans.find((v: WeeklyPlan) => v.week_start === w.week_start)?.version || 0,
              }));
              writeDraft(saveKey, versionSum(adjusted), adjusted);
            }
          }
          return true;
        }
        onPlanSaved(r.plans);
        const changedDuringSave = latest.current !== submitted;
        if (changedDuringSave) {
          latest.current = latest.current.map((w) => ({
            ...w,
            version: r.plans.find((v: WeeklyPlan) => v.week_start === w.week_start)?.version || 0,
          }));
          writeDraft(saveKey, versionSum(latest.current), latest.current);
        } else {
          latest.current = r.plans;
          dirtyRef.current = false;
          clearDraft(saveKey);
        }
        setPlans(latest.current);
        setDirty(dirtyRef.current);
        onDirty(dirtyRef.current);
        setNotice('Planning enregistré automatiquement. Aucune heure réelle n’a été validée.');
        return true;
      } catch (e) {
        if (mounted.current && ticket === generation.current) {
          setError((e as Error).message);
          setNotice('Sauvegarde non confirmée — brouillon local conservé.');
        }
        return false;
      } finally {
        if (writing.current === operation) writing.current = null;
        if (mounted.current && ticket === generation.current) setBusy(false);
      }
    })();
    writing.current = operation;
    const ok = await operation;
    if (ok && dirtyRef.current && mounted.current && ticket === generation.current) schedule();
    return ok;
  }
  saveRef.current = save;
  async function move(next: string, nextMode = mode) {
    if (loading.current || exporting || copying) return;
    if (
      nextMode === mode &&
      (mode === 'week' ? weekOf(next) === start : next.slice(0, 7) === anchor.slice(0, 7))
    )
      return;
    if (dirtyRef.current && !writeDraft(key, versionSum(latest.current), latest.current)) {
      setError(
        'Le brouillon local ne peut pas être conservé. Enregistrez-le avant de changer de période.',
      );
      return;
    }
    if (timer.current) clearTimeout(timer.current);
    generation.current++;
    writing.current = null;
    setLoaded(false);
    dirtyRef.current = false;
    setDirty(false);
    onDirty(false);
    setMode(nextMode);
    setAnchor(next);
  }
  const update = useCallback(
    (date: string, hours: Hours | null) => {
      change(
        latest.current.map((w) => ({
          ...w,
          days: w.days.map((d) => (d.date === date ? { ...d, hours } : d)),
        })),
      );
    },
    [key],
  );
  async function copy() {
    if (!copyWeek || loading.current || writing.current) return;
    if (
      latest.current.some((w) => w.days.some((d) => d.date >= start && d.date <= end && d.hours)) &&
      !confirm(
        'Remplacer les horaires prévus de cette période par la semaine choisie ? Les heures réelles resteront inchangées.',
      )
    )
      return;
    setError('');
    setBusy(true);
    setCopying(true);
    onBusy(true);
    try {
      const r = await planning('get', { employeeId: employee.id, week: weekOf(copyWeek) });
      if (!mounted.current) return;
      if (!r.plan) throw new Error('Aucun planning enregistré pour cette semaine.');
      change(
        latest.current.map((w) => ({
          ...w,
          days: w.days.map((d) =>
            d.date < start || d.date > end
              ? d
              : {
                  ...d,
                  hours: r.plan.days[(new Date(d.date + 'T12:00Z').getUTCDay() + 6) % 7].hours,
                },
          ),
        })),
      );
      setNotice('Semaine copiée dans le planning prévisionnel.');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      if (mounted.current) {
        setBusy(false);
        setCopying(false);
        onBusy(false);
      }
    }
  }
  const visible = plans.flatMap((w) => w.days).filter((d) => d.date >= start && d.date <= end);
  let duration = 'Horaires à compléter';
  try {
    duration = hm(plannedMinutes(visible));
  } catch {
    /* incomplete local draft */
  }
  const combined: WeeklyPlan = {
    employee_id: employee.id,
    week_start: start,
    endDate: end,
    days: visible,
    note: [...new Set(plans.map((w) => w.note).filter(Boolean))].join('\n'),
    version: Math.max(0, ...plans.map((w) => w.version)),
    updated_at: '',
  };
  // A partial clock is a normal draft state, never a render error.
  let whatsapp = '';
  try {
    whatsapp = whatsappUrl(employee, combined);
  } catch {
    /* Complete the draft before sharing. */
  }
  async function exportFile(share: boolean) {
    if (exporting || !loaded) return;
    setExporting(true);
    onBusy(true);
    setError('');
    try {
      while (writing.current || dirtyRef.current) {
        if (writing.current) {
          if (!(await writing.current)) return;
        } else if (!(await saveRef.current())) return;
      }
      const m = await import('./planningFiles');
      const current = {
        ...combined,
        days: latest.current.flatMap((w) => w.days).filter((d) => d.date >= start && d.date <= end),
        version: Math.max(0, ...latest.current.map((w) => w.version)),
      };
      const blob =
        format === 'pdf'
          ? await m.planningPdf(employee, current)
          : m.planningExcel(employee, current);
      const file = new File(
        [blob],
        `Blanco-Planning-${fullName(employee).replace(/[\\/]/g, '-')}-${start}-${end}.${format}`,
        { type: blob.type },
      );
      if (share && navigator.share && navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({
            files: [file],
            title: `Planning Blanco · ${fullName(employee)}`,
            text: `Du ${frenchDate(start)} au ${frenchDate(end)}`,
          });
          setNotice('Partage ouvert. Choisissez WhatsApp et confirmez l’envoi.');
          return;
        } catch (e) {
          if ((e as DOMException).name === 'AbortError') return;
        }
      }
      download(file, file.name);
      if (share) {
        window.open(whatsapp, '_blank', 'noopener,noreferrer');
        setNotice(
          'Fichier téléchargé. Joignez-le à votre message WhatsApp, puis confirmez l’envoi.',
        );
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setExporting(false);
      onBusy(false);
    }
  }
  return (
    <section className="hr-card hr-planner">
      <h2>Planning · {fullName(employee)}</h2>
      <p className="hr-muted">
        Horaires prévisionnels uniquement. Ils ne deviennent jamais automatiquement des heures
        travaillées.
      </p>
      <div className="hr-toolbar">
        <label>
          Vue du planning
          <select
            value={mode}
            disabled={!loaded || exporting || copying}
            onChange={(e) => void move(anchor, e.target.value as typeof mode)}
          >
            <option value="week">Semaine</option>
            <option value="month">Mois</option>
          </select>
        </label>
        <button
          type="button"
          disabled={!loaded || exporting || copying}
          onClick={() => void move(mode === 'week' ? addDays(start, -7) : addDays(start, -1))}
        >
          ← {mode === 'week' ? 'Semaine précédente' : 'Mois précédent'}
        </button>
        {mode === 'week' ? (
          <DateField
            label="Semaine du lundi"
            required
            value={start}
            disabled={!loaded || exporting || copying}
            onChange={(v) => {
              if (v) void move(weekOf(v));
            }}
          />
        ) : (
          <MonthPicker
            disabled={!loaded || exporting || copying}
            month={anchor.slice(0, 7)}
            onChange={(v) => void move(v + '-01')}
          />
        )}
        <button
          type="button"
          disabled={!loaded || exporting || copying}
          onClick={() => void move(addDays(end, 1))}
        >
          {mode === 'week' ? 'Semaine suivante' : 'Mois suivant'} →
        </button>
      </div>
      <p>
        Du {frenchDate(start)} au {frenchDate(end)} · <strong>{duration} prévues</strong>
        {mode === 'month' ? ` · ${frenchMonth(anchor.slice(0, 7))}` : ''}
      </p>
      <details className="hr-copy-week">
        <summary>Copier une semaine enregistrée</summary>
        <DateField
          label="Semaine à copier"
          value={copyWeek}
          required
          onChange={(v) => {
            if (v) setCopyWeek(weekOf(v));
          }}
        />
        <p>En vue mensuelle, la semaine choisie est répétée sur le mois.</p>
        <button type="button" disabled={!loaded || busy} onClick={() => void copy()}>
          Copier dans la période affichée
        </button>
      </details>
      {staleDraft && (
        <div className="hr-notice">
          <p>Un ancien brouillon local est conservé. Les horaires actuels restent affichés.</p>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              change(
                latest.current.map((w) => ({
                  ...w,
                  days: staleDraft.find((old) => old.week_start === w.week_start)?.days || w.days,
                  note: staleDraft.find((old) => old.week_start === w.week_start)?.note || w.note,
                })),
              );
              setStaleDraft(null);
              setError('');
            }}
          >
            Reprendre le brouillon local pour vérification
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="hr-error">
          {error}
        </p>
      )}
      {!loaded && error && (
        <button type="button" onClick={() => setReload((v) => v + 1)}>
          Réessayer le chargement du planning
        </button>
      )}
      <p role="status" className="hr-save-status">
        {busy
          ? 'Enregistrement…'
          : notice ||
            (loaded
              ? 'Planning chargé. Modifications sauvegardées automatiquement.'
              : 'Chargement du planning…')}
      </p>
      {loaded && (
        <div className="hr-plan-days">
          {visible.map((day) => (
            <PlanDayCard key={day.date} day={day} onUpdate={update} locked={exporting || copying} />
          ))}
        </div>
      )}

      {loaded && (
        <label>
          Consigne pour la période <small>Facultatif</small>
          <textarea
            disabled={exporting || copying}
            maxLength={1500}
            value={plans[0]?.note || ''}
            onChange={(e) => change(latest.current.map((w) => ({ ...w, note: e.target.value })))}
          />
        </label>
      )}
      <div className="hr-actions">
        <button
          type="button"
          className="hr-primary"
          disabled={busy || !loaded || exporting || copying}
          onClick={() => void save()}
        >
          Enregistrer le planning
        </button>
        <button
          type="button"
          disabled={busy || exporting}
          onClick={() => {
            if (
              !dirtyRef.current ||
              confirm('Abandonner le brouillon local et recharger le planning ?')
            ) {
              clearDraft(key);
              if (timer.current) clearTimeout(timer.current);
              dirtyRef.current = false;
              setDirty(false);
              onDirty(false);
              setReload((v) => v + 1);
            }
          }}
        >
          Recharger le planning
        </button>
      </div>
      <div className="hr-plan-share">
        <h3>Exporter et envoyer à ce salarié</h3>
        <label>
          Format du programme
          <select value={format} onChange={(e) => setFormat(e.target.value as typeof format)}>
            <option value="pdf">PDF</option>
            <option value="xlsx">Excel</option>
          </select>
        </label>
        <div className="hr-actions">
          <button
            type="button"
            disabled={!loaded || busy || exporting}
            onClick={() => void exportFile(false)}
          >
            Télécharger {format === 'pdf' ? 'PDF' : 'Excel'}
          </button>
          <button
            type="button"
            disabled={!loaded || busy || exporting}
            onClick={() => void exportFile(true)}
          >
            Partager sur WhatsApp
          </button>
        </div>
        {whatsapp ? (
          <a href={whatsapp} target="_blank" rel="noreferrer">
            Ouvrir directement la conversation WhatsApp
          </a>
        ) : (
          <p>Complétez les horaires avant de partager ce planning. Votre brouillon est conservé.</p>
        )}
        {exporting && <p role="status">Préparation du document…</p>}
      </div>
    </section>
  );
}

const PlanDayCard = memo(function PlanDayCard({
  day,
  onUpdate,
  locked,
}: {
  day: PlanDay;
  locked: boolean;
  onUpdate: (date: string, hours: Hours | null) => void;
}) {
  const h = day.hours;
  let total = '';
  try {
    total = h?.kind === 'work' ? hm(calculate(day.date, h).minutes) : '';
  } catch {
    total = 'Horaires à compléter';
  }
  return (
    <section className="hr-plan-day" key={day.date}>
      <h3>{dateLabel(day.date)}</h3>
      <label>
        Statut — {frenchDate(day.date)}
        <select
          disabled={locked}
          value={h?.kind || 'unplanned'}
          onChange={(e) =>
            onUpdate(
              day.date,
              e.target.value === 'unplanned'
                ? null
                : { ...(h || workHours()), kind: e.target.value as Hours['kind'] },
            )
          }
        >
          <option value="unplanned">Non planifié</option>
          {Object.entries(kinds).map(([k, n]) => (
            <option key={k} value={k}>
              {n}
            </option>
          ))}
        </select>
      </label>
      {h?.kind === 'work' && (
        <>
          <div className="hr-clocks">
            <Clock
              label={`Arrivée ${frenchDate(day.date)}`}
              value={h.arrival}
              disabled={locked}
              onChange={(arrival) => onUpdate(day.date, { ...h, arrival })}
            />
            <Clock
              label={`Départ ${frenchDate(day.date)}`}
              value={h.departure}
              disabled={locked}
              onChange={(departure) => onUpdate(day.date, { ...h, departure })}
            />
          </div>
          <label className="hr-check">
            <input
              type="checkbox"
              disabled={locked}
              checked={h.overnight}
              onChange={(e) => onUpdate(day.date, { ...h, overnight: e.target.checked })}
            />
            Départ le lendemain
          </label>
          <div className="hr-clocks">
            <Clock
              label={`Début pause ${frenchDate(day.date)}`}
              value={h.breakStart}
              disabled={locked}
              onChange={(breakStart) => onUpdate(day.date, { ...h, breakStart })}
            />
            <Clock
              label={`Fin pause ${frenchDate(day.date)}`}
              value={h.breakEnd}
              disabled={locked}
              onChange={(breakEnd) => onUpdate(day.date, { ...h, breakEnd })}
            />
          </div>
          <button
            type="button"
            disabled={locked}
            onClick={() => onUpdate(day.date, { ...h, breakStart: '', breakEnd: '' })}
          >
            Sans pause
          </button>
          <p>{total}</p>
        </>
      )}
      {h && (
        <label>
          Remarque — {frenchDate(day.date)}
          <input
            disabled={locked}
            maxLength={1000}
            value={h.note}
            onChange={(e) => onUpdate(day.date, { ...h, note: e.target.value })}
          />
        </label>
      )}
    </section>
  );
});
