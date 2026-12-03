import assert from 'assert';
import fs from 'fs';
import {
  cleanCompanyName,
  cleanFirstName,
  isDomainMatch,
  isPersonalEmail,
} from './utils/dataHygiene';
import { ParsingService } from './services/parsing.service';

async function main() {
  assert.strictEqual(isPersonalEmail('jane@gmail.com', 'acme.com'), true);
  assert.strictEqual(isPersonalEmail('jane@gmail.com', 'gmail.com'), false);
  assert.strictEqual(isDomainMatch('lee@otherco.com', 'acme.com'), false);
  assert.strictEqual(isDomainMatch('pat@acme.io', 'acme.com'), true);
  assert.strictEqual(isDomainMatch('john@acme.com', 'acme.com'), true);

  assert.strictEqual(cleanFirstName('Dr. Mary Ann'), 'Mary');
  assert.strictEqual(cleanFirstName('Jane Smith'), 'Jane Smith');
  assert.strictEqual(cleanFirstName('Dr. Jane'), 'Jane');
  assert.strictEqual(cleanFirstName('Prof. John'), 'John');

  assert.strictEqual(
    cleanCompanyName('Forceget Supply Chain Logistics - Powered by AI'),
    'Forceget Supply Chain Logistics'
  );
  assert.strictEqual(cleanCompanyName('TFWW, Inc (TForce Worldwide)'), 'TForce Worldwide');
  assert.strictEqual(cleanCompanyName('Acme Inc'), 'Acme');
  assert.strictEqual(cleanCompanyName('Northwind LLC'), 'Northwind');
  assert.strictEqual(cleanCompanyName('Example Ltd.'), 'Example');
  console.log('ALL DATA HYGIENE ASSERTIONS PASSED!');

  const parser = new ParsingService();
  const pdfBuf = fs.readFileSync('../sample-data/Roister_ICP_v5_market_research_segment.pdf');
  const icpText = await parser.extractIcpText(pdfBuf);
  console.log('ICP TEXT LENGTH:', icpText.length);

  const csvBuf = fs.readFileSync('../sample-data/roister_market_research_mixed.csv');
  const csvRes = parser.parseAndPreprocessCsv(csvBuf);
  console.log('CSV SUMMARY:', {
    totalImported: csvRes.totalImported,
    parseErrors: csvRes.parseErrors,
    droppedBlankEmail: csvRes.droppedBlankEmail,
    droppedMalformedEmail: csvRes.droppedMalformedEmail,
    droppedDuplicateEmail: csvRes.droppedDuplicateEmail,
    remainingAfterPreprocess: csvRes.remainingAfterPreprocess,
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

