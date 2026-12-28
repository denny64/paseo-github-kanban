import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export async function gh(args: string[], cwd?: string): Promise<string> {
  try {
    const { stdout } = await execFileAsync("gh", args, {
      cwd,
      encoding: "utf8",
      maxBuffer: 32 * 1024 * 1024,
      timeout: 20_000,
    });
    return stdout;
  } catch (error) {
    const failure = error as { code?: unknown; message?: unknown; stderr?: unknown };
    if (failure.code === "ENOENT") {
      throw new Error(
        "GitHub CLI (gh) is not installed on the daemon machine. Install it and run `gh auth login`.",
      );
    }

    const stderr = typeof failure.stderr === "string" ? failure.stderr.trim() : "";
    const message = stderr || (error instanceof Error ? error.message : String(error));
    throw new Error(message);
  }
}

export async function graphql<T>(query: string, variables: Record<string, string | number> = {}): Promise<T> {
  // -F types numbers, but would read a value starting with "@" as a file; strings go through -f.
  const args = Object.entries(variables).flatMap(([key, value]) => [typeof value === "number" ? "-F" : "-f", `${key}=${value}`]);
  const { data } = JSON.parse(await gh(["api", "graphql", "-f", `query=${query}`, ...args])) as { data: T };
  return data;
}
