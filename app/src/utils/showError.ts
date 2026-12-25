import { invoke } from '@tauri-apps/api/core'
import { message } from '@tauri-apps/plugin-dialog'

// 配布版では WebView のコンソールを開けず、利用者への聞き取りでしか状況が分からないので、
// 文言を整えずに切り分けに使える情報をすべて出す
export const showError = async (title: string, error: unknown) => {
    const ota = await invoke('plugin:ota|get_status').catch(String)
    await message(
        [String(error), error instanceof Error ? error.stack : '', JSON.stringify(ota), navigator.userAgent].join(
            '\n\n'
        ),
        { title, kind: 'error' }
    )
}
