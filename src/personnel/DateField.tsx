import { useId, useState } from 'react';
import { frenchDate } from './core';
import './datefield.css';
/** Explicit day/month/year order, independent of the browser's locale. */
export default function DateField({
  label,
  value,
  onChange,
  disabled = false,
  required = false,
  minYear = 2000,
  maxYear = 2099,
}: {
  label: string;
  value: string;
  onChange: (date: string) => void;
  disabled?: boolean;
  required?: boolean;
  minYear?: number;
  maxYear?: number;
}) {
  const id = useId();
  const [partial, setPartial] = useState(['', '', '']);
  const parts = value ? value.split('-') : partial;
  const update = (index: number, part: string) => {
    const next = [...parts];
    next[index] = part;
    const [year, month, day] = next;
    if (year && month && day) {
      const limit = new Date(Date.UTC(+year, +month, 0)).getUTCDate();
      next[2] = String(Math.min(+day, limit)).padStart(2, '0');
      onChange(next.join('-'));
    } else onChange('');
    setPartial(next);
  };
  return (
    <fieldset className="hr-date-field" disabled={disabled} aria-labelledby={id}>
      <legend id={id}>{label}</legend>
      <div className="hr-date-parts">
        {(
          [
            ['Jour', 2, 31],
            ['Mois', 1, 12],
            ['Année', 0, maxYear - minYear + 1],
          ] as const
        ).map(([name, index, count], n) => (
          <span key={name}>
            {n > 0 && <b aria-hidden="true">/</b>}
            <select
              aria-label={`${label} — ${name.toLowerCase()}`}
              required={required}
              value={parts[index]}
              onChange={(e) => update(index, e.target.value)}
            >
              <option value="">{name}</option>
              {Array.from({ length: count }, (_, i) => {
                const v = index === 0 ? String(minYear + i) : String(i + 1).padStart(2, '0');
                return (
                  <option key={v} value={v}>
                    {v}
                  </option>
                );
              })}
            </select>
          </span>
        ))}
      </div>
      <small>{value ? frenchDate(value) : 'JJ/MM/AAAA'}</small>
      {!required && value && (
        <button
          type="button"
          className="hr-text-button"
          onClick={() => {
            setPartial(['', '', '']);
            onChange('');
          }}
        >
          Effacer la date
        </button>
      )}
    </fieldset>
  );
}
