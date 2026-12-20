import { APIRequestContext, expect, Page, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import {
  alertDialog,
  blockWebFonts,
  dialog,
  flow,
  listLoaded,
  loaded,
  openSelect,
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
 * What stays in the database: the import batches and their recorded problems (app.ImportBatch and
 * app.ImportIssue: the import history keeps every batch by design; three per run, one from
 * XLS-RS-01 and two from XLS-RS-04) and app.ActivityLog entries (imports and exports). The
 * imported grades are deleted; a safety net (afterAll) deletes every grade whose code ends with
 * this run's tag through the API when a test stopped half-way. The API also keeps a copy of the uploaded file on its disk for 30 minutes.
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
/** The character before TAG in the run id (RS-MXVDTEG6 → V). */
const BEFORE_TAG = RUN_ID.slice(-6, -5);
/**
 * A grade code: the letter and TAG. A code starting with BEFORE_TAG would be part of the run id,
 * so a search for it would also find this run's grades by name ("RS Renamed RS-MXVDTEG6" for
 * VDTEG6); that letter becomes K, which no other code uses.
 */
const gradeCode = (letter: string) => `${letter === BEFORE_TAG ? 'K' : letter}${TAG}`;
const GOOD = { code: gradeCode('X'), name: `RS Grade ${RUN_ID}` };
const BAD_BAND = gradeCode('Y');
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
      sheet.addRow([gradeCode('Z'), `RS Unmapped ${RUN_ID}`, 3]);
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

// ---- More helpers (XLS-RS-03 to XLS-RS-05) --------------------------------------------------

/** The columns of the job grade template, in its order. */
const GRADE_HEADERS = [
  'Grade Code',
  'Grade Name',
  'Level',
  'Minimum Salary',
  'Maximum Salary',
  'Description',
  'Status',
];

/** A job grade workbook (template columns) with the given rows, as the bytes of an .xlsx file. */
async function gradeBook(rowsOfValues: (string | number | null)[][]): Promise<Buffer> {
  const book = new (await lib()).Workbook();
  const sheet = book.addWorksheet('Job grades');
  sheet.addRow(GRADE_HEADERS);
  for (const values of rowsOfValues) sheet.addRow(values);
  return Buffer.from(await book.xlsx.writeBuffer());
}

/** Adds parts to a workbook package (a macro project, an external link) and returns its bytes. */
async function withParts(file: Buffer, parts: Record<string, string>): Promise<Buffer> {
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(file);
  for (const [name, content] of Object.entries(parts)) zip.file(name, content);
  return zip.generateAsync({ type: 'nodebuffer' });
}

/** Opens the job grade import with an import strategy and goes on to the upload step. */
async function openUploadWith(page: Page, strategy: 'Insert only' | 'Update only') {
  await page.goto('/data-exchange/import?module=job-grades');
  await expect(page.getByText('Choose what to import')).toBeVisible({ timeout: 15_000 });
  await openSelect(page.getByRole('combobox', { name: 'Import strategy' }));
  await page.getByRole('option', { name: strategy, exact: true }).click();
  await expect(page.getByRole('listbox')).toHaveCount(0);
  await expect(page.getByText(`${strategy}:`)).toBeVisible();
  await page.getByRole('button', { name: 'Continue to upload' }).click();
  await expect(page.getByText('Upload your Excel file')).toBeVisible();
}

/** Uploads a file, has its columns checked against the template and validates every row. */
async function checkAndValidate(page: Page, name: string, file: Buffer) {
  await upload(page, name, file);
  await page.getByRole('button', { name: 'Check file' }).click();
  await expect(page.getByText('All columns match the template')).toBeVisible({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Validate file' }).click();
  await expect(page.getByRole('heading', { name: 'Review before importing' })).toBeVisible({
    timeout: 15_000,
  });
}

/** Imports the valid rows of a validated file and checks the counts of the result. */
async function importValidRows(page: Page, counts: Record<string, number>) {
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await expect(page.getByText('Confirm the import')).toBeVisible();
  await expect(page.getByRole('radio', { name: /Import valid rows only/ })).toBeChecked();
  await page.getByRole('button', { name: 'Import now' }).click();
  await expect(page.getByText('Import completed with some rows not imported')).toBeVisible({
    timeout: 30_000,
  });
  for (const [label, count] of Object.entries(counts)) {
    await expect(page.locator('.counts div').filter({ hasText: label })).toContainText(
      String(count),
    );
  }
}

/** Searches the job grade list and waits for the API's answer to that search. */
async function searchGrades(page: Page, code: string) {
  const answered = page.waitForResponse(
    (r) =>
      new URL(r.url()).pathname.endsWith('/api/job-grades/query') &&
      new URL(r.url()).searchParams.get('search') === code,
    { timeout: 15_000 },
  );
  await page.getByRole('searchbox', { name: SEARCH }).fill(code);
  await answered;
  await loaded(page);
}

/** A refusal shown on the upload step (by the file picker or by the API's check of the file). */
const refusal = (page: Page, text: string | RegExp) =>
  page.getByRole('alert').filter({ hasText: text });

test(
  'XLS-RS-03: workbooks with macros or links, empty or headerless sheets and oversized files are refused',
  flow(
    'XLS-RS-03',
    'Uploaded workbooks are checked before anything is read from them (XLS-10, XLS-11, XLS-12). ' +
      'A workbook that carries a macro project, or links to other workbooks, is refused: macros ' +
      'could run code and links could pull data from elsewhere. An empty file, a sheet whose ' +
      'first row holds no column headers, a sheet with more than 5,000 data rows and a file ' +
      'over 5 MB are refused with a message that says what to do. No import batch is created.',
  ),
  async ({ page }) => {
    test.slow();
    const plain = await gradeBook([
      [gradeCode('Q'), `RS Refused ${RUN_ID}`, 9, 100000, 200000, null, null],
    ]);

    await openUpload(page);

    // XLS-10
    await step('A workbook with a macro project is refused', async () => {
      const file = await withParts(plain, { 'xl/vbaProject.bin': 'not a real macro project' });
      await upload(page, 'rs-with-macro.xlsx', file);
      await page.getByRole('button', { name: 'Check file' }).click();
      await expect(
        refusal(page, 'The workbook contains macros, which are not allowed.'),
      ).toBeVisible({ timeout: 15_000 });
    });

    // XLS-10
    await step('A workbook that links to other workbooks is refused', async () => {
      const file = await withParts(plain, {
        'xl/externalLinks/externalLink1.xml': '<externalLink/>',
      });
      await upload(page, 'rs-with-link.xlsx', file);
      await page.getByRole('button', { name: 'Check file' }).click();
      await expect(
        refusal(page, 'The workbook contains links to other workbooks, which are not allowed.'),
      ).toBeVisible({ timeout: 15_000 });
    });

    // XLS-12
    await step('An empty file is refused', async () => {
      await upload(page, 'rs-empty.xlsx', Buffer.alloc(0));
      await page.getByRole('button', { name: 'Check file' }).click();
      await expect(refusal(page, 'The file is empty.')).toBeVisible({ timeout: 15_000 });
    });

    // XLS-12
    await step('A sheet whose first row holds no column headers is refused', async () => {
      const book = new (await lib()).Workbook();
      const sheet = book.addWorksheet('Job grades');
      sheet.getCell('A2').value = gradeCode('Q');
      sheet.getCell('B2').value = `RS No header ${RUN_ID}`;
      await upload(page, 'rs-no-header.xlsx', Buffer.from(await book.xlsx.writeBuffer()));
      await page.getByRole('button', { name: 'Check file' }).click();
      await expect(refusal(page, 'The first row must contain the column headers.')).toBeVisible({
        timeout: 15_000,
      });
    });

    // XLS-11
    await step('A sheet with 5,001 data rows is refused', async () => {
      const book = new (await lib()).Workbook();
      const sheet = book.addWorksheet('Job grades');
      sheet.addRow(GRADE_HEADERS);
      for (let i = 1; i <= 5001; i++) sheet.addRow([`Q${i}`, `RS Row ${i}`, 9, 100000, 200000]);
      await upload(page, 'rs-too-many-rows.xlsx', Buffer.from(await book.xlsx.writeBuffer()));
      await page.getByRole('button', { name: 'Check file' }).click();
      await expect(
        refusal(
          page,
          'The worksheet has more than 5000 data rows. Split the file into smaller files.',
        ),
      ).toBeVisible({ timeout: 30_000 });
    });

    // XLS-11
    await step('A file over 5 MB is refused as soon as it is chosen', async () => {
      await upload(page, 'rs-too-large.xlsx', Buffer.alloc(5 * 1024 * 1024 + 1024, 0x50));
      await expect(refusal(page, 'The file is too large. The maximum size is 5 MB.')).toBeVisible();
      // The file was not taken: the one chosen before it is still the file to check.
      await expect(page.getByText('rs-too-many-rows.xlsx')).toBeVisible();
    });
  },
);

test(
  'XLS-RS-04: "Insert only" refuses existing grades, "Update only" refuses unknown ones, and validating saves nothing',
  flow(
    'XLS-RS-04',
    'The import strategy decides what a row may do (XLS-03, XLS-04, XLS-19). With "Insert only" ' +
      'a new grade is added, but a row for a grade that already exists (G2 of the seed) is ' +
      'reported as a duplicate and left as it is. Validating the file only checks it: until HR ' +
      'presses Import now, the new grade is not in the list (XLS-20). With "Update only" the ' +
      'grade HR just added is renamed and switched to Inactive, a blank Description keeps the ' +
      'saved one (XLS-43), and a row for a grade that does not exist is refused. HR deletes the ' +
      'grade afterwards, after confirming.',
  ),
  async ({ page }) => {
    test.slow();
    const code = gradeCode('W');
    const unknown = gradeCode('V');
    const name = `RS Strategy ${RUN_ID}`;
    const renamed = `RS Renamed ${RUN_ID}`;
    const description = `Fictional grade of ${RUN_ID}`;

    // XLS-04, XLS-19
    await step(`"Insert only": ${code} is new, G2 already exists and is a duplicate`, async () => {
      await openUploadWith(page, 'Insert only');
      await checkAndValidate(
        page,
        `rs-insert-only-${TAG}.xlsx`,
        await gradeBook([
          [code, name, 9, 100000, 200000, description, 'Active'],
          ['G2', 'Associate', 2, 600000, 1000000, null, null],
        ]),
      );
      await expect(page.getByText('1 row(s) have problems')).toBeVisible();
      await expect(
        page.getByText('A record with this Grade Code already exists.').first(),
      ).toBeVisible();
    });

    // XLS-20
    await step(`Validating saved nothing: ${code} is not in the Job grades list yet`, async () => {
      const other = await page.context().newPage();
      await blockWebFonts(other);
      await other.goto(GRADES);
      await listLoaded(other);
      await searchGrades(other, code);
      await expect(rows(other)).toHaveCount(0);
      await other.close();
    });

    await step(`HR imports the valid row: ${code} is added, G2 is left as it is`, async () => {
      leftovers = true;
      await importValidRows(page, { Inserted: 1, Updated: 0, Skipped: 1 });
    });

    // XLS-03, XLS-19, XLS-43
    await step(
      `"Update only": ${code} is renamed and switched off, the unknown ${unknown} is refused`,
      async () => {
        await openUploadWith(page, 'Update only');
        await checkAndValidate(
          page,
          `rs-update-only-${TAG}.xlsx`,
          await gradeBook([
            [code, renamed, 9, 100000, 200000, null, 'Inactive'],
            [unknown, `RS Unknown ${RUN_ID}`, 9, 100000, 200000, null, null],
          ]),
        );
        await expect(page.getByText('1 row(s) have problems')).toBeVisible();
        await expect(
          page
            .getByText('No existing record has this Grade Code, so it cannot be updated.')
            .first(),
        ).toBeVisible();
        await page.getByRole('button', { name: 'Continue', exact: true }).click();
        await expect(
          page.getByText('1 record(s) will be updated.', { exact: false }),
        ).toBeVisible();
        await expect(page.getByText('0 record(s) will be added.', { exact: false })).toBeVisible();
        await page.getByRole('button', { name: 'Back', exact: true }).last().click();
        await expect(page.getByRole('heading', { name: 'Review before importing' })).toBeVisible();
        await importValidRows(page, { Inserted: 0, Updated: 1, Skipped: 1 });
      },
    );

    await step(
      `${code} has its new name, is Inactive and kept its description; ${unknown} was not added`,
      async () => {
        await page.goto(GRADES);
        await listLoaded(page);
        const row = await gradeRow(page, code);
        await expect(row).toContainText(renamed);
        await expect(row).toContainText(description);
        await expect(row).toContainText('Inactive');
        await searchGrades(page, unknown);
        await expect(rows(page)).toHaveCount(0);
      },
    );

    await step(`HR deletes ${code} after confirming`, async () => {
      const row = await gradeRow(page, code);
      await rowMenu(row, 'Delete');
      await alertDialog(page).getByRole('button', { name: 'Delete' }).click();
      await expect(page.getByText(`Job grade "${code} ${renamed}" deleted.`).first()).toBeVisible({
        timeout: 15_000,
      });
      await expect(rows(page).filter({ hasText: code })).toHaveCount(0);
      leftovers = false;
    });
  },
);

test(
  'XLS-RS-05: the employee export leaves out personal columns unless asked, and export-only lists offer no import',
  flow(
    'XLS-RS-05',
    'An export follows the list it is started from: HR searches the Employee List for "Daniel" ' +
      'and exports just those employees (XLS-14). Personal and financial columns (national id, ' +
      'address, bank account) are left out unless HR asks for them, and the server adds them ' +
      'only then (XLS-15, XLS-27). An export needs at least one column (XLS-16). Leave ' +
      'applications, leave balances and attendance records can only be exported: their screens ' +
      'show no Import, and the import wizard does not offer them (XLS-31, XLS-40).',
  ),
  async ({ page }) => {
    test.slow();
    let listed = 0;

    // XLS-31
    await step('The import wizard does not offer the export-only modules', async () => {
      await page.goto('/data-exchange/import?module=leave-applications');
      await expect(page.getByText('Choose what to import')).toBeVisible({ timeout: 15_000 });
      await expect(page.getByRole('button', { name: 'Continue to upload' })).toBeDisabled();
      await openSelect(page.getByRole('combobox', { name: 'Module' }));
      await expect(page.getByRole('option', { name: 'Job grades', exact: true })).toBeVisible();
      for (const name of ['Leave applications', 'Leave balances', 'Attendance records']) {
        await expect(page.getByRole('option', { name, exact: true })).toHaveCount(0);
      }
      await page.keyboard.press('Escape');
      await expect(page.getByRole('listbox')).toHaveCount(0);
    });

    // XLS-40
    for (const [screen, path] of [
      ['Leave applications', '/leave/applications'],
      ['Leave balances', '/leave/balances'],
      ['Attendance records', '/attendance/records'],
    ]) {
      await step(`${screen} offers Export but no Import`, async () => {
        await page.goto(path);
        await loaded(page);
        await expect(page.getByRole('button', { name: 'Export', exact: true })).toBeVisible({
          timeout: 15_000,
        });
        await expect(page.getByRole('link', { name: 'Import' })).toHaveCount(0);
      });
    }

    await step('HR searches the Employee List for "Daniel"', async () => {
      await page.goto('/employees/list');
      await listLoaded(page);
      await page
        .getByRole('searchbox', { name: 'Search by employee code, name or email' })
        .fill('Daniel');
      await expect(rows(page).filter({ hasNotText: 'Daniel' })).toHaveCount(0, {
        timeout: 15_000,
      });
      await expect(rows(page).first()).toBeVisible();
      listed = await rows(page).count();
    });

    // XLS-16
    await step('The export needs at least one column', async () => {
      await page.getByRole('button', { name: 'Export', exact: true }).click();
      await expect(
        dialog(page).getByRole('heading', { name: 'Export Employees to Excel' }),
      ).toBeVisible();
      await expect(
        dialog(page).getByRole('radio', { name: /matching the current filters/ }),
      ).toBeChecked();
      await dialog(page).getByRole('checkbox', { name: 'Select all' }).uncheck();
      await expect(dialog(page).getByRole('button', { name: 'Export to Excel' })).toBeDisabled();
      await dialog(page).getByRole('checkbox', { name: 'Select all' }).check();
      await expect(dialog(page).getByRole('button', { name: 'Export to Excel' })).toBeEnabled();
    });

    // XLS-14, XLS-15, XLS-27
    await step(
      'Without asking, the file holds the found employees and no personal columns',
      async () => {
        await expect(
          dialog(page).getByRole('checkbox', { name: /Include personal and financial columns/ }),
        ).not.toBeChecked();
        const { sheets, fileName } = await downloadWorkbook(page, () =>
          dialog(page).getByRole('button', { name: 'Export to Excel' }).click(),
        );
        expect(fileName).toMatch(/^employees-export-\d{8}-\d{4}\.xlsx$/);
        const sheet = sheetWith(sheets, 'Employee Code');
        expect(dataRows(sheet)).toHaveLength(listed);
        for (const row of dataRows(sheet)) expect(row.join(' ')).toMatch(/daniel/i);
        for (const header of ['National ID', 'Address Line 1', 'Bank Account Number']) {
          expect(sheet.rows[0]).not.toContain(header);
        }
        await expect(dialog(page)).toHaveCount(0);
      },
    );

    // XLS-15, XLS-27
    await step('Asked for, the personal and financial columns are added', async () => {
      await page.getByRole('button', { name: 'Export', exact: true }).click();
      await dialog(page)
        .getByRole('checkbox', { name: /Include personal and financial columns/ })
        .check();
      const { sheets } = await downloadWorkbook(page, () =>
        dialog(page).getByRole('button', { name: 'Export to Excel' }).click(),
      );
      const sheet = sheetWith(sheets, 'Employee Code');
      expect(dataRows(sheet)).toHaveLength(listed);
      expect(sheet.rows[0]).toEqual(
        expect.arrayContaining(['National ID', 'Address Line 1', 'Bank Account Number']),
      );
      const nationalId = sheet.rows[0].indexOf('National ID');
      for (const row of dataRows(sheet)) expect(row[nationalId]).not.toBe('');
      await expect(dialog(page)).toHaveCount(0);
    });
  },
);
