import { useEffect, useRef, useState } from 'react';
import { personnel } from './api';
import type { Employee } from './core';
import DateField from './DateField';
const fields = [
  ['birthDate', 'Date de naissance', 'date'],
  ['address', 'Adresse complète', 'text'],
  ['phone', 'Téléphone principal', 'tel'],
  ['alternatePhone', 'Téléphone alternatif', 'tel'],
  ['email', 'E-mail', 'email'],
  ['emergencyName', 'Contact d’urgence — nom', 'text'],
  ['emergencyRelation', 'Lien avec le contact d’urgence', 'text'],
  ['emergencyPhone', 'Téléphone d’urgence', 'tel'],
  ['contractStart', 'Début du contrat', 'date'],
  ['contractEnd', 'Fin du contrat', 'date'],
] as const;
export default function Profile({
  employee,
  onSaved,
  onDirty,
}: {
  employee: Employee;
  onSaved: (employee: Employee) => void;
  onDirty: (dirty: boolean) => void;
}) {
  const [form, setForm] = useState<Employee>(() => ({
      ...employee,
      profile: { ...employee.profile },
    })),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  useEffect(() => {
    onDirty(JSON.stringify(form) !== JSON.stringify(employee));
  }, [form]);
  const profile = (key: string, value: string) =>
    setForm((old) => ({ ...old, profile: { ...old.profile, [key]: value } }));
  const writing = useRef(false);
  async function save(next: Employee) {
    if (writing.current) return;
    if (
      employee.active &&
      !next.active &&
      !confirm(
        'Supprimer cet employé de l’équipe active ? Ses heures et relevés restent dans les archives. Son lien personnel sera désactivé. Vous pourrez le réactiver depuis « Anciens employés ».',
      )
    )
      return;
    writing.current = true;
    setBusy(true);
    setError('');
    onDirty(true);
    try {
      const result = await personnel('profile_save', {
        employeeId: next.id || undefined,
        employee: next,
      });
      onDirty(false);
      onSaved(result.employee);
    } catch (err) {
      setError((err as Error).message);
      onDirty(JSON.stringify(form) !== JSON.stringify(employee));
    } finally {
      writing.current = false;
      setBusy(false);
    }
  }
  return (
    <form
      className="hr-profile"
      onSubmit={(e) => {
        e.preventDefault();
        void save(form);
      }}
    >
      <h2>{employee.id ? 'Fiche du salarié' : 'Nouvel employé'}</h2>
      <p className="hr-muted">
        Seul le prénom est obligatoire. Les données personnelles et notes restent réservées à la
        direction.
      </p>
      <div className="hr-profile-grid">
        <label>
          Prénom
          <input
            required
            maxLength={100}
            value={form.first_name}
            onChange={(e) => setForm({ ...form, first_name: e.target.value })}
          />
        </label>
        <label>
          Nom
          <input
            maxLength={100}
            value={form.last_name}
            onChange={(e) => setForm({ ...form, last_name: e.target.value })}
          />
        </label>
        {fields.map(([key, label, type]) =>
          type === 'date' ? (
            <DateField
              key={key}
              label={label}
              value={form.profile[key] || ''}
              minYear={key === 'birthDate' ? 1900 : 2000}
              onChange={(v) => profile(key, v)}
            />
          ) : (
            <label key={key}>
              {label}
              <input
                type={type}
                maxLength={key === 'address' ? 500 : 150}
                value={form.profile[key] || ''}
                onChange={(e) => profile(key, e.target.value)}
              />
            </label>
          ),
        )}
        <label>
          Type de contrat
          <select
            value={form.profile.contractType || ''}
            onChange={(e) => profile('contractType', e.target.value)}
          >
            {['', 'CDI', 'CDD', 'Apprentissage', 'Stage', 'Autre'].map((v) => (
              <option key={v} value={v}>
                {v || 'Non renseigné'}
              </option>
            ))}
          </select>
        </label>
        <label>
          Heures contractuelles / semaine
          <input
            type="number"
            min={0}
            max={84}
            step="0.01"
            value={form.weekly_hours}
            onChange={(e) => setForm({ ...form, weekly_hours: Number(e.target.value) })}
          />
          <small>0 = non renseigné ; aucune majoration automatique.</small>
        </label>
      </div>
      <label>
        Notes administratives privées
        <textarea
          maxLength={2000}
          value={form.profile.notes || ''}
          onChange={(e) => profile('notes', e.target.value)}
        />
      </label>
      <label className="hr-check">
        <input
          type="checkbox"
          checked={form.active}
          onChange={(e) => setForm({ ...form, active: e.target.checked })}
        />
        Employé actif
      </label>
      {error && (
        <p role="alert" className="hr-error">
          {error}
        </p>
      )}
      <button className="hr-primary" disabled={busy}>
        {busy ? 'Enregistrement…' : 'Enregistrer la fiche'}
      </button>
      {employee.id && employee.active && (
        <section className="hr-archive-employee">
          <h3>Départ du salarié</h3>
          <p>
            Retirez cet employé de l’équipe active tout en conservant ses heures et ses relevés
            comptables. Son accès personnel sera désactivé.
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={() => void save({ ...employee, active: false })}
          >
            Supprimer de l’équipe
          </button>
        </section>
      )}
      {employee.id && !employee.active && (
        <p className="hr-notice">
          Employé retiré de l’équipe active. Ses heures et ses relevés sont conservés. Cochez «
          Employé actif » puis enregistrez pour le réactiver.
        </p>
      )}
    </form>
  );
}
