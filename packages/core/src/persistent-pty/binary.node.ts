export const available = true

export async function resolveBinary() {
  return process.env.CODEVISTA_PTY_BIN || "codevista-pty"
}
