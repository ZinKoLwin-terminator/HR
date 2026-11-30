import { APIRequestContext, expect, Page, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import {
  alertDialog,
  blockWebFonts,
  dialog,
  flow,
  listLoaded,
  requireWrites,
  rowMenu,
  rows,
  RUN_ID,
  step,
} from './helpers';
import { SESSION_FILE } from './session';

/**
 * Excel import and export on the real system (UI → API → local database), signed in as Su Myat
 * Noe (EMP002, HR Administrator). The import runs on job grades, the smallest importable record:
 * the test builds its own workbook from the API's template with one good grade and two bad rows,
 * imports the good row only, finds it in the list and in an export, and deletes it again. Codes
 * carry the last five characters of the run id. Seeded records are never imported over.
 *
 * What stays in the database: the import batch and its recorded problems (app.ImportBatch and
 * app.ImportIssue: the import history keeps every batch by design) and app.ActivityLog entries.
 * The imported grade is deleted; a safety net (afterAll) deletes it through the API when a test
 * stopped half-way. The API also keeps a copy of the uploaded file on its disk for 30 minutes.
 *
 * The screens: the import wizard (/data-exchange/import) goes template → upload → columns →
 * review → confirm → result; Import History lists the batches. Export opens a dialog on the list.
 *
 * Scenario ids follow docs/E2E-TEST-SCENARIOS.md section 13 (XLS-..).
 */

requireWrites();
test.describe.configure({ mode: 'serial' });
test.beforeEach(async ({ page }) => blockWebFonts(page));

/** A grade code has at most 6 characters: a letter and the last 5 characters of the run id. */
const TAG = RUN_ID.slice(-5);
const GOOD = { code: `X${TAG}`, name: `RS Grade ${RUN_ID}` };
const BAD_BAND = `Y${TAG}`;
const FILE = `rs-job-grades-${TAG}.xlsx`;
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const GRADES = '/organization/job-grades';
const SEARCH = /^Search (by )?code/;

type ExcelJSModule = typeof import('exceljs');
async function lib(): Promise<ExcelJSModule> {
  const module = await import('exceljs');
  return ((module as { default?: ExcelJSModule }).default ?? module) as ExcelJSModule;
}

// ---- Safety net ----------------------------------------------------------------------------

let leftovers = false;

async function removeLeftovers(api: APIRequestContext): Promise<string[]> {
  const xsrf = (await api.storageState()).cookies.find((c) => c.name === 'XSRF-TOKEN')?.value;
  const headers = { 'X-XSRF-TOKEN': decodeURIComponent(xsrf ?? '') };
  const found = await api.get('/api/job-grades/query', {
    params: { search: TAG, pageIndex: 0, pageSize: 50 },
  });
  const items = (
    (await found.json()) as { items: { id: number; code: string; rowVersion: string }[] }
  ).items;
  const left: string[] = [];
  for (const grade of items.filter((g) => g.code.endsWith(TAG))) {
    const deleted = await api.delete(`/api/job-grades/${grade.id}`, {
      data: { rowVersion: grade.rowVersion },
      headers,
    });
    if (!deleted.ok()) left.push(`job grade ${grade.code}`);
  }
  return left;
}

test.afterAll(async ({ playwright }, testInfo) => {
  if (!leftovers) return;
  const api = await playwright.request.newContext({
    baseURL: testInfo.project.use.baseURL,
    storageState: SESSION_FILE,
  });
  const left = await removeLeftovers(api);
  await api.dispose();
  if (left.length) console.warn(`Excel test records of ${RUN_ID} left behind:`, left);
});

// ---- Helpers -------------------------------------------------------------------------------

/** One worksheet of a downloaded workbook: its name and its rows of cell texts. */
interface Sheet {
  name: string;
  rows: string[][];
}

const unescapeXml = (text: string) =>
  text
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&amp;', '&');

/** The texts of the <t> elements inside a fragment (a shared string or an inline string). */
const texts = (xml: string) =>
  [...xml.matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([^<]*)<\/(?:\w+:)?t>/g)]
    .map((m) => unescapeXml(m[1]))
    .join('');

/** Column number (0-based) of a cell reference such as "C7". */
const columnOf = (ref: string) =>
  [...ref.replace(/\d+$/, '')].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

/**
 * Reads the sheets of an .xlsx file: names, rows and cell texts, nothing else. The API writes its
 * workbooks with the Open XML SDK (namespace prefixes such as <x:sheet>, absolute part names and a
 * byte order mark), which Excel opens but exceljs cannot read, so the parts are read directly.
 * (jszip comes with exceljs.)
 */
async function readSheets(file: Buffer): Promise<Sheet[]> {
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(file);
  const part = async (name: string) => (await zip.file(name)?.async('string')) ?? '';
  const shared = [
    ...(await part('xl/sharedStrings.xml')).matchAll(/<(?:\w+:)?si>([\s\S]*?)<\/(?:\w+:)?si>/g),
  ].map((m) => texts(m[1]));
  const targets = new Map(
    [...(await part('xl/_rels/workbook.xml.rels')).matchAll(/<(?:\w+:)?Relationship\s[^>]*>/g)].map(
      (m) => [/Id="([^"]+)"/.exec(m[0])![1], /Target="([^"]+)"/.exec(m[0])![1]] as const,
    ),
  );
  const sheets: Sheet[] = [];
  for (const m of (await part('xl/workbook.xml')).matchAll(/<(?:\w+:)?sheet\s[^>]*>/g)) {
    const name = unescapeXml(/name="([^"]*)"/.exec(m[0])![1]);
    const target = targets.get(/r:id="([^"]+)"/.exec(m[0])![1])!;
    const path = target.startsWith('/') ? target.slice(1) : `xl/${target}`;
    const rows: string[][] = [];
    for (const row of (await part(path)).matchAll(/<(?:\w+:)?row[\s>][\s\S]*?<\/(?:\w+:)?row>/g)) {
      const cells: string[] = [];
      for (const cell of row[0].matchAll(
        /<(?:\w+:)?c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g,
      )) {
        const ref = /r="([A-Z]+\d+)"/.exec(cell[1])?.[1];
        const type = /t="(\w+)"/.exec(cell[1])?.[1];
        const value = /<(?:\w+:)?v>([^<]*)<\/(?:\w+:)?v>/.exec(cell[2] ?? '')?.[1] ?? '';
        const text =
          type === 's'
            ? shared[Number(value)]
            : type === 'inlineStr'
              ? texts(cell[2] ?? '')
              : unescapeXml(value);
        cells[ref ? columnOf(ref) : cells.length] = text ?? '';
      }
      rows.push(Array.from(cells, (c) => c ?? ''));
    }
    sheets.push({ name, rows });
  }
  return sheets;
}

/** Clicks a button that starts a download and returns the sheets of the downloaded workbook. */
async function downloadWorkbook(page: Page, click: () => Promise<void>) {
  const downloading = page.waitForEvent('download');
  await click();
  const download = await downloading;
  const sheets = await readSheets(await readFile(await download.path()));
  return { sheets, fileName: download.suggestedFilename() };
}

/** The sheet whose first row holds `header` (the data sheet of a template or an export). */
function sheetWith(sheets: Sheet[], header: string): Sheet {
  const sheet = sheets.find((s) => s.rows[0]?.includes(header));
  if (!sheet) throw new Error(`No worksheet has the column "${header}".`);
  return sheet;
}

/** The data rows of a sheet (no header, no empty rows). */
const dataRows = (sheet: Sheet) => sheet.rows.slice(1).filter((r) => r.some((c) => c !== ''));

/** Opens the import wizard for job grades and goes on to the upload step. */
async function openUpload(page: Page) {
  await page.goto('/data-exchange/import?module=job-grades');
  await expect(page.getByText('Choose what to import')).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Continue to upload' }).click();
  await expect(page.getByText('Upload your Excel file')).toBeVisible();
}

const upload = (page: Page, name: string, buffer: Buffer, mimeType = XLSX) =>
  page.locator('input[type=file]').first().setInputFiles({ name, mimeType, buffer });

/** Searches the job grade list for one code and returns its row. */
async function gradeRow(page: Page, code: string) {
  await page.getByRole('searchbox', { name: SEARCH }).fill(code);
  await expect(rows(page)).toHaveCount(1, { timeout: 15_000 });
  await expect(rows(page).first()).toContainText(code);
  return rows(page).first();
}

// ---- Tests ---------------------------------------------------------------------------------

test(
  'XLS-RS-01: job grades are imported from Excel (good rows only), listed, exported and removed',
  flow(
    'XLS-RS-01',
    'HR fills in many records at once from Excel. The import starts from the template of the ' +
      'module, so the columns match. Before anything is saved the file is checked row by row: a ' +
      'salary band whose maximum is below its minimum, or a code that appears twice in the file, ' +
      'is reported with its reason and can be downloaded as a report. Because some rows have ' +
      'problems, "all or nothing" is not offered: HR imports the good rows only. The batch is ' +
      'kept in the import history with its problems. The imported grade appears in the list and ' +
      'in an Excel export of that list; as it is not used, HR deletes it afterwards.',
  ),
  async ({ page }) => {
    test.slow();
    let headers: string[] = [];

    // XLS-01, XLS-42
    await step('HR opens Import from the Job grades list and downloads the template', async () => {
      await page.goto(GRADES);
      await listLoaded(page);
      await page.getByRole('link', { name: 'Import' }).click();
      await expect(page).toHaveURL(/\/data-exchange\/import\?module=job-grades/);
      await expect(page.getByText('Existing records are matched by')).toContainText('Grade Code');
      const { sheets, fileName } = await downloadWorkbook(page, () =>
        page.getByRole('button', { name: 'Download template' }).click(),
      );
      expect(fileName).toMatch(/job-grades.*\.xlsx$/);
      headers = sheetWith(sheets, 'Grade Code').rows[0];
      expect(headers).toEqual(
        expect.arrayContaining(['Grade Code', 'Grade Name', 'Minimum Salary', 'Maximum Salary']),
      );
    });

    await step(
      `HR fills in ${GOOD.code}, a band below its minimum and a repeated code`,
      async () => {
        const row = (code: string, name: string, min: number, max: number) => ({
          'Grade Code': code,
          'Grade Name': name,
          Level: 9,
          'Minimum Salary': min,
          'Maximum Salary': max,
          Description: 'Fictional grade of a real-system test run',
          Status: 'Active',
        });
        const book = new (await lib()).Workbook();
        const sheet = book.addWorksheet('Job grades');
        sheet.addRow(headers);
        for (const values of [
          row(GOOD.code, GOOD.name, 100000, 200000),
          row(BAD_BAND, `RS Bad band ${RUN_ID}`, 300000, 200000),
          row(GOOD.code, `RS Repeated ${RUN_ID}`, 100000, 200000),
        ]) {
          sheet.addRow(headers.map((h) => (values as Record<string, unknown>)[h] ?? null));
        }
        await page.getByRole('button', { name: 'Continue to upload' }).click();
        await expect(page.getByText('Upload your Excel file')).toBeVisible();
        await upload(page, FILE, Buffer.from(await book.xlsx.writeBuffer()));
        await expect(page.getByText(FILE).first()).toBeVisible();
      },
    );

    // XLS-18
    await step('The columns match the template and every row is checked', async () => {
      await page.getByRole('button', { name: 'Check file' }).click();
      await expect(page.getByText('All columns match the template')).toBeVisible({
        timeout: 15_000,
      });
      await page.getByRole('button', { name: 'Validate file' }).click();
      const summary = page.getByRole('region', { name: 'Validation summary' });
      await expect(summary.getByText('Total rows').locator('..')).toContainText('3', {
        timeout: 15_000,
      });
      await expect(page.getByText('2 row(s) have problems')).toBeVisible();
    });

    // XLS-06
    await step('The problems can be downloaded as a report, one line each', async () => {
      const report = await downloadWorkbook(page, () =>
        page.getByRole('button', { name: 'Download report' }).first().click(),
      );
      const sheet = report.sheets.find((s) => s.name === 'Validation report')!;
      expect(dataRows(sheet)).toHaveLength(2); // one line per problem
    });

    // XLS-05, XLS-21
    await step('"All or nothing" is not offered; HR imports the good row only', async () => {
      leftovers = true;
      await page.getByRole('button', { name: 'Continue', exact: true }).click();
      await expect(page.getByText('Confirm the import')).toBeVisible();
      await expect(page.getByText('1 record(s) will be added.', { exact: false })).toBeVisible();
      await expect(page.getByRole('radio', { name: /All or nothing/ })).toBeDisabled();
      await expect(page.getByRole('radio', { name: /Import valid rows only/ })).toBeChecked();
      await page.getByRole('button', { name: 'Import now' }).click();
      await expect(page.getByText('Import completed with some rows not imported')).toBeVisible({
        timeout: 30_000,
      });
      const count = (label: string) => page.locator('.counts div').filter({ hasText: label });
      await expect(count('Inserted')).toContainText('1');
      await expect(count('Skipped')).toContainText('2');
    });

    // XLS-13, XLS-46
    await step('The batch is kept in the import history with its two problems', async () => {
      await page.getByRole('link', { name: 'View import history' }).click();
      await expect(page.getByRole('heading', { name: 'Import history', level: 1 })).toBeVisible();
      const batch = rows(page).filter({ hasText: FILE });
      await expect(batch).toHaveCount(1, { timeout: 15_000 });
      await expect(batch).toContainText('Job grades');
      await expect(batch).toContainText('Completed with errors');
      await batch.click();
      await expect(dialog(page).getByRole('heading', { name: 'Import details' })).toBeVisible();
      await expect(dialog(page)).toContainText('Recorded problems (2)');
      await dialog(page).getByRole('button', { name: 'Close' }).first().click();
      await expect(dialog(page)).toHaveCount(0);
    });

    await step(`${GOOD.code} is in the Job grades list; the bad band was not saved`, async () => {
      await page.goto(GRADES);
      await listLoaded(page);
      await expect(await gradeRow(page, GOOD.code)).toContainText(GOOD.name);
      await page.getByRole('searchbox', { name: SEARCH }).fill(BAD_BAND);
      await expect(rows(page).filter({ hasText: BAD_BAND })).toHaveCount(0);
    });

    // XLS-14, XLS-39 (job grades)
    await step(`An export of the list filtered to ${GOOD.code} holds just that grade`, async () => {
      await gradeRow(page, GOOD.code);
      await page.getByRole('button', { name: 'Export' }).click();
      await expect(
        dialog(page).getByRole('heading', { name: /^Export .+ to Excel$/ }),
      ).toBeVisible();
      await expect(
        dialog(page).getByRole('radio', { name: /matching the current filters/ }),
      ).toBeChecked();
      const { sheets, fileName } = await downloadWorkbook(page, () =>
        dialog(page).getByRole('button', { name: 'Export to Excel' }).click(),
      );
      expect(fileName).toMatch(/\.xlsx$/);
      const sheet = sheetWith(sheets, 'Grade Code');
      expect(dataRows(sheet)).toHaveLength(1);
      expect(dataRows(sheet)[0][sheet.rows[0].indexOf('Grade Code')]).toBe(GOOD.code);
    });

    await step(`HR deletes ${GOOD.code} after confirming`, async () => {
      const row = await gradeRow(page, GOOD.code);
      await rowMenu(row, 'Delete');
      await alertDialog(page).getByRole('button', { name: 'Delete' }).click();
      await expect(
        page.getByText(`Job grade "${GOOD.code} ${GOOD.name}" deleted.`).first(),
      ).toBeVisible({ timeout: 15_000 });
      await expect(rows(page).filter({ hasText: GOOD.code })).toHaveCount(0);
      leftovers = false;
    });
  },
);

test(
  'XLS-RS-02: files that are not Excel workbooks, or do not follow the template, are refused',
  flow(
    'XLS-RS-02',
    'The import accepts real Excel workbooks (.xlsx) only. A text file renamed to .xlsx is found ' +
      'out by its content, and other formats such as .csv are stopped as soon as they are ' +
      'chosen. A workbook whose columns do not follow the template must be mapped by hand: the ' +
      'required columns have to be matched before the file can be checked. Nothing is imported.',
  ),
  async ({ page }) => {
    // XLS-08
    await step('A text file renamed to .xlsx is refused by its content', async () => {
      await openUpload(page);
      await upload(page, 'fake.xlsx', Buffer.from('this is plain text, not a workbook'));
      await page.getByRole('button', { name: 'Check file' }).click();
      await expect(
        page.getByRole('alert').filter({ hasText: /does not match the \.xlsx format/ }),
      ).toBeVisible({ timeout: 15_000 });
    });

    // XLS-09
    await step('A .csv file is refused straight away', async () => {
      await page.getByRole('button', { name: 'Remove fake.xlsx' }).click();
      await upload(page, 'grades.csv', Buffer.from('Grade Code,Grade Name'), 'text/csv');
      await expect(page.getByText('Only Excel workbooks (.xlsx) can be imported.')).toBeVisible();
    });

    // XLS-07
    await step('Columns that do not follow the template must be mapped first', async () => {
      await openUpload(page);
      const book = new (await lib()).Workbook();
      const sheet = book.addWorksheet('Grades');
      sheet.addRow(['Code', 'Title', 'Rank']);
      sheet.addRow([`Z${TAG}`, `RS Unmapped ${RUN_ID}`, 3]);
      await upload(page, 'grades-own-layout.xlsx', Buffer.from(await book.xlsx.writeBuffer()));
      await page.getByRole('button', { name: 'Check file' }).click();
      await expect(page.getByText('Some columns need your attention')).toBeVisible({
        timeout: 15_000,
      });
      await expect(page.getByText(/is not mapped/).first()).toBeVisible();
      await expect(page.getByRole('button', { name: 'Validate file' })).toBeDisabled();
    });
  },
);
