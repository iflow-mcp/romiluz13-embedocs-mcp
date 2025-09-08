#!/usr/bin/env node

import chalk from 'chalk';
import boxen from 'boxen';
import dotenv from 'dotenv';
import { StorageService } from '../core/storage.js';
import { config } from '../config/index.js';

dotenv.config();

async function main() {
  console.clear();

  const header = boxen(
    chalk.cyan.bold('📊 EmbeDocs Status\n') +
      chalk.white(`Model: ${chalk.green(config.embedding.model)} (${config.embedding.dimensions}d)\n`) +
      chalk.white(`Database: ${chalk.green(process.env.MONGODB_URI ? 'configured' : 'missing')}`),
    { padding: 1, borderStyle: 'round', borderColor: 'cyan' }
  );

  console.log(header);

  if (!process.env.MONGODB_URI) {
    console.log(chalk.yellow('Missing MONGODB_URI. Set it in your environment or .env file.'));
    process.exit(1);
  }

  try {
    const storage = StorageService.getInstance();
    await storage.connect();

    const stats = await storage.getStats();
    const indexStatus = await storage.checkIndexesReady();

    console.log(chalk.cyan('\nDatabase'));
    console.log(`  Total Documents: ${chalk.yellow(stats.totalDocuments)}`);
    console.log(`  Products: ${chalk.white(stats.products.join(', ') || '—')}`);

    console.log(chalk.cyan('\nIndexes'));
    indexStatus.details.forEach((d) => {
      console.log(`  ${d.name}: ${chalk.white(d.status)}`);
    });
    console.log(`  All Ready: ${indexStatus.ready ? chalk.green('YES') : chalk.yellow('NO')}`);

    console.log(chalk.cyan('\nEmbedding'));
    console.log(`  Expected Model: ${chalk.white(stats.expectedModel)} (${stats.expectedDimensions}d)`);

    await storage.disconnect();
    process.exit(0);
  } catch (err: any) {
    console.error(chalk.red('\n❌ Status error:'), err?.message || err);
    process.exit(1);
  }
}

main().catch((e) => {
  console.error('Unexpected error:', e);
  process.exit(1);
});

