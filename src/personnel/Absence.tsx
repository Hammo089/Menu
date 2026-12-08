import { useEffect, useState } from 'react';
import { personnel } from './api';
import DateField from './DateField';
import { clearDraft, draftKey, readDraft, writeDraft } from './drafts';
import { kinds, isDate, type Kind } from './core';
export default function Absence({
  employeeId,
  session,
  date,
  onSaved,
  onBusy,
  draftScope,
  onBeforeSave,
}: {
  employeeId: string;
  session?: string;
  date: string;
  onSaved: () => Promise<void>;
  onBusy: (b: boolean) => void;
  draftScope: string;
  onBeforeSave: () => Promise<boolean>;
}) {
  const key = draftKey(draftScope, 'absence', employeeId + ':' + date),
    recovery = readDraft<{ start: string; end: string; kind: Kind; note: string }>(
      key,
      (v): v is { start: string; end: string; kind: Kind; note: string } =>
        !!v &&
        typeof v === 'object' &&
        typeof (v as { start: unknown }).start === 'string' &&
        isDate((v as { start: string }).start) &&
        typeof (v as { end: unknown }).end === 'string' &&
        isDate((v as { end: string }).end) &&
        Object.prototype.hasOwnProperty.call(kinds, (v as { kind: string }).kind) &&
        typeof (v as { note: unknown }).note === 'string',
    )?.value;
  const [open, setOpen] = useState(false),
    [start, setStart] = useState(recovery?.start || date),
    [end, setEnd] = useState(recovery?.end || date),
    [kind, setKind] = useState<Kind>(recovery?.kind || 'paid_leave'),
    [note, setNote] = useState(recovery?.note || ''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) writeDraft(key, 0, { start, end, kind, note });
  }, [open, start, end, kind, note]);
  return (
    <section className="hr-card hr-absence">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open}>
        Absence / repos sur une période
      </button>
      {open && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!start || !end || end < start) {
              setError('Choisissez une période valide (Du / Au).');
              return;
            }
            if (!(await onBeforeSave())) return;
            setBusy(true);
            onBusy(true);
            setError('');
            try {
              await personnel(session ? 'employee_absence_range' : 'absence_range', {
                employeeId,
                session,
                date: start,
                endDate: end,
                kind,
                note,
              });
              clearDraft(key);
              await onSaved();
              setOpen(false);
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setBusy(false);
              onBusy(false);
            }
          }}
        >
          <p>
            Les modifications de ce formulaire sont conservées localement jusqu’à votre envoi ou
            validation.
          </p>
          <p>
            Les journées déjà renseignées ne seront pas écrasées. Toute la période est annulée en
            cas de conflit.
          </p>
          <div className="hr-profile-grid">
            <DateField
              label="Premier jour"
              required
              disabled={busy}
              value={start}
              onChange={setStart}
            />
            <DateField
              label="Dernier jour inclus"
              required
              disabled={busy}
              value={end}
              onChange={setEnd}
            />
          </div>
          <label>
            Type d’absence
            <select value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
              {Object.entries(kinds)
                .filter(([k]) => k !== 'work')
                .map(([k, n]) => (
                  <option key={k} value={k}>
                    {n}
                  </option>
                ))}
            </select>
          </label>
          <label>
            Remarque
            <textarea maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
          {error && (
            <p role="alert" className="hr-error">
              {error}
            </p>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              clearDraft(key);
              setOpen(false);
              setStart(date);
              setEnd(date);
              setNote('');
            }}
          >
            Annuler le brouillon d’absence
          </button>
          <button className="hr-primary" disabled={busy}>
            {session ? 'Envoyer la période pour validation' : 'Valider la période'}
          </button>
        </form>
      )}
    </section>
  );
}
