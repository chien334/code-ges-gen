// @refresh reload

import "./diagnostics"
import "./styles.css"
import { render } from "solid-js/web"
import { api } from "./api"
import { DesktopApp } from "./desktop-app"
import { startDesktopMenu } from "./platform/menu"
import pkg from "../../package.json"
import { requireRendererRoot } from "./startup/root"

const root = requireRendererRoot()

const version = import.meta.env.CODEVISTA_VERSION ?? pkg.version

startDesktopMenu(api)

render(() => <DesktopApp api={api} version={version} />, root)
