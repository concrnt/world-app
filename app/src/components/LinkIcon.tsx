import { useEffect, useState } from 'react'
import type { IconType } from 'react-icons'
import { MdLink } from 'react-icons/md'
import {
    SiApplemusic,
    SiBandcamp,
    SiBluesky,
    SiBuymeacoffee,
    SiDiscord,
    SiFacebook,
    SiGithub,
    SiGitlab,
    SiInstagram,
    SiItchdotio,
    SiKofi,
    SiLine,
    SiNiconico,
    SiNote,
    SiPatreon,
    SiPinterest,
    SiPixiv,
    SiQiita,
    SiReddit,
    SiSoundcloud,
    SiSpotify,
    SiSteam,
    SiTelegram,
    SiThreads,
    SiTiktok,
    SiTumblr,
    SiTwitch,
    SiX,
    SiYoutube,
    SiZenn
} from 'react-icons/si'
import { useUrlSummary } from '../contexts/UrlSummary'
import { useMediaProxy } from '../contexts/MediaProxy'

// ホスト名(www. を除く)そのもの、またはそのサブドメインに一致したらブランドアイコンを使う。
// 2 つ目は URL からユーザー名を取り出す関数で、無いサービスや取り出せない URL はドメイン名を表示する。
// Mastodon/Misskey のようにホストが決まらないサービスは載せない(favicon に任せる)
type Username = (url: URL) => string | undefined
// パスの n 番目の要素(/a/b の a が 1)。先頭の @ は落とす
const seg =
    (n: number): Username =>
    (url) =>
        decodeURIComponent(url.pathname.split('/')[n] ?? '').replace(/^@/, '') || undefined
// /<prefix>/<name> の形だけを受ける
const after =
    (...prefixes: string[]): Username =>
    (url) =>
        prefixes.includes(url.pathname.split('/')[1]) ? seg(2)(url) : undefined
// <name>.example.com
const subdomain: Username = (url) =>
    url.hostname
        .replace(/^www\./, '')
        .split('.')
        .slice(0, -2)[0]

const SiFurphotos: IconType = ({ size, style }) => (
    <svg viewBox="0 0 1028 1028" width={size} height={size} style={style}>
        <path
            fill="#8fc6ef"
            d="M453.217 412.247C474.101 386.482 494.807 360.573 515.333 334.522L610.367 215.887L649.317 167.144C670.12 140.999 690.448 116.27 714.059 93.4027C785.968 23.7593 821.588 52.5892 847.713 138.622C856.922 168.949 863.412 201.506 869.537 233.358L878.77 279.676L916.12 466.468L953.937 655.486L963.744 704.669C974.729 757.66 984.996 812.123 978.816 866.512C976.704 885.101 965.046 911.411 952.886 925.745C938.365 942.606 911.345 958.96 890.29 966.034C870.324 972.741 844.059 974.768 823.265 975.871C805.98 976.788 790.147 977.221 772.959 977.296L707.348 977.392L503.438 977.385L314.809 977.39C283.72 977.386 252.226 977.921 221.173 976.777C181.297 975.307 142.208 972.843 106.035 954.416C61.465 931.979 46.0418 896.198 45.6034 847.856C45.1081 793.251 60.3428 741.283 73.2596 688.805L109.399 544.238L136.636 435.301C144.232 404.949 151.415 374.317 162.014 344.833C171.139 319.448 182.514 291.064 201.728 271.519C213.179 259.87 227.215 252.533 243.755 252.428C296.356 252.093 362.289 321.351 397.504 356.576L453.217 412.247Z"
        />
        <path
            fill="#577b9e"
            d="M106.035 954.416C61.465 931.979 46.0418 896.198 45.6034 847.856C45.1081 793.251 60.3428 741.283 73.2596 688.805L109.399 544.238L136.636 435.301C144.232 404.949 151.415 374.317 162.014 344.833C171.139 319.448 182.514 291.064 201.728 271.519C213.179 259.87 227.215 252.533 243.755 252.428C296.356 252.093 362.289 321.351 397.504 356.576L453.217 412.247L240.561 677.988L174.919 760.044C152.535 788.021 129.405 816.573 110.703 847.211C98.13 867.808 82.8283 896.314 85.1035 921.112C86.1653 932.685 92.3181 943.855 101.567 950.625C102.629 951.403 105.296 953.507 106.035 954.416Z"
        />
    </svg>
)

const SiPawee: IconType = ({ size, style }) => (
    <svg viewBox="0 0 45.77 45.77" width={size} height={size} style={style}>
        <path
            fill="#4BB5E7"
            d="M22.885 0A22.885 22.885 0 1 1 7.8 40.094L7.8 41.87A3.9 3.9 0 0 1 3.9 45.77A3.9 3.9 0 0 1 0 41.87L0 22.885A22.885 22.885 0 0 1 22.885 0ZM26.785 22.885A3.9 3.9 0 0 0 22.885 18.985A3.9 3.9 0 0 0 18.985 22.885A3.9 3.9 0 0 0 22.885 26.785A3.9 3.9 0 0 0 26.785 22.885Z"
        />
    </svg>
)

const brands: Record<string, [IconType, Username?]> = {
    'github.com': [SiGithub, seg(1)],
    'gitlab.com': [SiGitlab, seg(1)],
    'x.com': [SiX, seg(1)],
    'twitter.com': [SiX, seg(1)],
    // /@handle だけ。/channel/<id> や /watch はユーザー名にならない
    'youtube.com': [SiYoutube, (url) => (url.pathname.startsWith('/@') ? seg(1)(url) : undefined)],
    'youtu.be': [SiYoutube],
    'twitch.tv': [SiTwitch, seg(1)],
    'instagram.com': [SiInstagram, seg(1)],
    'threads.net': [SiThreads, seg(1)],
    'threads.com': [SiThreads, seg(1)],
    'facebook.com': [SiFacebook, seg(1)],
    'tiktok.com': [SiTiktok, seg(1)],
    'bsky.app': [SiBluesky, after('profile')],
    'discord.gg': [SiDiscord],
    'discord.com': [SiDiscord],
    'pixiv.net': [SiPixiv],
    'note.com': [SiNote, seg(1)],
    'zenn.dev': [SiZenn, seg(1)],
    'qiita.com': [SiQiita, seg(1)],
    'nicovideo.jp': [SiNiconico],
    'steamcommunity.com': [SiSteam, after('id')],
    'steampowered.com': [SiSteam],
    'spotify.com': [SiSpotify],
    'soundcloud.com': [SiSoundcloud, seg(1)],
    'music.apple.com': [SiApplemusic],
    'bandcamp.com': [SiBandcamp, subdomain],
    'itch.io': [SiItchdotio, subdomain],
    'line.me': [SiLine],
    't.me': [SiTelegram, seg(1)],
    'reddit.com': [SiReddit, after('user', 'u')],
    'tumblr.com': [SiTumblr, (url) => subdomain(url) ?? seg(1)(url)],
    'pinterest.com': [SiPinterest, seg(1)],
    'patreon.com': [SiPatreon, seg(1)],
    'ko-fi.com': [SiKofi, seg(1)],
    'buymeacoffee.com': [SiBuymeacoffee, seg(1)],
    'fur.photos': [SiFurphotos, seg(1)],
    'pawee.net': [SiPawee, after('users')]
}

const parse = (text: string): { url: URL; host: string; brand?: [IconType, Username?] } | undefined => {
    let url: URL
    try {
        url = new URL(text)
    } catch {
        return undefined
    }
    const host = url.hostname.replace(/^www\./, '')
    const key = Object.keys(brands).find((brand) => host === brand || host.endsWith('.' + brand))
    return { url, host, brand: key ? brands[key] : undefined }
}

// リンクの表示名。ブランドの URL からユーザー名が取れればそれ、取れなければドメイン名
export const linkLabel = (text: string): string => {
    const parsed = parse(text)
    if (!parsed) return text
    return parsed.brand?.[1]?.(parsed.url) ?? parsed.host
}

interface Props {
    url: string
    size: number
}

export const LinkIcon = (props: Props) => {
    const service = useUrlSummary()
    const { getImageURL } = useMediaProxy()
    const [favicon, setFavicon] = useState<string>()

    // 不正な URL はブランドにも favicon にも当たらず、既定のアイコンになる
    const Brand = parse(props.url)?.brand?.[0]

    useEffect(() => {
        if (Brand || !service) return
        let stale = false
        void service.getSummary(props.url).then((summary) => {
            if (!stale) setFavicon(summary?.icon || undefined)
        })
        return () => {
            stale = true
        }
    }, [props.url, service, Brand])

    if (Brand) return <Brand size={props.size} style={{ flexShrink: 0 }} />
    if (favicon) {
        return (
            <img
                src={getImageURL(favicon, { maxWidth: 64 })}
                alt=""
                style={{ width: props.size, height: props.size, flexShrink: 0, objectFit: 'contain' }}
                onError={() => setFavicon(undefined)}
            />
        )
    }
    return <MdLink size={props.size} style={{ flexShrink: 0 }} />
}
