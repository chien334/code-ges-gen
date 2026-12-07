import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";

const USER_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // 32 chars (unambiguous)

let dummyHashPromise: Promise<string> | null = null;

function getDummyPasswordHash(): Promise<string> {
  if (!dummyHashPromise) {
    dummyHashPromise = Bun.password.hash("codevista-constant-time-dummy-password-do-not-use", {
      algorithm: "argon2id",
    });
  }
  return dummyHashPromise;
}

export function newId(): string {
  return randomUUID();
}

export function sha256Hex(input: string): string {
  return createHash("sha256").update(input, "utf8").digest("hex");
}

export function sha256Base64Url(input: string): string {
  return createHash("sha256").update(input, "ascii").digest("base64url");
}

export function randomToken(prefix = "", byteLength = 32): string {
  const value = randomBytes(byteLength).toString("base64url");
  return prefix ? `${prefix}${value}` : value;
}

export function randomHex(byteLength = 16): string {
  return randomBytes(byteLength).toString("hex");
}

export function generateUserCode(): string {
  const bytes = randomBytes(8);
  let raw = "";
  for (let i = 0; i < 8; i++) {
    const byte = bytes[i] ?? 0;
    raw += USER_CODE_ALPHABET[byte % USER_CODE_ALPHABET.length];
  }
  return `${raw.slice(0, 4)}-${raw.slice(4, 8)}`;
}

export function normalizeUserCode(input: string): string | null {
  const stripped = input.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (stripped.length !== 8) return null;
  if (!/^[A-Z0-9]{8}$/.test(stripped)) return null;
  return `${stripped.slice(0, 4)}-${stripped.slice(4, 8)}`;
}

export function timingSafeEqualStr(a: string, b: string): boolean {
  const digestA = createHash("sha256").update(a, "utf8").digest();
  const digestB = createHash("sha256").update(b, "utf8").digest();
  return timingSafeEqual(digestA, digestB);
}

export async function hashPassword(password: string): Promise<string> {
  return Bun.password.hash(password, { algorithm: "argon2id" });
}

export async function verifyPassword(password: string, passwordHash: string): Promise<boolean> {
  if (!passwordHash) {
    await verifyDummyPassword(password);
    return false;
  }
  try {
    return await Bun.password.verify(password, passwordHash);
  } catch {
    return false;
  }
}

export async function verifyDummyPassword(password: string): Promise<false> {
  const dummyHash = await getDummyPasswordHash();
  try {
    await Bun.password.verify(password, dummyHash);
  } catch {
    // ignore
  }
  return false;
}
