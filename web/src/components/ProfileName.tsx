import type { Document } from '@concrnt/client'
import type { ProfileSchema } from '@concrnt/worldlib'
import { isRestrictedProfile } from '../utils/policy'

import { MdLock } from 'react-icons/md'
import { LuShieldQuestion } from 'react-icons/lu'
import { CssVar } from '@concrnt/ui'

interface Props {
    document?: Document<ProfileSchema> | null
}

export const ProfileName = (props: Props) => {
    if (!props.document) {
        return <>Anonymous</>
    }

    const restriction = isRestrictedProfile(props.document)

    return (
        <span
            style={{
                display: 'flex',
                alignItems: 'center',
                gap: CssVar.space(1),
                whiteSpace: 'nowrap'
            }}
        >
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {props.document.value.username ?? 'Anonymous'}
            </span>
            {restriction === undefined ? (
                <LuShieldQuestion size={20} style={{ flexShrink: 0 }} />
            ) : restriction ? (
                <MdLock size={20} style={{ flexShrink: 0 }} />
            ) : null}
        </span>
    )
}
