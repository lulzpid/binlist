#!/usr/bin/env node
import { main } from "./cli";

process.exitCode = await main(process.argv.slice(2), {
  out: (line) => console.log(line),
  err: (line) => console.error(line),
  env: process.env,
  color: process.stdout.isTTY === true && !process.env.NO_COLOR,
});
