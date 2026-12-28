export const cleanUrls = (text: string): string =>
    text.replace(/https?:\/\/[^\s<>()]+/g, (url) => {
        // URL/URLSearchParamsで組み直すと残す部分まで再エンコードされるので、文字列のまま削る
        const amazon = url.match(
            /^(https?:\/\/[^/?#]*\bamazon\.[a-z.]+)\/(?:.*\/)?(?:dp|gp\/product)\/([A-Z0-9]{10})(?=[/?#]|$)/
        )
        if (amazon) return `${amazon[1]}/dp/${amazon[2]}/`
        const [, base, query, hash] = url.match(/^([^?#]*)(?:\?([^#]*))?(#.*)?$/)!
        if (query === undefined) return url
        const kept = query
            .split('&')
            .filter((param) => !/^(si|utm_\w+|fbclid|gclid|igsh|igshid)$/.test(param.split('=')[0]))
            .join('&')
        return base + (kept ? '?' + kept : '') + (hash ?? '')
    })
