import { parse } from 'csv-parse/sync';
import { CsvParseResult, ParsedLeadRow } from '../types/qualification';
import { extractDomainFromWebsite, isValidEmail } from '../utils/dataHygiene';

export interface IParsingService {
  extractIcpText(pdfBuffer: Buffer): Promise<string>;
  parseAndPreprocessCsv(csvBuffer: Buffer): CsvParseResult;
}

export class ParsingService implements IParsingService {
  async extractIcpText(pdfBuffer: Buffer): Promise<string> {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const pdfParseModule = require('pdf-parse');
    const pdfParseFn = typeof pdfParseModule === 'function' ? pdfParseModule : pdfParseModule.default;
    if (typeof pdfParseFn === 'function') {
      const result = await pdfParseFn(pdfBuffer);
      return (result?.text || '').trim();
    }
    // Support pdf-parse v2 class API if installed
    if (pdfParseModule.PDFParse) {
      const parser = new pdfParseModule.PDFParse({ data: pdfBuffer });
      const result = await parser.getText();
      return (result?.text || '').trim();
    }
    throw new Error('Unsupported pdf-parse module version');
  }

  parseAndPreprocessCsv(csvBuffer: Buffer): CsvParseResult {
    const content = csvBuffer.toString('utf-8');
    const rawLines = content.split(/\r?\n/);

    let records: Record<string, string>[] = [];
    let parseErrors = 0;

    try {
      records = parse(content, {
        columns: true,
        skip_empty_lines: true,
        relax_column_count: true,
        relax_quotes: true,
        trim: true,
        on_record: (record) => record,
      }) as Record<string, string>[];
    } catch {
      // Fallback: parse header first, then parse line-by-line so malformed rows are counted and skipped
      const headerLine = rawLines[0] || '';
      const headers = (
        parse(headerLine, { relax_column_count: true, relax_quotes: true })[0] as string[]
      ).map((h) => h.trim());

      for (let i = 1; i < rawLines.length; i++) {
        const line = rawLines[i];
        if (!line || !line.trim()) continue;
        try {
          const parsedRow = parse(line, {
            relax_column_count: true,
            relax_quotes: true,
            trim: true,
          })[0] as string[];
          if (!parsedRow) {
            parseErrors++;
            continue;
          }
          const obj: Record<string, string> = {};
          headers.forEach((h, idx) => {
            obj[h] = parsedRow[idx] ?? '';
          });
          records.push(obj);
        } catch {
          parseErrors++;
        }
      }
    }

    const seenEmails = new Set<string>();
    const rows: ParsedLeadRow[] = [];

    let droppedBlankEmail = 0;
    let droppedMalformedEmail = 0;
    let droppedDuplicateEmail = 0;
    let remainingAfterPreprocess = 0;

    records.forEach((rec, index) => {
      try {
        const email = this.pickField(rec, ['Email', 'email', 'Email Address', 'email_address']).trim();
        const firstName = this.pickField(rec, ['First Name', 'first_name', 'firstName']).trim();
        const lastName = this.pickField(rec, ['Last Name', 'last_name', 'lastName']).trim();
        const fullName =
          this.pickField(rec, ['Full Name', 'full_name', 'fullName']).trim() ||
          `${firstName} ${lastName}`.trim();
        const title = this.pickField(rec, ['Title', 'title', 'Job Title', 'job_title']).trim();
        const companyName = this.pickField(rec, [
          'Company Name',
          'Organization',
          'company_name',
          'Company',
          'company',
        ]).trim();
        const companyWebsite = this.pickField(rec, [
          'Company Website',
          'Website',
          'company_website',
          'Company Domain',
          'Domain',
        ]).trim();
        const companyDomain = extractDomainFromWebsite(companyWebsite);
        const companyIndustry = this.pickField(rec, [
          'Company Industry',
          'Industry',
          'company_industry',
        ]).trim();
        const companyEmployeeCount =
          this.pickField(rec, [
            'Company Employee Count',
            'Company Size',
            'Employees',
            'employee_count',
          ]).trim() || this.pickField(rec, ['Company Size']).trim();
        const companyLocation =
          this.pickField(rec, ['Company Country', 'Company Location', 'Location', 'Country']).trim();
        const companyDescription = this.pickField(rec, [
          'Company Description',
          'Description',
          'company_description',
          'Company SEO Description',
        ])
          .trim()
          .slice(0, 1000);

        let preprocessStatus: ParsedLeadRow['preprocessStatus'] = 'passed';
        const normalizedEmail = email.toLowerCase();

        if (!normalizedEmail) {
          preprocessStatus = 'dropped_blank';
          droppedBlankEmail++;
        } else if (!isValidEmail(normalizedEmail)) {
          preprocessStatus = 'dropped_malformed';
          droppedMalformedEmail++;
        } else if (seenEmails.has(normalizedEmail)) {
          preprocessStatus = 'dropped_duplicate';
          droppedDuplicateEmail++;
        } else {
          seenEmails.add(normalizedEmail);
          remainingAfterPreprocess++;
        }

        rows.push({
          rowIndex: index + 1,
          email: normalizedEmail,
          firstName,
          lastName,
          fullName,
          title,
          companyName,
          companyWebsite,
          companyDomain,
          companyIndustry,
          companyEmployeeCount,
          companyLocation,
          companyDescription,
          preprocessStatus,
        });
      } catch {
        parseErrors++;
      }
    });

    return {
      rows,
      totalImported: records.length + parseErrors,
      parseErrors,
      droppedBlankEmail,
      droppedMalformedEmail,
      droppedDuplicateEmail,
      remainingAfterPreprocess,
    };
  }

  private pickField(record: Record<string, string>, keys: string[]): string {
    for (const key of keys) {
      if (record[key] !== undefined && record[key] !== null && String(record[key]).trim() !== '') {
        return String(record[key]);
      }
    }
    return '';
  }
}

