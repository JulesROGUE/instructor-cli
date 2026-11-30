#!/usr/bin/env node
import { main } from '../src/cli.js';

main(process.argv).catch((err) => {
  console.error(`\n✖ ${err?.message ?? err}`);
  if (process.env.INSTRUCTOR_DEBUG) console.error(err);
  process.exit(1);
});
