interface ImportMetaEnv {
  readonly CODEVISTA_CHANNEL: string
  readonly CODEVISTA_VERSION?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
