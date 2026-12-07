import path from "node:path"
import { CODEVISTA_CHANNEL } from "./version"

export function databasePath(data: string) {
  const filename =
    process.env.CODEVISTA_DB ??
    (["latest", "dev", "beta", "next", "prod"].includes(CODEVISTA_CHANNEL) ||
    process.env.CODEVISTA_DISABLE_CHANNEL_DB === "1" ||
    process.env.CODEVISTA_DISABLE_CHANNEL_DB === "true"
      ? "codevista.db"
      : `codevista-${CODEVISTA_CHANNEL.replace(/[^a-zA-Z0-9._-]/g, "-")}.db`)
  return filename === ":memory:" ? filename : path.resolve(data, filename)
}
