import type { ElectronNative } from "../preload/types"

declare global {
  interface ImportMetaEnv {
    readonly CODEVISTA_TEST_ONBOARDING: boolean
  }

  interface Window {
    electron: ElectronNative
  }
}
