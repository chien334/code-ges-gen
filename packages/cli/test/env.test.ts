import { expect, test } from "bun:test"
import { Env } from "../src/env"

test("session environment omits server credentials", () => {
  const previousPassword = process.env.CODEVISTA_PASSWORD
  const previousLegacyPassword = process.env.CODEVISTA_SERVER_PASSWORD
  const previousValue = process.env.CODEVISTA_SESSION_ENV_TEST
  process.env.CODEVISTA_PASSWORD = "password"
  process.env.CODEVISTA_SERVER_PASSWORD = "legacy"
  process.env.CODEVISTA_SESSION_ENV_TEST = "included"

  const environment = Env.session()

  if (previousPassword === undefined) delete process.env.CODEVISTA_PASSWORD
  else process.env.CODEVISTA_PASSWORD = previousPassword
  if (previousLegacyPassword === undefined) delete process.env.CODEVISTA_SERVER_PASSWORD
  else process.env.CODEVISTA_SERVER_PASSWORD = previousLegacyPassword
  if (previousValue === undefined) delete process.env.CODEVISTA_SESSION_ENV_TEST
  else process.env.CODEVISTA_SESSION_ENV_TEST = previousValue

  expect(environment.CODEVISTA_PASSWORD).toBeUndefined()
  expect(environment.CODEVISTA_SERVER_PASSWORD).toBeUndefined()
  expect(environment.CODEVISTA_SESSION_ENV_TEST).toBe("included")
})
