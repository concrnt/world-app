import { CssVar } from '../types/Theme'
import { Text } from './Text'
import { CCImage } from '../contexts/CCImage'

interface Props {
    pack: { name: string; iconURL: string }
    onClick?: (event: React.MouseEvent<HTMLDivElement>) => void
}

export const EmojipackCard = (props: Props) => {
    return (
        <div
            style={{
                borderRadius: '8px',
                padding: '12px',
                display: 'flex',
                flexDirection: 'row',
                alignItems: 'center',
                gap: '12px',
                backgroundColor: CssVar.contentBackground,
                border: `1px solid ${CssVar.divider}`,
                cursor: 'pointer'
            }}
            onClick={props.onClick}
        >
            <CCImage
                src={props.pack.iconURL}
                maxHeight={128}
                alt={props.pack.name}
                style={{ width: '40px', height: '40px', objectFit: 'contain', flexShrink: 0 }}
            />
            <Text
                style={{
                    flexGrow: 1,
                    minWidth: 0,
                    color: CssVar.contentText,
                    textTransform: 'none',
                    textOverflow: 'ellipsis',
                    display: 'block',
                    overflow: 'hidden',
                    whiteSpace: 'nowrap'
                }}
            >
                {props.pack.name || 'Unnamed Pack'}
            </Text>
            <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke={CssVar.contentText}
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                style={{ flexShrink: 0 }}
            >
                <circle cx="11" cy="11" r="7" />
                <line x1="21" y1="21" x2="16" y2="16" />
            </svg>
        </div>
    )
}
