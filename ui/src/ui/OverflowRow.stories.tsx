import type { Meta, StoryObj } from '@storybook/react-vite'
import { OverflowRow } from './OverflowRow'
import { Chip } from './Chip'

const meta = {
    title: 'ui/OverflowRow',
    component: OverflowRow,
    tags: ['autodocs'],
    args: {
        gap: '4px',
        children: Array.from({ length: 12 }, (_, i) => <Chip key={i}>item {i + 1}</Chip>),
        more: (hidden: number) => hidden > 0 && `+${hidden}`
    },
    decorators: [
        (Story) => (
            <div style={{ width: 320, resize: 'horizontal', overflow: 'hidden' }}>
                <Story />
            </div>
        )
    ]
} satisfies Meta<typeof OverflowRow>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}
