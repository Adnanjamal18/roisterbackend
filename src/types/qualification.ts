export interface ParsedLeadRow {
  rowIndex: number;
  email: string;
  firstName: string;
  lastName: string;
  fullName: string;
  title: string;
  companyName: string;
  companyWebsite: string;
  companyDomain: string;
  companyIndustry: string;
  companyEmployeeCount: string;
  companyLocation: string;
  companyDescription: string;
  preprocessStatus: 'passed' | 'dropped_blank' | 'dropped_malformed' | 'dropped_duplicate';
}

export interface CsvParseResult {
  rows: ParsedLeadRow[];
  totalImported: number;
  parseErrors: number;
  droppedBlankEmail: number;
  droppedMalformedEmail: number;
  droppedDuplicateEmail: number;
  remainingAfterPreprocess: number;
}

export interface LlmFitDecision {
  key: string;
  fit: 'fit' | 'no_fit';
  reason: string;
}

export interface LeadQueryParams {
  page: number;
  limit: number;
  companyFit?: string;
  titleFit?: string;
  status?: string; // 'qualified' | 'dropped' | 'all'
  search?: string;
}

export interface GeneratedPrompts {
  companyFitPrompt: string;
  titleFitPrompt: string;
}

