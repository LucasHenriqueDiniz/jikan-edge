// What each client asks, written the way an app of that client would. The only thing changed is the address.
const PAUSE_MS = Number(process.env.JIKAN_PAUSE_MS ?? 1_200);

/** Runs the checks one at a time, says what each one got and ends with an error if one failed. */
export async function run(client, checks) {
  let failed = 0;
  for (const [name, check] of Object.entries(checks)) {
    try {
      console.log(`ok    ${client} ${name}: ${await check()}`);
    } catch (error) {
      failed += 1;
      console.log(`FAIL  ${client} ${name}: ${error?.stack ?? error}`);
    }
    await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
  }
  process.exitCode = failed > 0 ? 1 : 0;
}

export function expect(condition, what) {
  if (!condition) throw new Error(`expected ${what}`);
}

/** The error a call ends with. */
export async function refusal(call) {
  try {
    await call();
  } catch (error) {
    return error;
  }
  throw new Error('expected the call to fail');
}

/**
 * MyAnimeList blocks the profile pages for the server of this API, so a user nobody stored is an error there.
 * Set where the pages can be read, or where the user is stored.
 */
export const PROFILES = process.env.JIKAN_PROFILES === '1';

/** One check for each call, which passes when the client reads an answer that is not empty. */
export const reads = (calls) =>
  Object.fromEntries(
    Object.entries(calls).map(([name, call]) => [
      name,
      async () => {
        const answer = await call();
        const read = answer?.data ?? answer;
        // Written out, so that every field the client keeps is read.
        const text = JSON.stringify(read, (_, value) => (typeof value === 'bigint' ? String(value) : value));
        expect(text !== undefined && !['null', '[]', '{}', '""'].includes(text), `something and not ${text}`);
        return Array.isArray(read) ? `${read.length} entries` : 'read';
      },
    ]),
  );
