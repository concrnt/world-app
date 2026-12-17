import type { ReactNode } from 'react'
import { useMemo } from 'react'
import type { Summary } from '../contexts/UrlSummary'
import { useRenderedBody } from '../contexts/RenderedBody'
import { UrlSummaryCard } from '../components/UrlSummaryCard'

interface Props {
    limit?: number
    children: ReactNode
}

// 入力は描画済み本文の innerText(RenderedBodyProvider から)。記法向けの strip は innerText には現れないが無害なので据え置き
function extractUrls(text: string): string[] {
    // strip markdown image syntax
    let replaced = text.replace(/!\[.*?\]\(.*?\)/g, '')

    // strip codeblock
    replaced = replaced.replace(/```[\s\S]*?```/g, '')

    // strip inline code
    replaced = replaced.replace(/`[\s\S]*?`/g, '')

    // strip img tag
    replaced = replaced.replace(/<img.*?>/g, '')

    // strip social tag
    replaced = replaced.replace(/<social.*?>.*?<\/social>/g, '')

    // strip emojipack tag
    replaced = replaced.replace(/<emojipack.*?\/>/g, '')

    // replace markdown link syntax to just URL
    replaced = replaced.replace(/\[.*?\]\((.*?)\)/g, '$1')

    // strip a tag body (drop mention/hashtag anchors entirely — their href is a profile/tag page, not an article)
    replaced = replaced.replace(/<a(.*?)>.*?<\/a>/g, (_, attrs: string) =>
        /class="[^"]*(?:mention|hashtag)[^"]*"|rel="[^"]*tag[^"]*"/.test(attrs) ? '' : attrs
    )

    // decode html entities (AP note content is html; mastodon hrefs contain &amp; etc.)
    replaced = replaced
        .replace(/&quot;/g, '"')
        .replace(/&#0?39;/g, "'")
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&')

    // extract urls
    // 括弧は対で現れるものだけ URL に含める(VRChat のインスタンス ID は ~region(jp) のような括弧を持つ)
    const urls = replaced.match(/(https?:\/\/(?:[\w.\-?=/&%#,@+:!~]|\([\w.\-?=/&%#,@+:!~]*\))+)/g) ?? []

    // deduplicate
    return [...new Set(urls)]
}

// 1つのURLの埋め込み。YouTube/Spotify/Apple Music/SoundCloudはiframe、それ以外はUrlSummaryCard。
// AutoSummary(本文からURL抽出)のほか、Blueskyのexternal embedのように
// URLとサマリーが既に分かっている場合にも使う
export const UrlEmbed = (props: { url: string; summary?: Partial<Summary> }) => {
    const url = props.url
    // YouTube embed
    // iOSはtauriスキームオリジンのためreferrer不正で直接埋め込みが再生拒否される(Error 153)。
    // https配信のラッパー(functions/embed/youtube.ts)を経由する
    let matchYoutube = url.match(/https:\/\/www\.youtube\.com\/watch\?v=([a-zA-Z0-9_-]+)/)
    if (!matchYoutube) matchYoutube = url.match(/https:\/\/youtu\.be\/([a-zA-Z0-9_-]+)/)
    if (matchYoutube) {
        return (
            <div
                style={{
                    aspectRatio: '16 / 9',
                    overflow: 'hidden',
                    width: '100%',
                    borderRadius: '8px',
                    marginTop: '4px'
                }}
                onClick={(e) => e.stopPropagation()}
            >
                <iframe
                    allowFullScreen
                    src={`https://concrnt.world/embed/youtube?v=${matchYoutube[1]}`}
                    title="YouTube video player"
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    referrerPolicy="strict-origin-when-cross-origin"
                    style={{
                        width: '100%',
                        height: '100%',
                        border: 'none'
                    }}
                />
            </div>
        )
    }

    // Spotify embed
    const matchSpotify = url.match(
        /https:\/\/open\.spotify\.com\/([-a-zA-Z0-9]+\/)?(track|album|playlist)\/([a-zA-Z0-9]+)/
    )
    if (matchSpotify) {
        const type = matchSpotify[2]
        const id = matchSpotify[3]
        return (
            <div
                style={{
                    overflow: 'hidden',
                    width: '100%',
                    height: '152px',
                    borderRadius: '8px',
                    marginTop: '4px'
                }}
                onClick={(e) => e.stopPropagation()}
            >
                <iframe
                    allowFullScreen
                    src={`https://open.spotify.com/embed/${type}/${id}`}
                    style={{
                        width: '100%',
                        height: '100%',
                        border: 'none'
                    }}
                    allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
                />
            </div>
        )
    }

    // Apple Music embed
    const matchAppleMusic = url.match(/https:\/\/music\.apple\.com\/([^\s]+)/)
    if (matchAppleMusic) {
        return (
            <div
                style={{
                    overflow: 'hidden',
                    width: '100%',
                    height: '152px',
                    borderRadius: '8px',
                    marginTop: '4px'
                }}
                onClick={(e) => e.stopPropagation()}
            >
                <iframe
                    allow="autoplay *; encrypted-media *; fullscreen *; clipboard-write"
                    sandbox="allow-forms allow-popups allow-same-origin allow-scripts allow-storage-access-by-user-activation allow-top-navigation-by-user-activation"
                    src={`https://embed.music.apple.com/${matchAppleMusic[1]}`}
                    style={{
                        width: '100%',
                        height: '100%',
                        border: 'none'
                    }}
                />
            </div>
        )
    }

    // SoundCloud embed
    const matchSoundcloud = url.match(/https:\/\/soundcloud\.com\/([^\s]+)/)
    if (matchSoundcloud) {
        return (
            <div
                style={{
                    overflow: 'hidden',
                    width: '100%',
                    height: '152px',
                    borderRadius: '8px',
                    marginTop: '4px'
                }}
                onClick={(e) => e.stopPropagation()}
            >
                <iframe
                    allowFullScreen
                    src={`https://w.soundcloud.com/player/?url=https%3A//soundcloud.com/${matchSoundcloud[1]}&color=%23ff5500&auto_play=false&hide_related=false&show_comments=true&show_user=true&show_reposts=false&show_teaser=true&visual=true`}
                    style={{
                        width: '100%',
                        height: '100%',
                        border: 'none'
                    }}
                />
            </div>
        )
    }

    // Default: URL summary card
    return <UrlSummaryCard url={url} summary={props.summary} />
}

// 描画済み本文(innerText)からURLを抜き出して本文の下に埋め込みを出す。表示されている文字列だけが対象なので、
// リンク文字がURLと異なるリンク([文字](URL)等)は対象外(v1と同じ)
export const AutoSummary = (props: Props) => {
    const limit = props.limit ?? 1
    const text = useRenderedBody()?.text ?? ''

    const urls = useMemo(() => {
        if (limit <= 0) return []
        return extractUrls(text)
    }, [text, limit])

    return (
        <>
            {props.children}
            {urls.slice(0, limit).map((url, i) => (
                <UrlEmbed key={i} url={url} />
            ))}
        </>
    )
}
