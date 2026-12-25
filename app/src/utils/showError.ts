import { invoke } from '@tauri-apps/api/core'
import { ask, message } from '@tauri-apps/plugin-dialog'
import i18n from '../i18n'
import { reportWebhook } from './reportWebhook'

import buildTime from '~build/time'
import { branch, sha } from '~build/git'
import { version } from '~build/package'

export const showError = async (title: string, error: unknown) => {
    const errorMessage = error instanceof Error ? error.message : String(error)
    const summary = errorMessage.split('\n')[0]
    const send = await ask(summary, {
        title,
        kind: 'error',
        okLabel: i18n.t('utils.showError.report'),
        cancelLabel: i18n.t('common.close')
    })
    if (!send) return

    const ota = await invoke('plugin:ota|get_status').catch(String)
    const report = `# Error Report
Title: ${title}
Time: ${new Date().toISOString()}
Error: ${errorMessage}
Stack: ${error instanceof Error ? error.stack : undefined}
UserAgent: ${navigator.userAgent}
Language: ${navigator.language}
Screen: ${window.screen.width}x${window.screen.height}
Viewport: ${window.innerWidth}x${window.innerHeight}
OTA: ${JSON.stringify(ota)}

version: ${version}
branch: ${branch}
sha: ${sha}
buildTime: ${buildTime.toLocaleString()}`

    // Discord の content は 2000 文字までで、超えると送信ごと拒否されるので、全文は添付ファイルにする
    const body = new FormData()
    body.append('payload_json', JSON.stringify({ content: `# Error Report\n${title}\n${summary}`.slice(0, 2000) }))
    body.append('files[0]', new Blob([report], { type: 'text/plain' }), 'report.txt')
    const ok = await fetch(reportWebhook, { method: 'POST', body })
        .then((res) => res.ok)
        .catch(() => false)
    await message(i18n.t(ok ? 'utils.showError.reportSent' : 'utils.showError.reportFailed'), { title })
}
