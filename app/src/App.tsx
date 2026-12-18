import { useEffect } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { MainView } from './views/Main'
import { AccountSwitchingBanner } from './components/AccountSwitchingBanner'
import { useClient } from './contexts/Client'

function App() {
    const { client } = useClient()

    useEffect(() => {
        void invoke('plugin:ota|mark_healthy')
    }, [])

    return (
        <div
            style={{
                width: '100%',
                height: '100%',
                display: 'flex',
                flexDirection: 'column',
                overflow: 'hidden'
            }}
        >
            <AccountSwitchingBanner />
            <div
                style={{
                    flex: 1,
                    minHeight: 0,
                    position: 'relative',
                    overflow: 'hidden'
                }}
            >
                {/* client(≒プロフィール)が変わったらメインビュー群をまるごと作り直し、
                    ナビスタックやタブ選択などの古いプロフィール由来のstateを持ち越さない */}
                <MainView key={`${client.ccid}:${client.currentProfile}`} />
            </div>
        </div>
    )
}

export default App
