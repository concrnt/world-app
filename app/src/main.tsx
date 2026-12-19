import ReactDOM from 'react-dom/client'

import App from './App'
import '@fontsource/source-code-pro/400.css'
import '@concrnt/ui/style.css'
import './index.css'
import './i18n'
import { EmergencyKit } from './components/EmergencyKit'
import { ErrorBoundary } from 'react-error-boundary'
import { ScannerProvider } from './contexts/Scanner'

import { LoadingFull } from './components/LoadingFull'
import { ClientProvider, useClientSetupProgress } from './contexts/Client'
import { CachedThemeProvider, ThemeProvider } from './contexts/Theme'
import { PreferenceProvider } from './contexts/Preference'
import { HapticsProvider } from './contexts/Haptics'
import { OverlayProvider } from './contexts/Overlay'
import { ComposerProvider } from './contexts/Composer'
import { ComposerDraftProvider } from './contexts/ComposerDraft'
import { TimelineSearchProvider } from './contexts/TimelineSearch'
import { MediaViewerProvider } from './contexts/MediaViewer'
import { AudioPlayerProvider } from './contexts/AudioPlayer'
import { ImageCropperProvider } from './contexts/ImageCropper'
import TickerProvider from './contexts/Ticer'
import { EmojiPickerProvider } from './contexts/EmojiPicker'
import { WelcomeView } from './views/Welcome'
import { PostView } from './views/Post'
import { UrlSummaryProvider } from './contexts/UrlSummary'
import { TranslationProvider } from './contexts/Translation'
import { MediaProxyProvider } from './contexts/MediaProxy'
import { KeyboardProvider } from './contexts/Keyboard'
import { BackHandlerProvider } from './contexts/BackHandler'
import { OverlayStackBackBridge } from './components/OverlayStackBackBridge'
import { AgeGateProvider } from './contexts/AgeGate'
import { GuestNoticeProvider } from './contexts/GuestNotice'
import { OtaProvider } from './contexts/Ota'
import { CssVar, OverlayStackProvider, Text } from '@concrnt/ui'
import { isTauri } from '@tauri-apps/api/core'

if (import.meta.env.DEV && !isTauri()) await import('./devMock')

const ClientLoadingScreen = () => {
    const progress = useClientSetupProgress()
    return (
        <LoadingFull>
            <Text
                style={{
                    color: CssVar.uiText,
                    fontSize: '14px'
                }}
            >
                {progress}
            </Text>
        </LoadingFull>
    )
}

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
    <ErrorBoundary FallbackComponent={EmergencyKit}>
        <OtaProvider>
            {/* AgeGateやClientProviderのローディング画面はThemeProviderの外にあるため、
                ここで前回のテーマを適用しておく。本来のThemeProviderがマウントされると
                CSS変数が上書きされ実際のテーマが優先される */}
            <CachedThemeProvider>
                <KeyboardProvider>
                    <BackHandlerProvider>
                        <AgeGateProvider>
                            <ClientProvider
                                loading={<ClientLoadingScreen />}
                                failed={
                                    <OverlayStackProvider>
                                        <OverlayStackBackBridge />
                                        <WelcomeView />
                                    </OverlayStackProvider>
                                }
                            >
                                <PreferenceProvider>
                                    <HapticsProvider>
                                        <ThemeProvider>
                                            <MediaProxyProvider>
                                                <ImageCropperProvider>
                                                    <OverlayStackProvider>
                                                        <OverlayStackBackBridge />
                                                        <GuestNoticeProvider>
                                                            <EmojiPickerProvider>
                                                                <ComposerDraftProvider>
                                                                    <TimelineSearchProvider>
                                                                        <ComposerProvider>
                                                                            <ScannerProvider>
                                                                                <AudioPlayerProvider>
                                                                                    <OverlayProvider>
                                                                                        <MediaViewerProvider
                                                                                            renderPost={(uri) => (
                                                                                                <PostView
                                                                                                    uri={uri}
                                                                                                    embedded
                                                                                                />
                                                                                            )}
                                                                                        >
                                                                                            <TickerProvider>
                                                                                                <UrlSummaryProvider>
                                                                                                    <TranslationProvider>
                                                                                                        <App />
                                                                                                    </TranslationProvider>
                                                                                                </UrlSummaryProvider>
                                                                                            </TickerProvider>
                                                                                        </MediaViewerProvider>
                                                                                    </OverlayProvider>
                                                                                </AudioPlayerProvider>
                                                                            </ScannerProvider>
                                                                        </ComposerProvider>
                                                                    </TimelineSearchProvider>
                                                                </ComposerDraftProvider>
                                                            </EmojiPickerProvider>
                                                        </GuestNoticeProvider>
                                                    </OverlayStackProvider>
                                                </ImageCropperProvider>
                                            </MediaProxyProvider>
                                        </ThemeProvider>
                                    </HapticsProvider>
                                </PreferenceProvider>
                            </ClientProvider>
                        </AgeGateProvider>
                    </BackHandlerProvider>
                </KeyboardProvider>
            </CachedThemeProvider>
        </OtaProvider>
    </ErrorBoundary>
)
