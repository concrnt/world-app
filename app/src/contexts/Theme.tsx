import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { Theme } from '../types/Theme'
import { usePreference, type Preference } from './Preference'
import { usePersistent } from '../hooks/usePersistent'
import { Themes } from '../data/themes'
import { ThemeProvider as BaseThemeProvider, migrateTheme } from '@concrnt/ui'
import { useClient } from './Client'
import {
    deleteCustomTheme as deleteCustomThemeDocument,
    loadCustomThemes,
    saveCustomTheme as saveCustomThemeDocument
} from '../utils/themeList'

interface Props {
    theme?: Theme
    children: React.ReactNode
}

// 前回解決されたテーマのlocalStorageキャッシュ。ThemeProviderが解決のたびに書き、
// client構築前(CachedThemeProvider)とカスタムテーマの非同期ロード完了までのつなぎ
// (ThemeProvider自身のフォールバック)が読む
const CACHED_THEME_KEY = 'cachedTheme'

// clientなしで前回のテーマを適用する軽量版Provider。起動時ローディングなど
// ThemeProviderの外側で使う。キャッシュ未生成時(初回起動)はpreferenceの
// テーマ名をビルトインから引き、それも無ければblue
export const CachedThemeProvider = (props: { children: React.ReactNode }) => {
    const [cachedPref] = usePersistent<Preference>('preference')
    const [cachedTheme] = usePersistent<Theme>(CACHED_THEME_KEY)
    return (
        <BaseThemeProvider theme={cachedTheme ?? Themes[cachedPref?.themeName ?? ''] ?? Themes.blue}>
            {props.children}
        </BaseThemeProvider>
    )
}

interface ThemeLibraryState {
    // 現在適用中のテーマ。canvas描画など CSS 変数が使えない場所で具体的な色が要るとき用
    theme: Theme
    customThemes: Record<string, Theme>
    reloadThemes: () => Promise<void>
    saveTheme: (theme: Theme) => Promise<Theme>
    deleteTheme: (title: string) => Promise<void>
    // 投稿中の```theme```ブロックからの取込。ThemeProviderの外(既定値)では未定義=取込ボタンを出さない
    importTheme?: (theme: Theme) => Promise<void>
}

const ThemeLibraryContext = createContext<ThemeLibraryState>({
    theme: Themes.blue,
    customThemes: {},
    reloadThemes: async () => {},
    saveTheme: async (theme) => theme,
    deleteTheme: async () => {}
})

export const ThemeProvider = (props: Props) => {
    const { client } = useClient()
    const [themeName, setThemeName] = usePreference('themeName')
    const [customThemes, setCustomThemes] = useState<Record<string, Theme>>({})
    // カスタムテーマはロード完了までcustomThemesに入らないため、その間は前回キャッシュで
    // つなぐ(blueに落とすとローディング画面からの切替時に一瞬デフォルトテーマがチラつく)
    const [cachedTheme] = usePersistent<Theme>(CACHED_THEME_KEY)
    const theme = props.theme ?? customThemes[themeName] ?? Themes[themeName] ?? cachedTheme ?? Themes.blue

    // 解決できたテーマをキャッシュする。カスタムテーマはロード完了前は解決できないため、
    // 未解決のままblueを書き込まないよう条件付き
    useEffect(() => {
        const resolved = customThemes[themeName] ?? Themes[themeName]
        if (resolved) localStorage.setItem(CACHED_THEME_KEY, JSON.stringify(resolved))
    }, [customThemes, themeName])

    const reloadThemes = useCallback(async () => {
        const themes = await loadCustomThemes(client)
        setCustomThemes(themes)
    }, [client])

    useEffect(() => {
        // ゲストは自分のカスタムテーマを持たない
        if (client.isGuest) return
        let unmounted = false

        loadCustomThemes(client)
            .then((themes) => {
                if (unmounted) return
                setCustomThemes(themes)
            })
            .catch((e) => {
                console.error('Failed to load custom themes', e)
            })

        return () => {
            unmounted = true
        }
    }, [client])

    const saveTheme = useCallback(
        async (theme: Theme) => {
            const saved = await saveCustomThemeDocument(client, theme)
            const name = saved.meta?.name
            if (name) {
                setCustomThemes((prev) => ({
                    ...prev,
                    [name]: saved
                }))
            }
            return saved
        },
        [client]
    )

    const deleteTheme = useCallback(
        async (title: string) => {
            await deleteCustomThemeDocument(client, title)
            setCustomThemes((prev) => {
                const next = { ...prev }
                delete next[title]
                return next
            })
        },
        [client]
    )

    const importTheme = useCallback(
        async (source: Theme) => {
            const saved = await saveTheme(migrateTheme(source))
            if (saved.meta?.name) {
                setThemeName(saved.meta.name)
            }
        },
        [saveTheme, setThemeName]
    )

    const value = useMemo(
        () => ({
            theme,
            customThemes,
            reloadThemes,
            saveTheme,
            deleteTheme,
            importTheme
        }),
        [theme, customThemes, reloadThemes, saveTheme, deleteTheme, importTheme]
    )

    return (
        <ThemeLibraryContext.Provider value={value}>
            <BaseThemeProvider theme={theme}>{props.children}</BaseThemeProvider>
        </ThemeLibraryContext.Provider>
    )
}

export const useThemeLibrary = (): ThemeLibraryState => {
    return useContext(ThemeLibraryContext)
}
