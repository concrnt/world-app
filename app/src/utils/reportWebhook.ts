// Obfuscated only to keep crawlers from picking the webhook up out of the repo.
// Regenerate with: btoa(url.split('').map((c, i) => String.fromCharCode(c.charCodeAt(0) ^ key.charCodeAt(i % key.length))).join(''))
const source =
    'CxsaEwFUWwIBBBYRCBcKTRpCBkYVEwZBFBcMHEIKBhZdVlZcVE8cUl9BVVZaU0dfTRhUWUpCJCtfJQNhDxwjWwY5MBQxOx4dQC8fLCBfCxR8JF9ECF09GyIHTFtINVItNio3JzR+GyAdLANYLwc/F10jDyc6NyMLOQ=='
const key = 'concrnt-emergency-kit'
export const reportWebhook = window
    .atob(source)
    .split('')
    .map((c, i) => String.fromCharCode(c.charCodeAt(0) ^ key.charCodeAt(i % key.length)))
    .join('')
