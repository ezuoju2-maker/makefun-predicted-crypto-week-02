// Sandbox entrypoint for predicted-crypto-week-02 (Node 22, standard library only).
//
// The make.fun grader runs this file offline with `env_secrets: false`. All it does is
// stage the signed receipt: it copies PREDICTED.json out of the bot directory into the
// output directory so the grader can verify the bind. Live trading is a separate process
// (bot.mjs) that you run yourself against the predicted.gg API.

import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const RECEIPT_FILE = 'PREDICTED.json';

const botDir = process.env.MAKEFUN_BOT_DIR || '/bot';
const outputDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';

const source = join(botDir, RECEIPT_FILE);
const destination = join(outputDir, RECEIPT_FILE);

if (!existsSync(source)) {
  console.error(`Cannot stage the receipt: ${source} does not exist.`);
  console.error(`Set MAKEFUN_BOT_DIR to the directory that holds ${RECEIPT_FILE} (currently ${botDir}).`);
  process.exit(1);
}

try {
  mkdirSync(outputDir, { recursive: true });
  copyFileSync(source, destination);
} catch (error) {
  console.error(`Failed to copy ${source} to ${destination}: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}

console.log(`Copied ${source} -> ${destination}`);
