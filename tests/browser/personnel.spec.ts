import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { PDFDocument } from 'pdf-lib';
const owner = '11111111-1111-4111-8111-111111111119';
async function setup() {
  const db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(
    `create role anon;create role authenticated;create schema auth;create schema extensions;create extension pgcrypto with schema extensions;create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);create table storage.objects(id uuid,bucket_id text);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;create table public.menu_admins(user_id uuid primary key);grant usage on schema auth,public to anon,authenticated;grant execute on function auth.uid() to anon,authenticated;insert into public.menu_admins values('${owner}');`,
  );
  await db.exec(
    readFileSync(
      new URL('../../supabase/migrations/20261122202414_personnel.sql', import.meta.url),
      'utf8',
    ),
  );
  await db.exec(
    readFileSync(
      new URL(
        '../../supabase/migrations/20261122204701_personnel_absence_ranges.sql',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  await db.exec(
    readFileSync(
      new URL(
        '../../supabase/migrations/20261123145935_personnel_weekly_planning.sql',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  await db.exec(
    readFileSync(
      new URL(
        '../../supabase/migrations/20261206102845_personnel_periods_reliability.sql',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  let queue = Promise.resolve();
  const files = new Map<string, Buffer>();
  const rpc = (action: string, payload: any, admin = false, weekly: boolean | string = false) => {
    const work = queue.then(async () => {
      await db.exec('reset role');
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [admin ? owner : '']);
      await db.exec('set role ' + (admin ? 'authenticated' : 'anon'));
      return (
        await db.query(
          `select public.${typeof weekly === 'string' ? weekly : weekly ? 'personnel_planning' : 'personnel_api'}($1,$2::jsonb) result`,
          [action, JSON.stringify(payload)],
        )
      ).rows[0].result;
    });
    queue = work.then(
      () => undefined,
      () => undefined,
    );
    return work;
  };
  async function routes(context: BrowserContext, admin = false, expiresAt?: number) {
    if (admin)
      await context.addInitScript(
        ({ owner, expiresAt }) =>
          localStorage.setItem(
            'sb-blanco-test-auth-token',
            JSON.stringify({
              access_token: 'fake-owner-token',
              refresh_token: 'fake-refresh',
              expires_at: expiresAt ?? Math.floor(Date.now() / 1000) + 3600,
              token_type: 'bearer',
              user: {
                id: owner,
                email: 'owner@blanco.test',
                aud: 'authenticated',
                role: 'authenticated',
              },
            }),
          ),
        { owner, expiresAt },
      );
    await context.route('https://blanco-test.supabase.co/**', async (route) => {
      const request = route.request(),
        url = request.url();
      if (url.includes('/rest/v1/rpc/personnel')) {
        const body = request.postDataJSON();
        try {
          const result = await rpc(
            body.action,
            body.payload,
            request.headers().authorization === 'Bearer fake-owner-token',
            url.split('/').at(-1)!,
          );
          await route.fulfill({ json: result });
        } catch (e) {
          await route.fulfill({
            status: 400,
            json: { code: 'P0001', message: (e as Error).message },
          });
        }
        return;
      }
      if (url.includes('/storage/v1/object/')) {
        const key = decodeURIComponent(url.split('/personnel-documents/')[1] || '');
        if (request.method() === 'POST') {
          files.set(key, request.postDataBuffer()!);
          await route.fulfill({ json: { Key: 'personnel-documents/' + key } });
        } else if (files.has(key))
          await route.fulfill({ contentType: 'application/pdf', body: files.get(key) });
        else
          await route.fulfill({ status: 404, json: { message: 'Not found', statusCode: '404' } });
        return;
      }
      await route.fulfill({ json: { user: { id: owner } } });
    });
  }
  return { db, rpc, routes, files };
}
async function setDate(page: Page, label: string, date: string) {
  const [year, month, day] = date.split('-');
  await page.getByLabel(label + ' — année', { exact: true }).selectOption(year);
  await page.getByLabel(label + ' — mois', { exact: true }).selectOption(month);
  await page.getByLabel(label + ' — jour', { exact: true }).selectOption(day);
}
async function month(page: Page) {
  await page.getByLabel('Mois', { exact: true }).selectOption('01');
  await expect(page.locator('.hr-day-editor')).toBeVisible();
  await expect(page.getByText('Chargement du dossier…', { exact: true })).toHaveCount(0);
}
test('real employee proposal -> owner approval -> archived PDF/Excel, with private profiles and touch-friendly clocks', async ({
  browser,
}) => {
  test.setTimeout(120000);
  const h = await setup();
  const admin = await browser.newContext();
  const staff = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await h.routes(admin, true);
  await h.routes(staff);
  const p = await admin.newPage();
  const q = await staff.newPage();
  try {
    await p.goto('http://127.0.0.1:5180/admin/personnel');
    await expect(p.getByRole('button', { name: /Joudy/ })).toBeVisible();
    await month(p);
    await p.getByRole('button', { name: 'Informations', exact: true }).click();
    await p.getByLabel('Téléphone alternatif').fill('0611223344');
    await p.getByLabel('Adresse complète').fill('10 rue de Grenoble');
    await p.getByLabel('Heures contractuelles / semaine').fill('35');
    await p.getByRole('button', { name: 'Enregistrer la fiche' }).click();
    await expect(p.getByText('Fiche enregistrée.')).toBeVisible();
    await p.getByRole('button', { name: 'Accès salarié', exact: true }).click();
    await p.getByLabel('Nouveau PIN de six chiffres').fill('482951');
    p.once('dialog', (dialog) => dialog.accept());
    await p.getByRole('button', { name: 'Créer / remplacer le lien personnel' }).click();
    const field = p.getByLabel('Lien à transmettre');
    await expect(field).toBeVisible();
    const link = await field.inputValue();
    await q.goto(link.replace('http://127.0.0.1:5180', 'http://127.0.0.1:5180'));
    await q.getByLabel('Votre PIN personnel').fill('482951');
    await q.getByRole('button', { name: 'Se connecter', exact: true }).click();
    await expect(q.getByRole('heading', { name: 'Bonjour Joudy.' })).toBeVisible();
    await month(q);
    await q.getByRole('button', { name: 'vendredi 02/01/2026', exact: true }).click();
    await q.getByLabel('Arrivée — heure', { exact: true }).selectOption('11');
    await q.getByLabel('Arrivée — minute', { exact: true }).selectOption('15');
    await q.getByLabel('Départ — heure', { exact: true }).selectOption('19');
    await q.getByLabel('Départ — minute', { exact: true }).selectOption('15');
    await q.getByLabel('Avec une pause', { exact: true }).check();
    await q.getByLabel('Début pause — heure', { exact: true }).selectOption('14');
    await q.getByLabel('Fin pause — heure', { exact: true }).selectOption('15');
    await expect(q.locator('.hr-duration strong')).toHaveText('7 h 00');
    await q.getByRole('button', { name: 'Envoyer pour validation' }).click();
    await expect(q.getByText('Envoyé à la direction.', { exact: true })).toBeVisible();
    expect(await q.locator('.hr-app').evaluate((el) => el.scrollWidth <= innerWidth)).toBe(true);
    await q.screenshot({ path: 'test-results/personnel-salarie-mobile.png', fullPage: true });
    await p.getByRole('button', { name: 'Heures travaillées', exact: true }).click();
    await p.getByRole('button', { name: 'Actualiser les horaires' }).click();
    await p.getByRole('button', { name: 'vendredi 02/01/2026', exact: true }).click();
    await expect(p.getByText('Demande en attente', { exact: true })).toBeVisible();
    await p.getByRole('button', { name: 'Approuver la demande reçue' }).click();
    await expect(p.getByText('Demande validée.', { exact: true })).toBeVisible();
    await q.getByRole('button', { name: 'Actualiser les horaires' }).click();
    await expect(q.locator('.hr-stats strong').first()).toHaveText('7 h 00');
    expect(await q.getByText('10 rue de Grenoble').count()).toBe(0);
    await p.getByRole('button', { name: 'Rapports', exact: true }).click();
    const [download] = await Promise.all([
      p.waitForEvent('download'),
      p.getByRole('button', { name: 'Générer le PDF' }).click(),
    ]);
    await download.saveAs('/tmp/blanco-personnel-preview.pdf');
    const path = await download.path();
    const pdf = await PDFDocument.load(readFileSync(path!));
    expect(pdf.getPageCount()).toBeGreaterThan(0);
    expect(h.files.size).toBe(1);
    await expect(p.getByText(/Version 1 ·/)).toBeVisible();
    await p.getByLabel('Format des relevés').selectOption('xlsx');
    const [excel] = await Promise.all([
      p.waitForEvent('download'),
      p.getByRole('button', { name: 'Générer Excel', exact: true }).click(),
    ]);
    expect(
      readFileSync((await excel.path())!)
        .slice(0, 2)
        .toString(),
    ).toBe('PK');
    await expect(p.getByText(/Version 2 ·/)).toBeVisible();
    await p.getByRole('button', { name: 'Ajouter un employé' }).click();
    await p.getByLabel('Prénom', { exact: true }).fill('Test Employé');
    await p.getByRole('button', { name: 'Enregistrer la fiche' }).click();
    await expect(p.getByRole('button', { name: /Test Employé/ })).toBeVisible();
  } finally {
    await admin.close();
    await staff.close();
    await h.db.close();
  }
});

test('switching a personal link in the same tab requires the new PIN and removes the previous employee', async ({
  browser,
}) => {
  const h = await setup(),
    context = await browser.newContext();
  await h.routes(context);
  const p = await context.newPage();
  try {
    const d: any = await h.rpc('dashboard', { month: '2026-01' }, true);
    const a: any = await h.rpc(
        'access_reset',
        { employeeId: d.employees[0].id, pin: '482951' },
        true,
      ),
      b: any = await h.rpc('access_reset', { employeeId: d.employees[1].id, pin: '739284' }, true);
    await p.goto('http://127.0.0.1:5180/equipe#invitation=' + a.link);
    await p.getByLabel('Votre PIN personnel').fill('482951');
    await p.getByRole('button', { name: 'Se connecter', exact: true }).click();
    await expect(p.getByRole('heading', { name: 'Bonjour Joudy.' })).toBeVisible();
    await p.goto('http://127.0.0.1:5180/equipe#invitation=' + b.link);
    await expect(p.getByLabel('Votre PIN personnel')).toBeVisible();
    await expect(p.getByRole('heading', { name: 'Bonjour Joudy.' })).toHaveCount(0);
    await p.getByLabel('Votre PIN personnel').fill('739284');
    await p.getByRole('button', { name: 'Se connecter', exact: true }).click();
    await expect(p.getByRole('heading', { name: 'Bonjour Ophélie.' })).toBeVisible();
  } finally {
    await context.close();
    await h.db.close();
  }
});
test('a slow private month response cannot repopulate the page after owner logout', async ({
  browser,
}) => {
  const h = await setup(),
    context = await browser.newContext();
  await h.routes(context, true);
  const p = await context.newPage();
  let release: () => void = () => {},
    held = false;
  try {
    await p.goto('http://127.0.0.1:5180/admin/personnel');
    await expect(p.locator('.hr-day-editor')).toBeVisible();
    let hold = false;
    await p.route('**/rest/v1/rpc/personnel_api', async (route) => {
      const { action, payload } = route.request().postDataJSON();
      if (hold && action === 'month') {
        const result = await h.rpc(action, payload, true);
        held = true;
        await new Promise<void>((resolve) => {
          release = resolve;
        });
        await route.fulfill({ json: result });
      } else await route.fallback();
    });
    hold = true;
    await p.getByRole('button', { name: 'Actualiser les horaires' }).click();
    await expect.poll(() => held).toBe(true);
    await p.getByRole('button', { name: 'Déconnexion', exact: true }).click();
    await expect(p.getByLabel('E-mail administrateur')).toBeVisible();
    release();
    await p.waitForTimeout(200);
    await expect(p.locator('.hr-employees')).toHaveCount(0);
    await expect(p.locator('.hr-day-editor')).toHaveCount(0);
  } finally {
    release();
    await context.close();
    await h.db.close();
  }
});

test('manager saves a weekly plan, exports PDF/Excel and opens WhatsApp without approving actual hours', async ({
  browser,
}) => {
  test.setTimeout(120000);
  const h = await setup(),
    context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await h.routes(context, true);
  const p = await context.newPage();
  try {
    await p.goto('http://127.0.0.1:5180/admin/personnel');
    await expect(p.locator('.hr-day-editor')).toBeVisible();
    await p.getByRole('button', { name: 'Planning', exact: true }).click();
    await setDate(p, 'Semaine du lundi', '2026-11-23');
    await expect(p.getByLabel('Statut — 23/11/2026')).toBeEnabled();
    await p.getByLabel('Statut — 23/11/2026').selectOption('work');
    await p.getByLabel('Arrivée 23/11/2026 — heure', { exact: true }).selectOption('10');
    await p.getByLabel('Départ 23/11/2026 — heure', { exact: true }).selectOption('18');
    await p.getByLabel('Statut — 24/11/2026').selectOption('rest');
    await p.getByLabel('Consigne pour la période').fill('Préparer les boissons.');
    await expect(p.getByText(/Planning enregistré automatiquement/)).toBeVisible();
    const [pdf] = await Promise.all([
      p.waitForEvent('download'),
      p.getByRole('button', { name: 'Télécharger PDF', exact: true }).click(),
    ]);
    expect(
      (await PDFDocument.load(readFileSync((await pdf.path())!))).getPageCount(),
    ).toBeGreaterThan(0);
    await p.getByLabel('Format du programme').selectOption('xlsx');
    const [xls] = await Promise.all([
      p.waitForEvent('download'),
      p.getByRole('button', { name: 'Télécharger Excel', exact: true }).click(),
    ]);
    expect(
      readFileSync((await xls.path())!)
        .slice(0, 2)
        .toString(),
    ).toBe('PK');
    const link = await p
      .getByRole('link', { name: 'Ouvrir directement la conversation WhatsApp' })
      .getAttribute('href');
    expect(link).toMatch(/^https:\/\/wa\.me\//);
    expect(decodeURIComponent(link!)).toContain('Planning prévisionnel');
    expect(decodeURIComponent(link!)).not.toContain('invitation=');
    await context.route('https://wa.me/**', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<p>WhatsApp compose preview</p>' }),
    );
    await p.evaluate(() =>
      Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => false }),
    );
    const [attachment, conversation] = await Promise.all([
      p.waitForEvent('download'),
      context.waitForEvent('page'),
      p.getByRole('button', { name: 'Partager sur WhatsApp', exact: true }).click(),
    ]);
    expect(attachment.suggestedFilename()).toMatch(/\.xlsx$/);
    await conversation.waitForURL('https://wa.me/**');
    await conversation.close();
    await p.evaluate(() => {
      Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
      Object.defineProperty(navigator, 'share', {
        configurable: true,
        value: async (data: any) => {
          (window as any).__sharedPlanning = data.files[0].name;
        },
      });
    });
    await p.getByRole('button', { name: 'Partager sur WhatsApp', exact: true }).click();
    expect(await p.evaluate(() => (window as any).__sharedPlanning)).toMatch(/\.xlsx$/);
    await p.reload();
    await expect(p.locator('.hr-day-editor')).toBeVisible();
    await p.getByRole('button', { name: 'Planning', exact: true }).click();
    await setDate(p, 'Semaine du lundi', '2026-11-23');
    await expect(p.getByLabel('Statut — 23/11/2026')).toHaveValue('work');
    expect((await h.rpc('export_backup', {}, true)).days.length).toBe(0);
    await p.screenshot({ path: 'test-results/planning-mobile.png', fullPage: true });
  } finally {
    await context.close();
    await h.db.close();
  }
});

test('custom accountant periods download independent French files for multiple employees', async ({
  browser,
}) => {
  test.setTimeout(120000);
  const h = await setup(),
    context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await h.routes(context, true);
  const p = await context.newPage();
  try {
    const dash: any = await h.rpc('dashboard', { month: '2026-11' }, true),
      [a, b] = dash.employees;
    const hours = {
      kind: 'work',
      arrival: '22:00',
      departure: '06:00',
      breakStart: '23:30',
      breakEnd: '00:30',
      overnight: true,
      note: 'Poste de nuit',
    };
    await h.rpc(
      'day_save',
      { employeeId: a.id, date: '2026-11-30', version: 0, mode: 'approve', hours },
      true,
    );
    await h.rpc(
      'day_save',
      {
        employeeId: b.id,
        date: '2026-12-01',
        version: 0,
        mode: 'approve',
        hours: {
          ...hours,
          arrival: '09:00',
          departure: '17:00',
          breakStart: '12:00',
          breakEnd: '13:00',
          overnight: false,
        },
      },
      true,
    );
    await p.goto('http://127.0.0.1:5180/admin/personnel');
    await expect(p.locator('.hr-day-editor')).toBeVisible();
    await p.getByRole('button', { name: 'Rapports', exact: true }).click();
    await setDate(p, 'Du', '2026-12-01');
    await setDate(p, 'Au', '2026-12-02');
    await p.getByRole('button', { name: 'Tous les employés actifs' }).click();
    const [download] = await Promise.all([
      p.waitForEvent('download'),
      p.getByRole('button', { name: 'Générer le PDF', exact: true }).click(),
    ]);
    const { unzipSync } = await import('fflate'),
      files = unzipSync(readFileSync((await download.path())!));
    expect(Object.keys(files)).toHaveLength(2);
    for (const bytes of Object.values(files))
      expect((await PDFDocument.load(bytes)).getPageCount()).toBeGreaterThan(0);
    await expect(p.getByText(/2 relevé\(s\) téléchargé/)).toBeVisible();
    const reports = (await h.rpc('export_backup', {}, true)).reports;
    expect(
      reports.every(
        (r: any) => r.snapshot.startDate === '2026-12-01' && r.snapshot.endDate === '2026-12-02',
      ),
    ).toBe(true);
    await p.getByLabel('Format des relevés').selectOption('xlsx');
    const [excel] = await Promise.all([
      p.waitForEvent('download'),
      p.getByRole('button', { name: 'Générer Excel', exact: true }).click(),
    ]);
    const sheets = unzipSync(readFileSync((await excel.path())!));
    for (const bytes of Object.values(sheets)) {
      const xml = Buffer.from(unzipSync(bytes)['xl/worksheets/sheet1.xml']).toString();
      expect(xml).toContain('01/12/2026');
      expect(xml).toContain('02/12/2026');
      expect(xml).not.toContain('2026-12-01');
    }
    expect(await p.locator('.hr-app').evaluate((e) => e.scrollWidth <= innerWidth)).toBe(true);
    await p.screenshot({
      path: 'test-results/personnel-period-reports-mobile.png',
      fullPage: true,
    });
  } finally {
    await context.close();
    await h.db.close();
  }
});

test('editing hours stays responsive during a slow save, navigation flushes drafts, and failed saves recover after reload', async ({
  browser,
}) => {
  test.setTimeout(120000);
  const h = await setup(),
    context = await browser.newContext();
  await h.routes(context, true);
  const p = await context.newPage();
  let fail = false,
    hold = false,
    started = false,
    release = () => {};
  try {
    await p.route('**/rest/v1/rpc/personnel_api', async (route) => {
      const { action, payload } = route.request().postDataJSON();
      if (action === 'day_save' && payload.mode === 'draft') {
        if (fail) {
          await route.abort('failed');
          return;
        }
        if (hold) {
          started = true;
          await new Promise<void>((resolve) => {
            release = resolve;
          });
        }
      }
      await route.fallback();
    });
    await p.goto('http://127.0.0.1:5180/admin/personnel');
    await expect(p.locator('.hr-day-editor')).toBeVisible();
    await month(p);
    await p.getByRole('button', { name: 'vendredi 02/01/2026', exact: true }).click();
    hold = true;
    await p.getByLabel('Arrivée — heure', { exact: true }).selectOption('09');
    await expect.poll(() => started).toBe(true);
    await expect(p.getByLabel('Départ — heure', { exact: true })).toBeEnabled();
    await p.getByLabel('Départ — heure', { exact: true }).selectOption('17');
    release();
    hold = false;
    await p.getByRole('button', { name: 'samedi 03/01/2026', exact: true }).click();
    await expect(p.locator('.hr-editor-heading h2')).toHaveText('samedi 03/01/2026');
    await p.getByRole('button', { name: 'vendredi 02/01/2026', exact: true }).click();
    await expect(p.getByLabel('Départ — heure', { exact: true })).toHaveValue('17');
    await expect(p.locator('.hr-stats strong').first()).toHaveText('0 h 00');
    fail = true;
    await p
      .getByLabel('Remarque', { exact: true })
      .fill('Brouillon préservé après une panne réseau');
    await expect(p.getByText(/Échec de la sauvegarde/)).toBeVisible();
    p.on('dialog', (dialog) => dialog.accept());
    await p.reload();
    await expect(p.locator('.hr-day-editor')).toBeVisible();
    await month(p);
    await p.getByRole('button', { name: 'vendredi 02/01/2026', exact: true }).click();
    await expect(p.getByLabel('Remarque', { exact: true })).toHaveValue(
      'Brouillon préservé après une panne réseau',
    );
    fail = false;
    await p.getByRole('button', { name: 'Enregistrer le brouillon', exact: true }).click();
    await expect(
      p.getByText('Brouillon enregistré automatiquement.', { exact: true }),
    ).toBeVisible();
  } finally {
    release();
    await context.close();
    await h.db.close();
  }
});

test('monthly future planning copies a week and never counts planned work until explicit owner confirmation', async ({
  browser,
}) => {
  test.setTimeout(120000);
  const h = await setup(),
    context = await browser.newContext();
  await h.routes(context, true);
  const p = await context.newPage();
  try {
    const dash: any = await h.rpc('dashboard', { month: '2026-11' }, true),
      eid = dash.employees[0].id;
    await h.rpc(
      'save',
      {
        employeeId: eid,
        week: '2026-11-23',
        version: 0,
        note: 'Service prévu',
        days: Array.from({ length: 7 }, (_, i) => ({
          date: 'ignored',
          hours:
            i === 0
              ? {
                  kind: 'work',
                  arrival: '09:00',
                  departure: '17:00',
                  breakStart: '12:00',
                  breakEnd: '12:30',
                  overnight: false,
                  note: '',
                }
              : null,
        })),
      },
      true,
      true,
    );
    await p.goto('http://127.0.0.1:5180/admin/personnel');
    await expect(p.locator('.hr-day-editor')).toBeVisible();
    await p.getByRole('button', { name: 'Planning', exact: true }).click();
    await p.getByLabel('Vue du planning').selectOption('month');
    await p.getByLabel('Mois', { exact: true }).selectOption('01');
    await p.getByLabel('Année', { exact: true }).selectOption('2027');
    await expect(p.getByLabel('Statut — 04/01/2027')).toBeVisible();
    await p.getByText('Copier une semaine enregistrée', { exact: true }).click();
    await setDate(p, 'Semaine à copier', '2026-11-23');
    let releaseCopy = () => {},
      copyStarted = false;
    await p.route('**/rest/v1/rpc/personnel_planning', async (route) => {
      copyStarted = true;
      await new Promise<void>((resolve) => {
        releaseCopy = resolve;
      });
      await route.fallback();
    });
    await p.getByRole('button', { name: 'Copier dans la période affichée' }).click();
    await expect(p.getByLabel('Vue du planning')).toBeDisabled();
    await expect(p.getByLabel('Mois', { exact: true })).toBeDisabled();
    await expect.poll(() => copyStarted).toBe(true);
    releaseCopy();
    await expect(p.getByText(/Planning enregistré automatiquement/)).toBeVisible();
    const backup: any = await h.rpc('export_backup', {}, true);
    expect(backup.days).toHaveLength(0);
    const planned = (
      await h.rpc(
        'get',
        { employeeId: eid, startDate: '2027-01-01', endDate: '2027-01-31' },
        true,
        'personnel_planning_period',
      )
    ).plans;
    expect(
      planned
        .flatMap((w: any) => w.days)
        .filter((d: any) => d.date.startsWith('2027-01') && d.hours?.kind === 'work'),
    ).toHaveLength(4);
    await p.getByLabel('Format du programme').selectOption('xlsx');
    const [excel] = await Promise.all([
      p.waitForEvent('download'),
      p.getByRole('button', { name: 'Télécharger Excel', exact: true }).click(),
    ]);
    const { unzipSync } = await import('fflate');
    const xml = Buffer.from(
      unzipSync(readFileSync((await excel.path())!))['xl/worksheets/sheet1.xml'],
    ).toString();
    expect(xml).toContain('04/01/2027');
    await p.getByRole('button', { name: 'Heures travaillées', exact: true }).click();
    await p.getByLabel('Mois', { exact: true }).selectOption('11');
    await p.getByRole('button', { name: 'lundi 23/11/2026', exact: true }).click();
    await expect(
      p.getByText('Horaires planifiés — non comptabilisés', { exact: true }),
    ).toBeVisible();
    await p
      .getByRole('button', {
        name: 'Reprendre le prévu pour vérifier les heures réelles',
        exact: true,
      })
      .click();
    await expect(p.locator('.hr-duration strong')).toHaveText('7 h 30');
    await p.getByRole('button', { name: 'Enregistrer les heures', exact: true }).click();
    await expect(p.getByText('Horaires validés.', { exact: true })).toBeVisible();
    await expect(p.locator('.hr-stats strong').first()).toHaveText('7 h 30');
  } finally {
    await context.close();
    await h.db.close();
  }
});

test('hours open without Array.at and locale-dependent formatting, with several employees and existing hours', async ({
  browser,
}) => {
  test.setTimeout(120000);
  const h = await setup(),
    context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await h.routes(context, true);
  const p = await context.newPage(),
    errors: string[] = [];
  p.on('pageerror', (e) => errors.push(e.message));
  try {
    const d: any = await h.rpc('dashboard', { month: '2026-12' }, true);
    for (const employee of d.employees)
      await h.rpc(
        'day_save',
        {
          employeeId: employee.id,
          date: '2026-12-01',
          version: 0,
          mode: 'approve',
          hours: {
            kind: 'work',
            arrival: '09:00',
            departure: '17:00',
            breakStart: '12:00',
            breakEnd: '13:00',
            overnight: false,
            note: '',
          },
        },
        true,
      );
    await context.addInitScript(() => {
      Object.defineProperty(Array.prototype, 'at', { value: undefined, configurable: true });
      const Native = Intl.DateTimeFormat;
      Intl.DateTimeFormat = new Proxy(Native, {
        construct(Target, args) {
          const actual = Reflect.construct(Target, args);
          return new Proxy(actual, {
            get(target, key) {
              const value = Reflect.get(target, key, target);
              if (key === 'format') return (date: Date) => value(date).replaceAll(' ', '\u00a0');
              return typeof value === 'function' ? value.bind(target) : value;
            },
          });
        },
      });
    });
    const started = Date.now();
    await p.goto('http://127.0.0.1:5180/admin/personnel');
    await expect(p.locator('.hr-day-editor')).toBeVisible();
    expect(Date.now() - started).toBeLessThan(8000);
    await expect(p.locator('.hr-stats strong').first()).toHaveText('7 h 00');
    for (const employee of d.employees) {
      await p.getByRole('button', { name: new RegExp(employee.first_name) }).click();
      await expect(p.locator('.hr-day-editor')).toBeVisible();
      await p.getByRole('button', { name: 'mardi 01/12/2026', exact: true }).click();
      await expect(p.locator('.hr-duration strong')).toHaveText('7 h 00');
    }
    expect(errors).toEqual([]);
    await p.screenshot({ path: 'test-results/personnel-compatible-mobile.png', fullPage: true });
  } finally {
    await context.close();
    await h.db.close();
  }
});

test('future planning stays independent of actual drafts, pending requests and archived accountant reports', async ({
  browser,
}) => {
  test.setTimeout(120000);
  const h = await setup(),
    context = await browser.newContext();
  await h.routes(context, true);
  const p = await context.newPage();
  const errors: string[] = [];
  p.on('pageerror', (e) => errors.push(e.message));
  try {
    const d: any = await h.rpc('dashboard', { month: '2026-12' }, true),
      [a, b] = d.employees;
    const hours = {
      kind: 'work',
      arrival: '09:00',
      departure: '17:00',
      breakStart: '12:00',
      breakEnd: '13:00',
      overnight: false,
      note: '',
    };
    await h.rpc(
      'day_save',
      { employeeId: a.id, date: '2026-11-02', version: 0, mode: 'approve', hours },
      true,
    );
    const archive: any = await h.rpc(
      'create',
      { employeeId: a.id, startDate: '2026-11-01', endDate: '2026-11-30', requestId: randomUUID() },
      true,
      'personnel_reporting',
    );
    await h.rpc(
      'day_save',
      { employeeId: a.id, date: '2026-12-01', version: 0, mode: 'submit', hours },
      true,
    );
    const before: any = await h.rpc('export_backup', {}, true);
    await p.goto('http://127.0.0.1:5180/admin/personnel');
    await expect(p.locator('.hr-day-editor')).toBeVisible();
    await p.getByLabel('Remarque', { exact: true }).fill('Brouillon de saisie réelle à conserver');
    // No dependency on saving or approving this actual-hours draft.
    await p.route('**/rest/v1/rpc/personnel_api', async (route) => {
      if (route.request().postDataJSON().action === 'day_save') {
        await route.abort('failed');
        return;
      }
      await route.fallback();
    });
    await p.getByRole('button', { name: 'Planning à l’avance', exact: true }).click();
    await expect(p.getByLabel('Vue du planning')).toBeVisible();
    await setDate(p, 'Semaine du lundi', '2026-12-14');
    await p.getByLabel('Statut — 14/12/2026').selectOption('work');
    await p.getByLabel('Arrivée 14/12/2026 — heure', { exact: true }).selectOption('10');
    await expect(p.getByText(/Planning enregistré automatiquement/)).toBeVisible();
    await p.getByRole('button', { name: 'Semaine suivante →', exact: true }).click();
    await expect(p.getByLabel('Statut — 21/12/2026')).toBeVisible();
    await setDate(p, 'Semaine du lundi', '2027-03-15');
    await p.getByLabel('Statut — 15/03/2027').selectOption('work');
    await expect(p.getByText(/Planning enregistré automatiquement/)).toBeVisible();
    await p.getByRole('button', { name: new RegExp(b.first_name) }).click();
    await expect(p.getByLabel('Vue du planning')).toBeVisible();
    await setDate(p, 'Semaine du lundi', '2027-02-01');
    await p.getByLabel('Statut — 01/02/2027').selectOption('work');
    await expect(p.getByText(/Planning enregistré automatiquement/)).toBeVisible();
    const after: any = await h.rpc('export_backup', {}, true);
    expect(after.days).toEqual(before.days);
    expect(after.reports).toEqual(before.reports);
    expect(after.reports[0].id).toBe(archive.report.id);
    const plan: any = await h.rpc(
      'get',
      { employeeId: a.id, startDate: '2026-12-14', endDate: '2026-12-20' },
      true,
      'personnel_planning_period',
    );
    expect(plan.plans[0].days[0].hours.arrival).toBe('10:00');
    expect(
      await p.evaluate(() =>
        Object.keys(sessionStorage)
          .filter((k) => k.includes(':day:'))
          .some((k) =>
            (sessionStorage.getItem(k) || '').includes('Brouillon de saisie réelle à conserver'),
          ),
      ),
    ).toBe(true);
    expect(errors).toEqual([]);
  } finally {
    await context.close();
    await h.db.close();
  }
});

test('incomplete planning drafts can be parked while another future week is prepared', async ({
  browser,
}) => {
  test.setTimeout(120000);
  const h = await setup(),
    context = await browser.newContext();
  await h.routes(context, true);
  const p = await context.newPage();
  try {
    await p.goto('http://127.0.0.1:5180/admin/personnel?view=planning');
    await expect(p.getByLabel('Vue du planning')).toBeVisible();
    await setDate(p, 'Semaine du lundi', '2026-12-14');
    await p.getByLabel('Statut — 14/12/2026').selectOption('work');
    await p.getByLabel('Arrivée 14/12/2026 — heure', { exact: true }).selectOption('');
    await p.getByRole('button', { name: 'Semaine suivante →', exact: true }).click();
    await p.getByLabel('Statut — 21/12/2026').selectOption('work');
    await expect(p.getByText(/Planning enregistré automatiquement/)).toBeVisible();
    await p.getByRole('button', { name: '← Semaine précédente', exact: true }).click();
    await expect(p.getByLabel('Arrivée 14/12/2026 — heure', { exact: true })).toHaveValue('');
    await p.getByLabel('Arrivée 14/12/2026 — heure', { exact: true }).selectOption('09');
    await expect(p.getByText(/Planning enregistré automatiquement/)).toBeVisible();
    expect((await h.rpc('export_backup', {}, true)).days).toHaveLength(0);
  } finally {
    await context.close();
    await h.db.close();
  }
});

test('the hours calendar renders while a separate planning read is still pending', async ({
  browser,
}) => {
  const h = await setup(),
    context = await browser.newContext();
  await h.routes(context, true);
  const p = await context.newPage();
  let release = () => {},
    held = false;
  try {
    await p.route('**/rest/v1/rpc/personnel_planning_period', async (route) => {
      held = true;
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      await route.fallback();
    });
    await p.goto('http://127.0.0.1:5180/admin/personnel');
    await expect.poll(() => held).toBe(true);
    await expect(p.locator('.hr-day-editor')).toBeVisible();
    await expect(p.getByText('Chargement du dossier…', { exact: true })).toHaveCount(0);
    release();
  } finally {
    release();
    await context.close();
    await h.db.close();
  }
});

test('malformed cached drafts cannot crash hours, absences or future planning and are not erased', async ({
  browser,
}) => {
  const h = await setup(),
    context = await browser.newContext();
  await h.routes(context, true);
  const p = await context.newPage();
  const errors: string[] = [];
  p.on('pageerror', (e) => errors.push(e.message));
  try {
    const d: any = await h.rpc('dashboard', { month: '2026-12' }, true),
      id = d.employees[0].id;
    await p.clock.setFixedTime(new Date('2026-12-08T10:00Z'));
    await context.addInitScript(
      ({ id, owner }) => {
        for (const [section, suffix, value] of [
          ['day', '2026-12-08', { hours: { kind: 'work', arrival: {} }, withPause: false }],
          ['absence', '2026-12-08', { start: {}, end: '2026-12-08', kind: 'rest', note: '' }],
          ['planning', '2026-12-14:2026-12-20', {}],
        ] as const)
          sessionStorage.setItem(
            `blanco-hr-draft:${owner}:${section}:${id}:${suffix}`,
            JSON.stringify({ version: 0, value }),
          );
      },
      { id, owner },
    );
    await p.goto('http://127.0.0.1:5180/admin/personnel');
    await expect(p.locator('.hr-day-editor')).toBeVisible();
    await p.getByRole('button', { name: 'Absence / repos sur une période', exact: true }).click();
    await expect(p.getByLabel('Premier jour — jour', { exact: true })).toBeVisible();
    await p.getByRole('button', { name: 'Planning à l’avance', exact: true }).click();
    await setDate(p, 'Semaine du lundi', '2026-12-14');
    await expect(p.getByLabel('Statut — 14/12/2026')).toHaveValue('unplanned');
    expect(
      await p.evaluate(
        () => Object.keys(sessionStorage).filter((k) => k.startsWith('blanco-hr-draft:')).length,
      ),
    ).toBe(3);
    expect(errors).toEqual([]);
  } finally {
    await context.close();
    await h.db.close();
  }
});

test('owner saves new and corrected actual hours with no note or typed correction reason', async ({
  browser,
}) => {
  const h = await setup(),
    context = await browser.newContext();
  await h.routes(context, true);
  const p = await context.newPage();
  try {
    await p.goto('http://127.0.0.1:5180/admin/personnel');
    await expect(p.locator('.hr-day-editor')).toBeVisible();
    await month(p);
    await p.getByRole('button', { name: 'vendredi 02/01/2026', exact: true }).click();
    await p.getByLabel('Arrivée — heure', { exact: true }).selectOption('09');
    await p.getByLabel('Départ — heure', { exact: true }).selectOption('17');
    await p.getByRole('button', { name: 'Enregistrer les heures', exact: true }).click();
    await expect(p.getByText('Horaires validés.', { exact: true })).toBeVisible();
    await p.getByLabel('Départ — heure', { exact: true }).selectOption('18');
    await p.getByRole('button', { name: 'Enregistrer les heures', exact: true }).click();
    await expect(p.getByText('Horaires validés.', { exact: true })).toBeVisible();
    const backup: any = await h.rpc('export_backup', {}, true),
      day = backup.days.find((d: any) => d.work_date === '2026-01-02');
    expect(day.approved.minutes).toBe(540);
    expect(day.approved.note).toBe('');
    expect(day.review_note).toBe('Correction des horaires par la direction.');
  } finally {
    await context.close();
    await h.db.close();
  }
});

test('future weekly planning saves without any note and manual Save stays usable after autosave', async ({
  browser,
}) => {
  const h = await setup(),
    context = await browser.newContext();
  await h.routes(context, true);
  const p = await context.newPage();
  try {
    await p.goto('http://127.0.0.1:5180/admin/personnel?view=planning');
    await expect(p.getByLabel('Vue du planning')).toBeVisible();
    await setDate(p, 'Semaine du lundi', '2030-03-04');
    await p.getByLabel('Statut — 04/03/2030').selectOption('work');
    await p.getByLabel('Départ 04/03/2030 — heure', { exact: true }).selectOption('18');
    await p.getByRole('button', { name: 'Enregistrer le planning', exact: true }).click();
    await expect(p.getByText(/Planning enregistré automatiquement/)).toBeVisible();
    await expect(
      p.getByRole('button', { name: 'Enregistrer le planning', exact: true }),
    ).toBeEnabled();
    const before: any = await h.rpc('backup', {}, true, true);
    await p.getByRole('button', { name: 'Enregistrer le planning', exact: true }).click();
    await expect(
      p.getByText('Planning déjà enregistré en ligne. Aucune note n’est nécessaire.', {
        exact: true,
      }),
    ).toBeVisible();
    const after: any = await h.rpc('backup', {}, true, true);
    expect(after.weeklyPlans).toEqual(before.weeklyPlans);
    const actual: any = await h.rpc('export_backup', {}, true);
    expect(actual.days).toHaveLength(0);
    expect(after.weeklyPlans[0].note).toBe('');
    expect(after.weeklyPlans[0].days[0].hours.note).toBe('');
    expect(after.weeklyPlans[0].days[0].hours.minutes).toBe(540);
  } finally {
    await context.close();
    await h.db.close();
  }
});

test('Save on a future calendar day stores a planned shift and preserves the rest of that week', async ({
  browser,
}) => {
  const h = await setup(),
    context = await browser.newContext();
  await h.routes(context, true, Date.parse('2031-01-01T00:00Z') / 1000);
  const p = await context.newPage();
  try {
    await p.clock.setFixedTime(new Date('2030-03-03T10:00Z'));
    const dash: any = await h.rpc('dashboard', { month: '2030-03' }, true),
      eid = dash.employees[0].id;
    const loaded: any = await h.rpc(
      'get',
      { employeeId: eid, startDate: '2030-03-04', endDate: '2030-03-10' },
      true,
      'personnel_planning_period',
    );
    loaded.plans[0].days[1].hours = {
      kind: 'rest',
      arrival: '',
      departure: '',
      breakStart: '',
      breakEnd: '',
      overnight: false,
      note: '',
    };
    await h.rpc(
      'save',
      { employeeId: eid, startDate: '2030-03-04', endDate: '2030-03-10', plans: loaded.plans },
      true,
      'personnel_planning_period',
    );
    await p.goto('http://127.0.0.1:5180/admin/personnel');
    await expect(p.locator('.hr-day-editor')).toBeVisible();
    await p.getByRole('button', { name: 'lundi 04/03/2030', exact: true }).click();
    await expect(p.getByLabel('Vue du planning')).toBeVisible();
    await p.getByRole('button', { name: 'Heures travaillées', exact: true }).click();
    await expect(p.locator('.hr-day-editor')).toBeVisible();
    await p.getByLabel('Arrivée — heure', { exact: true }).selectOption('09');
    await p.getByLabel('Départ — heure', { exact: true }).selectOption('17');
    await expect(p.getByText(/Brouillon prévisionnel conservé sur cet appareil/)).toBeVisible();
    await expect(
      p.getByRole('button', { name: 'Enregistrer les horaires prévus', exact: true }),
    ).toBeEnabled();
    await p.getByRole('button', { name: 'Enregistrer les horaires prévus', exact: true }).click();
    await expect(
      p.getByText(
        'Horaires prévus enregistrés en ligne. Ils ne sont pas comptabilisés comme des heures travaillées.',
        { exact: true },
      ),
    ).toBeVisible();
    const backup: any = await h.rpc('export_backup', {}, true);
    expect(backup.days).toHaveLength(0);
    const planned: any = await h.rpc('backup', {}, true, true);
    expect(planned.weeklyPlans[0].days[0].hours.minutes).toBe(480);
    expect(planned.weeklyPlans[0].days[0].hours.note).toBe('');
    expect(planned.weeklyPlans[0].days[1].hours.kind).toBe('rest');
    const report: any = await h.rpc(
      'create',
      { employeeId: eid, startDate: '2030-03-01', endDate: '2030-03-31', requestId: randomUUID() },
      true,
      'personnel_reporting',
    );
    expect(report.report.snapshot.days).toHaveLength(0);
  } finally {
    await context.close();
    await h.db.close();
  }
});

test('remove departed employees from the active team, revoke access, keep reports and restore from archives', async ({
  browser,
}) => {
  const h = await setup(),
    context = await browser.newContext();
  await h.routes(context, true);
  const p = await context.newPage();
  try {
    const dash: any = await h.rpc('dashboard', { month: '2026-01' }, true),
      [a, b] = dash.employees;
    await h.rpc(
      'day_save',
      {
        employeeId: a.id,
        date: '2026-01-02',
        version: 0,
        mode: 'approve',
        hours: {
          kind: 'work',
          arrival: '09:00',
          departure: '17:00',
          breakStart: '',
          breakEnd: '',
          overnight: false,
          note: '',
        },
      },
      true,
    );
    const report: any = await h.rpc(
      'create',
      { employeeId: a.id, startDate: '2026-01-01', endDate: '2026-01-31', requestId: randomUUID() },
      true,
      'personnel_reporting',
    );
    const access: any = await h.rpc('access_reset', { employeeId: a.id, pin: '482951' }, true),
      staffSession = 'f'.repeat(64);
    await h.rpc('employee_login', { link: access.link, pin: '482951', session: staffSession });
    const before: any = await h.rpc('export_backup', {}, true);
    await p.goto('http://127.0.0.1:5180/admin/personnel');
    await expect(p.locator('.hr-day-editor')).toBeVisible();
    await p.getByRole('button', { name: 'Informations', exact: true }).click();
    p.once('dialog', (d) => d.dismiss());
    await p.getByRole('button', { name: 'Supprimer de l’équipe', exact: true }).click();
    await expect(
      p.getByRole('button', { name: 'Supprimer de l’équipe', exact: true }),
    ).toBeVisible();
    p.once('dialog', (d) => d.accept());
    await p.getByRole('button', { name: 'Supprimer de l’équipe', exact: true }).click();
    await expect(
      p.getByText(
        'Employé supprimé de l’équipe active. Ses heures et ses relevés sont conservés.',
        { exact: true },
      ),
    ).toBeVisible();
    await expect(p.getByRole('button', { name: new RegExp(a.first_name) })).toHaveCount(0);
    await expect(p.getByRole('button', { name: new RegExp(b.first_name) })).toBeVisible();
    await expect(
      h.rpc('employee_month', { session: staffSession, month: '2026-01' }),
    ).rejects.toThrow(/expiré/);
    const after: any = await h.rpc('export_backup', {}, true);
    expect(after.days).toEqual(before.days);
    expect(after.reports).toEqual(before.reports);
    expect(
      (await h.rpc('report_get', { reportId: report.report.id }, true)).report.snapshot.employee.id,
    ).toBe(a.id);
    // Removing the last active employee leaves a usable empty team view.
    await expect(p.locator('.hr-day-editor')).toBeVisible();
    await p.getByRole('button', { name: 'Informations', exact: true }).click();
    p.once('dialog', (d) => d.accept());
    await p.getByRole('button', { name: 'Supprimer de l’équipe', exact: true }).click();
    await expect(p.getByText(/Aucun employé actif/)).toBeVisible();
    await p.getByLabel('Anciens employés', { exact: true }).check();
    await p.getByRole('button', { name: new RegExp(a.first_name) }).click();
    await p.getByRole('button', { name: 'Informations', exact: true }).click();
    await p.getByLabel('Employé actif', { exact: true }).check();
    await p.getByRole('button', { name: 'Enregistrer la fiche', exact: true }).click();
    await expect(p.getByText('Fiche enregistrée.', { exact: true })).toBeVisible();
    const restored: any = await h.rpc('export_backup', {}, true);
    expect(restored.employees.find((e: any) => e.id === a.id).active).toBe(true);
    expect(restored.days).toEqual(before.days);
    expect(restored.reports).toEqual(before.reports);
  } finally {
    await context.close();
    await h.db.close();
  }
});
