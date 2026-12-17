import { useEffect, useRef, useState } from 'react';
import { personnel, savePlannedDay } from './api';
import type { WeeklyPlan } from './planning';
import { draftKey, readDraft, writeDraft, clearDraft, type RegisterFlush } from './drafts';
import {
  calculate,
  parisToday,
  isHours,
  dateLabel,
  emptyHours,
  holidays,
  hm,
  kinds,
  type Day,
  type Hours,
  type Kind,
} from './core';
const hourOptions = Array.from({ length: 24 }, (_, i) => (
  <option key={i}>{String(i).padStart(2, '0')}</option>
));
const minuteOptions = Array.from({ length: 60 }, (_, i) => (
  <option key={i}>{String(i).padStart(2, '0')}</option>
));
export function Clock({
  label,
  value,
  onChange,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (s: string) => void;
  disabled: boolean;
}) {
  const [h, m] = value ? value.split(':') : ['', ''];
  return (
    <fieldset className="hr-clock" disabled={disabled}>
      <legend>{label}</legend>
      <div>
        <select
          aria-label={label + ' — heure'}
          value={h}
          onChange={(e) => onChange(e.target.value ? e.target.value + ':' + (m || '00') : '')}
        >
          <option value="">Heure</option>
          {hourOptions}
        </select>
        <span>:</span>
        <select
          aria-label={label + ' — minute'}
          value={m}
          onChange={(e) => onChange((h || '00') + ':' + e.target.value)}
        >
          <option value="" disabled>
            Min.
          </option>
          {minuteOptions}
        </select>
      </div>
    </fieldset>
  );
}
export default function DayEditor({
  date,
  day,
  employeeId,
  session,
  onSaved,
  onDirty,
  onReload,
  carried = 0,
  draftScope,
  onRegisterFlush,
  onBusy,
  planned,
  onOpenPlanning,
  onPlanned,
}: {
  date: string;
  day: Day | undefined;
  employeeId: string;
  session?: string;
  onSaved: (day: Day) => void;
  onDirty: (dirty: boolean) => void;
  onReload: () => void;
  carried?: number;
  draftScope: string;
  onRegisterFlush: RegisterFlush;
  onBusy: (busy: boolean) => void;
  planned?: Hours | null;
  onOpenPlanning?: () => void;
  onPlanned: (plans: WeeklyPlan[]) => void;
}) {
  const key = draftKey(draftScope, 'day', employeeId + ':' + date);
  const [localDraft] = useState(() =>
    readDraft<{ hours: Hours; withPause: boolean }>(
      key,
      (value): value is { hours: Hours; withPause: boolean } =>
        !!value &&
        typeof value === 'object' &&
        isHours((value as { hours: unknown }).hours) &&
        typeof (value as { withPause: unknown }).withPause === 'boolean',
    ),
  );
  const recovery = useRef(localDraft);
  const recoverable =
    recovery.current?.version === (day?.version || 0) ? recovery.current.value : null;
  const [hours, setHours] = useState<Hours>(
      () => recoverable?.hours || day?.proposed || day?.approved || emptyHours(),
    ),
    [withPause, setWithPause] = useState(
      recoverable?.withPause ?? !!(day?.proposed || day?.approved)?.breakStart,
    ),
    [note, setNote] = useState(''),
    [error, setError] = useState(
      recovery.current && !recoverable
        ? 'Un brouillon local plus ancien a été conservé. Rechargez les données avant de le reprendre.'
        : '',
    ),
    [staleDraft, setStaleDraft] = useState(
      recovery.current && !recoverable ? recovery.current.value : null,
    ),
    [status, setStatus] = useState(
      recoverable ? 'Brouillon local récupéré. Sauvegarde en cours…' : '',
    ),
    [busy, setBusy] = useState(false),
    [savingMode, setSavingMode] = useState('draft');
  const version = useRef(day?.version || 0),
    dirty = useRef(!!recoverable),
    latest = useRef(hours),
    pauseRef = useRef(withPause),
    timer = useRef<ReturnType<typeof setTimeout> | null>(null),
    writing = useRef<Promise<boolean> | null>(null),
    mounted = useRef(true),
    saveRef = useRef<(mode: 'draft' | 'submit' | 'approve') => Promise<boolean>>(async () => false);
  pauseRef.current = withPause;
  const future = date > parisToday();
  const admin = !session,
    locked = busy && savingMode !== 'draft';
  let preview = '';
  try {
    preview = hm(calculate(date, hours).minutes);
  } catch (e) {
    preview = (e as Error).message;
  }
  useEffect(() => {
    mounted.current = true;
    onRegisterFlush(
      async () => {
        while (writing.current || dirty.current) {
          if (writing.current) {
            if (!(await writing.current)) return false;
          } else if (!(await saveRef.current('draft'))) return false;
        }
        return true;
      },
      () =>
        !dirty.current ||
        writeDraft(key, version.current, { hours: latest.current, withPause: pauseRef.current }),
    );
    if (recoverable) {
      onDirty(true);
      schedule();
    }
    return () => {
      mounted.current = false;
      if (timer.current) clearTimeout(timer.current);
      onRegisterFlush(null);
    };
  }, []);
  async function save(mode: 'draft' | 'submit' | 'approve'): Promise<boolean> {
    if (timer.current) clearTimeout(timer.current);
    while (writing.current) {
      if (!(await writing.current)) return false;
    }
    const submitted = { ...latest.current },
      pause = pauseRef.current;
    if (mode === 'draft' && !dirty.current) return true;
    onDirty(true);
    if (mode !== 'draft') onBusy(true);
    setSavingMode(mode);
    setBusy(true);
    setError('');
    // Defer execution so the write reference exists even when a local save finishes synchronously.
    const operation = Promise.resolve().then(async () => {
      try {
        if (
          mode !== 'draft' &&
          pause &&
          submitted.kind === 'work' &&
          (!submitted.breakStart || !submitted.breakEnd)
        )
          throw new Error('Renseignez le début et la fin de pause.');
        if (admin && future) {
          if (mode === 'draft') {
            if (!writeDraft(key, version.current, { hours: submitted, withPause: pause }))
              throw new Error('Le brouillon local ne peut pas être conservé.');
            dirty.current = false;
            if (mounted.current) {
              onDirty(false);
              setStatus(
                'Brouillon prévisionnel conservé sur cet appareil. Cliquez sur Enregistrer les horaires prévus pour le sauvegarder en ligne.',
              );
            }
            return true;
          }
          calculate(date, submitted);
          const result = await savePlannedDay(employeeId, date, submitted);
          dirty.current = false;
          clearDraft(key);
          if (mounted.current) {
            onPlanned(result.plans);
            onDirty(false);
            setStatus(
              'Horaires prévus enregistrés en ligne. Ils ne sont pas comptabilisés comme des heures travaillées.',
            );
          }
          return true;
        }
        const data = await personnel(session ? 'employee_save' : 'day_save', {
          employeeId,
          session,
          date,
          version: version.current,
          hours: submitted,
          mode,
          reviewNote:
            note.trim() ||
            (admin && mode === 'approve' && day?.approved
              ? 'Correction des horaires par la direction.'
              : ''),
        });
        version.current = data.day.version;
        dirty.current =
          JSON.stringify(latest.current) !== JSON.stringify(submitted) ||
          pauseRef.current !== pause;
        if (!dirty.current) clearDraft(key);
        else
          writeDraft(key, version.current, { hours: latest.current, withPause: pauseRef.current });
        if (mounted.current) {
          onSaved(data.day);
          setStatus(
            mode === 'draft'
              ? 'Brouillon enregistré automatiquement.'
              : mode === 'submit'
                ? 'Envoyé à la direction.'
                : 'Horaires validés.',
          );
          if (mode !== 'draft') {
            latest.current = data.day.proposed || data.day.approved || emptyHours();
            setHours(latest.current);
            setWithPause(!!latest.current.breakStart);
            dirty.current = false;
            clearDraft(key);
          }
          onDirty(dirty.current);
        }
        return true;
      } catch (e) {
        if (mounted.current) {
          setError((e as Error).message);
          setStatus('Échec de la sauvegarde. La saisie locale est conservée.');
        }
        return false;
      } finally {
        writing.current = null;
        if (mode !== 'draft') onBusy(false);
        if (mounted.current) {
          setBusy(false);
          onDirty(dirty.current);
        }
      }
    });
    writing.current = operation;
    const success = await operation;
    if (success && dirty.current && mounted.current && mode === 'draft') schedule();
    return success;
  }
  saveRef.current = save;
  function schedule() {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      if (dirty.current) void saveRef.current('draft');
    }, 650);
  }
  function change(patch: Partial<Hours>) {
    const value = { ...latest.current, ...patch };
    latest.current = value;
    setHours(value);
    dirty.current = true;
    writeDraft(key, version.current, { hours: value, withPause: pauseRef.current });
    onDirty(true);
    setStatus('Modification en cours…');
    schedule();
  }
  async function decision(value: 'approve' | 'return' | 'discard') {
    while (writing.current) {
      if (!(await writing.current)) return;
    }
    if (timer.current) clearTimeout(timer.current);
    onDirty(true);
    onBusy(true);
    setSavingMode('decision');
    setBusy(true);
    setError('');
    try {
      const data = await personnel(value === 'discard' ? 'day_discard' : 'day_review', {
        employeeId,
        date,
        version: version.current,
        decision: value,
        reviewNote: note,
      });
      if (!mounted.current) return;
      version.current = data.day.version;
      dirty.current = false;
      onDirty(false);
      clearDraft(key);
      latest.current = data.day.proposed || data.day.approved || emptyHours();
      setHours(latest.current);
      setWithPause(!!latest.current.breakStart);
      onSaved(data.day);
      setStatus(
        value === 'return'
          ? 'Demande renvoyée avec commentaire.'
          : value === 'discard'
            ? 'Demande retirée.'
            : 'Demande validée.',
      );
    } catch (e) {
      if (mounted.current) setError((e as Error).message);
    } finally {
      onBusy(false);
      if (mounted.current) {
        setBusy(false);
        onDirty(dirty.current);
      }
    }
  }
  const holiday = holidays(+date.slice(0, 4))[date];
  return (
    <section className="hr-day-editor">
      <div className="hr-editor-heading">
        <span>JOURNÉE</span>
        <h2>{dateLabel(date)}</h2>
        {holiday && <p className="hr-holiday">✦ {holiday} — les heures restent à déclarer.</p>}
      </div>
      {future && (
        <p className="hr-notice">
          Cette journée est à venir. Préparez les horaires dans le planning prévisionnel ; ils
          seront confirmés après le travail effectué.
        </p>
      )}
      {admin && onOpenPlanning && (
        <div className="hr-plan-reference">
          <strong>Préparer une semaine ou un mois à l’avance</strong>
          <p>
            Les horaires prévus sont enregistrés dans le planning, indépendamment des brouillons et
            des relevés comptables.
          </p>
          <button type="button" onClick={onOpenPlanning}>
            Ouvrir le planning prévisionnel
          </button>
        </div>
      )}
      {staleDraft && (
        <div className="hr-notice">
          <p>
            Un brouillon local plus ancien est disponible. Les données actuelles restent affichées.
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              pauseRef.current = staleDraft.withPause;
              setWithPause(staleDraft.withPause);
              change(staleDraft.hours);
              setStaleDraft(null);
              setError('');
            }}
          >
            Reprendre le brouillon local pour vérification
          </button>
        </div>
      )}
      {planned && (
        <div className="hr-plan-reference">
          <strong>Horaires planifiés — non comptabilisés</strong>
          <p>
            {planned.kind === 'work'
              ? `${planned.arrival}–${planned.departure}${planned.overnight ? ' (+1j)' : ''}${planned.breakStart ? ` · Pause ${planned.breakStart}–${planned.breakEnd}` : ''}`
              : kinds[planned.kind]}
          </p>
          <button
            type="button"
            disabled={busy || date > parisToday()}
            onClick={() => {
              if (
                !dirty.current ||
                confirm('Remplacer la saisie locale par les horaires prévus ?')
              ) {
                setWithPause(!!planned.breakStart);
                pauseRef.current = !!planned.breakStart;
                change({ ...planned });
              }
            }}
          >
            Reprendre le prévu pour vérifier les heures réelles
          </button>
          <small>
            Vérifiez ou corrigez, puis validez explicitement. Aucune validation automatique.
          </small>
        </div>
      )}
      {carried > 0 && (
        <p className="hr-notice">
          Report validé du poste de la veille : {hm(carried)}. Saisissez ici uniquement un nouveau
          début de poste ; le report se corrige sur sa journée d’origine.
        </p>
      )}
      {day?.review_note && <p className="hr-notice">Direction : {day.review_note}</p>}
      {day?.approved && day.proposal_state !== 'none' && (
        <p className="hr-notice">
          Les heures déjà validées restent inchangées tant que cette correction n’est pas approuvée.
        </p>
      )}
      <label>
        Type de journée
        <select
          disabled={locked}
          value={hours.kind}
          onChange={(e) => change({ kind: e.target.value as Kind })}
        >
          {Object.entries(kinds).map(([v, n]) => (
            <option key={v} value={v}>
              {n}
            </option>
          ))}
        </select>
      </label>
      {hours.kind === 'work' && (
        <>
          <div className="hr-clocks">
            <Clock
              label="Arrivée"
              value={hours.arrival}
              onChange={(arrival) => change({ arrival })}
              disabled={locked}
            />
            <Clock
              label="Départ"
              value={hours.departure}
              onChange={(departure) => change({ departure })}
              disabled={locked}
            />
          </div>
          <label className="hr-check">
            <input
              type="checkbox"
              checked={hours.overnight}
              disabled={locked}
              onChange={(e) => change({ overnight: e.target.checked })}
            />
            Le départ est le lendemain
          </label>
          <label className="hr-check">
            <input
              type="checkbox"
              checked={withPause}
              disabled={locked}
              onChange={(e) => {
                setWithPause(e.target.checked);
                pauseRef.current = e.target.checked;
                if (e.target.checked) change({});
                else change({ breakStart: '', breakEnd: '' });
              }}
            />
            Avec une pause
          </label>
          {withPause && (
            <div className="hr-clocks">
              <Clock
                label="Début pause"
                value={hours.breakStart}
                onChange={(breakStart) => change({ breakStart })}
                disabled={locked}
              />
              <Clock
                label="Fin pause"
                value={hours.breakEnd}
                onChange={(breakEnd) => change({ breakEnd })}
                disabled={locked}
              />
            </div>
          )}
          <div className="hr-duration">
            <span>Temps de travail calculé</span>
            <strong>{preview}</strong>
          </div>
        </>
      )}
      <label>
        Remarque <small>Facultatif</small>
        <textarea
          aria-label="Remarque"
          maxLength={1000}
          value={hours.note}
          disabled={locked}
          onChange={(e) => change({ note: e.target.value })}
        />
      </label>
      {admin && (
        <label>
          Commentaire de validation / motif de correction <small>Facultatif pour enregistrer</small>
          <textarea
            maxLength={1000}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Facultatif pour enregistrer. Un motif de correction est ajouté automatiquement si nécessaire. Pour renvoyer une demande, expliquez la correction souhaitée."
          />
        </label>
      )}
      {error && (
        <p role="alert" className="hr-error">
          {error}
        </p>
      )}
      <p role="status" className="hr-save-status">
        {busy
          ? 'Enregistrement…'
          : status || 'Les modifications sont sauvegardées comme brouillon.'}
      </p>
      <div className="hr-actions">
        <button
          type="button"
          disabled={busy || (!admin && future)}
          className="hr-primary"
          onClick={() => void save(admin ? 'approve' : 'submit')}
        >
          {admin
            ? future
              ? 'Enregistrer les horaires prévus'
              : 'Enregistrer les heures'
            : 'Envoyer pour validation'}
        </button>
        <button type="button" disabled={busy} onClick={() => void save('draft')}>
          {admin && future ? 'Conserver le brouillon local' : 'Enregistrer le brouillon'}
        </button>
      </div>
      {admin && day?.proposal_state === 'pending' && (
        <div className="hr-review">
          <strong>Demande en attente</strong>
          <button
            type="button"
            disabled={busy || dirty.current}
            onClick={() => void decision('approve')}
          >
            Approuver la demande reçue
          </button>
          <button
            type="button"
            disabled={busy || dirty.current}
            onClick={() => void decision('return')}
          >
            Renvoyer pour correction
          </button>
        </div>
      )}
      {day && day.proposal_state !== 'none' && (
        <button
          type="button"
          className="hr-text-button"
          disabled={busy}
          onClick={() => {
            if (confirm('Retirer cette proposition ? Les heures déjà validées seront conservées.'))
              void decision('discard');
          }}
        >
          Retirer la proposition
        </button>
      )}
      <button
        type="button"
        className="hr-text-button"
        disabled={busy}
        onClick={() => {
          if (
            !dirty.current ||
            confirm('Abandonner les modifications locales et recharger la journée ?')
          ) {
            clearDraft(key);
            if (timer.current) clearTimeout(timer.current);
            onReload();
          }
        }}
      >
        Recharger cette journée
      </button>
    </section>
  );
}
