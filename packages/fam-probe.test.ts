import { test } from 'node:test';
import { cliEnv } from '/private/tmp/claude-501/s/252143409228/scratchpad/wt100b/packages/warden/test/cli-env.ts';
test('p', async () => { const e = await cliEnv(); console.log(e.read('.github/warden.yml')); });
