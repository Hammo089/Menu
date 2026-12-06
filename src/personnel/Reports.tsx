import { useEffect, useRef, useState } from 'react';
import { supabase } from '../lib';
import DateField from './DateField';
import { download, personnel, reporting } from './api';
import { dates, frenchDate, fullName, reportPeriod, type Employee, type Report } from './core';
type Archive = Report & { startDate: string; endDate: string };
const safeName = (s: string) => s.replace(/[\\/:*?"<>|]/g, '-');
async function reportFile(report: Report, format: 'pdf' | 'xlsx') {
  const m = await import('./reports');
  if (format === 'xlsx') return m.excel(report);
  if (report.file_path) {
    const { data, error } = await supabase!.storage
      .from('personnel-documents')
      .download(report.file_path);
    if (!error && data) return data;
  }
  const blob = await m.pdf(report),
    path = report.snapshot.employee.id + '/' + report.id + '.pdf';
  const { error } = await supabase!.storage
    .from('personnel-documents')
    .upload(path, blob, { contentType: 'application/pdf', upsert: false });
  if (error && String(error.statusCode) !== '409')
    throw new Error(
      'Le relevé est archivé, mais son PDF n’a pas pu être sauvegardé. Réessayez depuis les archives.',
    );
  await personnel('report_file', { reportId: report.id, path });
  return blob;
}
export default function Reports({
  employees,
  selected,
  month,
  onBusy,
}: {
  employees: Employee[];
  selected: string;
  month: string;
  onBusy: (b: boolean) => void;
}) {
  const [start, setStart] = useState(month + '-01'),
    [end, setEnd] = useState(dates(month).at(-1)!),
    [ids, setIds] = useState<string[]>([selected]),
    [format, setFormat] = useState<'pdf' | 'xlsx'>('pdf'),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [archives, setArchives] = useState<Archive[]>([]),
    [file, setFile] = useState<File | null>(null);
  const mounted = useRef(true),
    running = useRef(false),
    requests = useRef(new Map<string, string>());
  useEffect(() => {
    mounted.current = true;
    void refresh();
    return () => {
      mounted.current = false;
    };
  }, [selected]);
  async function refresh() {
    try {
      const r = await reporting('list', { employeeId: selected });
      if (mounted.current) setArchives(r.reports);
    } catch (e) {
      if (mounted.current) setError((e as Error).message);
    }
  }
  async function generate() {
    if (running.current) return;
    if (!start || !end || end < start || !ids.length) {
      setError('Choisissez les dates Du / Au et au moins un employé.');
      return;
    }
    running.current = true;
    setBusy(true);
    onBusy(true);
    setError('');
    setNotice('');
    setFile(null);
    try {
      const { zipSync } = await import('fflate'),
        files: Record<string, Uint8Array> = {};
      for (const [i, id] of ids.entries()) {
        setNotice(`Préparation du relevé ${i + 1}/${ids.length}…`);
        const requestKey = id + ':' + start + ':' + end;
        let requestId = requests.current.get(requestKey);
        if (!requestId) {
          requestId = crypto.randomUUID();
          requests.current.set(requestKey, requestId);
        }
        const { report } = await reporting('create', {
          employeeId: id,
          startDate: start,
          endDate: end,
          requestId,
        });
        const blob = await reportFile(report, format);
        const name = `Blanco-${safeName(fullName(report.snapshot.employee))}-${id.slice(0, 8)}-${start}-${end}-v${report.version}.${format}`;
        files[name] = new Uint8Array(await blob.arrayBuffer());
      }
      const names = Object.keys(files),
        blob =
          names.length === 1
            ? new Blob([new Uint8Array(files[names[0]])], {
                type:
                  format === 'pdf'
                    ? 'application/pdf'
                    : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
              })
            : new Blob([new Uint8Array(zipSync(files))], { type: 'application/zip' });
      const result = new File(
        [blob],
        names.length === 1 ? names[0] : `Blanco-releves-${start}-${end}.zip`,
        { type: blob.type },
      );
      if (!mounted.current) return;
      setFile(result);
      download(result, result.name);
      for (const id of ids) requests.current.delete(id + ':' + start + ':' + end);
      setNotice(
        `${ids.length} relevé(s) téléchargé(s), un fichier indépendant par employé${ids.length > 1 ? ' dans une archive ZIP' : ''}. Prêts à transmettre au cabinet comptable Olivier.`,
      );
      await refresh();
    } catch (e) {
      if (mounted.current) {
        setError(
          (e as Error).message +
            ' Les relevés déjà créés restent dans les archives. Vous pouvez réessayer sans doublon.',
        );
        await refresh();
      }
    } finally {
      running.current = false;
      if (mounted.current) {
        setBusy(false);
        onBusy(false);
      }
    }
  }
  async function archived(r: Archive, type: 'pdf' | 'xlsx') {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    onBusy(true);
    setError('');
    try {
      const { report } = await personnel('report_get', { reportId: r.id }),
        p = reportPeriod(report);
      download(
        await reportFile(report, type),
        `Blanco-${safeName(fullName(report.snapshot.employee))}-${p.start}-${p.end}-v${r.version}.${type}`,
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      running.current = false;
      setBusy(false);
      onBusy(false);
    }
  }
  return (
    <section className="hr-card hr-reports">
      <h2>Rapports comptables — période libre</h2>
      <p>
        Seules les heures réellement travaillées et validées sont comptabilisées. Les horaires
        planifiés et les brouillons sont exclus. Les anciennes versions sont conservées.
      </p>
      <div className="hr-profile-grid">
        <DateField
          label="Du"
          value={start}
          required
          disabled={busy}
          onChange={(v) => {
            setStart(v);
            setFile(null);
          }}
        />
        <DateField
          label="Au"
          value={end}
          required
          disabled={busy}
          onChange={(v) => {
            setEnd(v);
            setFile(null);
          }}
        />
      </div>
      <fieldset disabled={busy} className="hr-report-employees">
        <legend>Employés à inclure</legend>
        <div className="hr-actions">
          <button
            type="button"
            onClick={() => {
              setIds(employees.filter((e) => e.active).map((e) => e.id));
              setFile(null);
            }}
          >
            Tous les employés actifs
          </button>
          <button
            type="button"
            onClick={() => {
              setIds([]);
              setFile(null);
            }}
          >
            Désélectionner
          </button>
        </div>
        {employees.map((e) => (
          <label className="hr-check" key={e.id}>
            <input
              type="checkbox"
              checked={ids.includes(e.id)}
              onChange={(v) => {
                setIds((old) =>
                  v.target.checked ? [...old, e.id] : old.filter((id) => id !== e.id),
                );
                setFile(null);
              }}
            />
            {fullName(e)}
            {e.active ? '' : ' — archivé'}
          </label>
        ))}
      </fieldset>
      <label>
        Format des relevés
        <select
          disabled={busy}
          value={format}
          onChange={(e) => {
            setFormat(e.target.value as typeof format);
            setFile(null);
          }}
        >
          <option value="pdf">PDF</option>
          <option value="xlsx">Excel</option>
        </select>
      </label>
      <div className="hr-actions">
        <button
          type="button"
          className="hr-primary"
          disabled={busy || !ids.length}
          onClick={() => void generate()}
        >
          Générer {format === 'pdf' ? 'le PDF' : 'Excel'}
        </button>
        {file && (
          <>
            <button type="button" onClick={() => download(file, file.name)}>
              Télécharger à nouveau
            </button>
            <button
              type="button"
              onClick={async () => {
                if (navigator.share && navigator.canShare?.({ files: [file] })) {
                  try {
                    await navigator.share({
                      files: [file],
                      title: 'Blanco — Relevés pour le cabinet comptable Olivier',
                    });
                  } catch (e) {
                    if ((e as DOMException).name !== 'AbortError')
                      setError(
                        'Partage indisponible. Téléchargez le document et joignez-le à votre message au cabinet comptable.',
                      );
                  }
                } else {
                  download(file, file.name);
                  setNotice(
                    'Document téléchargé. Joignez-le à votre message au cabinet comptable Olivier.',
                  );
                }
              }}
            >
              Partager les documents
            </button>
          </>
        )}
      </div>
      {error && (
        <p role="alert" className="hr-error">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="hr-notice">
          {notice}
        </p>
      )}
      <h3>Archives du salarié sélectionné</h3>
      {!archives.length && <p>Aucun relevé archivé.</p>}
      {archives.map((r) => (
        <div className="hr-list-row" key={r.id}>
          <span>
            Du {frenchDate(r.startDate)} au {frenchDate(r.endDate)} · Version {r.version} ·{' '}
            {new Date(r.generated_at).toLocaleString('fr-FR', { timeZone: 'Europe/Paris' })}
          </span>
          <div className="hr-actions">
            <button type="button" disabled={busy} onClick={() => void archived(r, 'pdf')}>
              PDF archivé
            </button>
            <button type="button" disabled={busy} onClick={() => void archived(r, 'xlsx')}>
              Excel archivé
            </button>
          </div>
        </div>
      ))}
    </section>
  );
}
