import {verifyTransaction, SAMPLE_HASH} from "../dist/evidence.js";
const input = process.argv[2] ?? SAMPLE_HASH;
try {
  const report = await verifyTransaction(input);
  console.log(JSON.stringify(report, null, 2));
  if (report.verdict !== "provider_agreement") process.exitCode = 2;
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
