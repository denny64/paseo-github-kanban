import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

// ponytail: JSON files in the daemon's home; plugin settings are read-only
// on the daemon, and the daemon has to mark runs done.
const DIR = join(process.env.PASEO_HOME ?? join(homedir(), ".paseo"), "plugin-data", "paseo-github-kanban");

// A list in a file. One task at a time, so the timer and RPCs never write over each other.
export function listFile<Item>(name: string) {
  const file = join(DIR, name);
  let queue: Promise<unknown> = Promise.resolve();
  return function locked<T>(task: (list: Item[]) => Promise<{ list?: Item[]; result: T }>): Promise<T> {
    const run = queue.then(async () => {
      const text = await readFile(file, "utf8").catch((error: { code?: string }) => {
        // Anything else may pass, and starting over would lose the list.
        if (error.code === "ENOENT") return "[]";
        throw error;
      });
      const { list: next, result } = await task(JSON.parse(text) as Item[]);
      if (next) {
        await mkdir(DIR, { recursive: true });
        // In one go, so a power cut can't leave half a file.
        await writeFile(`${file}.new`, JSON.stringify(next, null, 2));
        await rename(`${file}.new`, file);
      }
      return result;
    });
    queue = run.catch(() => {});
    return run;
  };
}
