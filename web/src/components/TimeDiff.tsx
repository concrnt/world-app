import type { ReactNode } from 'react'
import { humanReadableTimeDiff } from '../utils/humanReadableTimeDiff'
import { useTicker } from '../contexts/Ticer'
import { Text } from '@concrnt/ui'

export interface TimeDiffProps {
    date: Date
    base?: Date
}

// 1 hour
const threshold = 60 * 60 * 1000

export const TimeDiff = (props: TimeDiffProps): ReactNode => {
    useTicker()

    const diff = props.base ? Math.abs(props.date.getTime() - props.base.getTime()) : 0
    const diffTooLong = diff > threshold

    return (
        <Text
            variant="caption"
            style={{
                // 親が0.75remのoneline表示では0.875emだと10.5pxまで縮むので下限を置く
                fontSize: 'max(0.75rem, 0.875em)',
                // 名前・ID(alias/handle)が長くても時刻は縮めない・折り返さない(Textの既定pre-wrap/break-wordを上書き)。
                // 幅が足りないときは名前側(ellipsis/クリップ)に譲らせる
                whiteSpace: 'nowrap',
                flexShrink: 0
            }}
        >
            {diffTooLong && '?'}
            {humanReadableTimeDiff(props.date)}
        </Text>
    )
}
