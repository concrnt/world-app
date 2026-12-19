import type { ReactNode } from 'react'
import { createContext, useContext, useEffect, useMemo } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { usePersistent } from '../hooks/usePersistent'

interface OtaState {
    // 従量制の回線(モバイル回線やテザリング)でも更新を取りに行く
    updateOnMeteredNetwork: boolean
    setUpdateOnMeteredNetwork: (value: boolean) => void
}

const OtaContext = createContext<OtaState>({
    updateOnMeteredNetwork: false,
    setUpdateOnMeteredNetwork: () => {}
})

export const OtaProvider = (props: { children: ReactNode }): ReactNode => {
    const [updateOnMeteredNetwork, setUpdateOnMeteredNetwork] = usePersistent('updateOnMeteredNetwork', false)

    useEffect(() => {
        void invoke('plugin:ota|mark_healthy')
    }, [])

    useEffect(() => {
        const check = async () => {
            if (!updateOnMeteredNetwork && (await invoke<boolean>('plugin:network|is_metered'))) return
            await invoke('plugin:ota|check')
        }
        void check().catch(() => {})
        const timer = setInterval(() => void check().catch(() => {}), 30 * 60 * 1000)
        return () => clearInterval(timer)
    }, [updateOnMeteredNetwork])

    const value = useMemo(
        () => ({ updateOnMeteredNetwork, setUpdateOnMeteredNetwork }),
        [updateOnMeteredNetwork, setUpdateOnMeteredNetwork]
    )

    return <OtaContext.Provider value={value}>{props.children}</OtaContext.Provider>
}

export const useOta = () => useContext(OtaContext)
